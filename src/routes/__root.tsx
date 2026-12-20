import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Outlet } from '@tanstack/react-router';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ArrowLeft, Ban, LogOut, RefreshCw, Sun, Wrench } from 'lucide-react';
import { AdminCaawimoView } from '../components/AdminCaawimoView';
import { AuthScreen, LoadingSplashScreen } from '../components/AuthScreen';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { ForceUpdateModal } from '../components/ForceUpdateModal';
import { HelpChatTab } from '../components/HelpChatTab';
import { RegistrationPaymentScreen } from '../components/RegistrationPaymentScreen';
import { ServiceBrandBadge, SERVICE_THEMES, type BrandServiceKey } from '../components/ServiceBrandBadge';
import { ToastHost } from '../components/ToastHost';
import { TspHubScreen } from '../components/TspHubScreen';
import { TspLogo } from '../components/TspLogo';
import {
  compareSemver,
  getDefaultBaselineUpdate,
  getEffectiveAppVersion,
  NOTIFIED_UPDATE_VERSION_PREFIX,
  setAppliedAppVersion,
} from '../lib/app-version';
import { clearDeviceTelemetryCache } from '../lib/device-info';
import {
  auth,
  DEFAULT_MAINTENANCE_MESSAGE,
  DEFAULT_SERVICE_CLOSED_MESSAGE,
  fetchUserProfile,
  REGISTRATION_PAYMENT_AMOUNT,
  reportDevicePresence,
  signOutUser,
  subscribeAdminBroadcasts,
  subscribeAppUpdates,
  subscribeMyDirectMessages,
  subscribeOwnUserProfile,
  subscribeSystemConfig,
  type PendingSignupDraft,
  type UserProfileData,
} from '../lib/firebase';
import { initializeTspNotifications, notifyTspActivity } from '../lib/tsp-notifications';
import type {
  AdminBroadcast,
  AppUpdateRelease,
  DashboardTab,
  SystemAppConfig,
  TspService,
} from '../lib/tsp-types';

interface RootShellContextValue {
  openScanner: () => void;
  scannerSignal: number;
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  broadcasts: AdminBroadcast[];
  systemConfig: SystemAppConfig;
  appUpdates: AppUpdateRelease[];
  releasesWithBaseline: AppUpdateRelease[];
  latestRelease: AppUpdateRelease;
  appliedVersion: string;
  hasPendingUpdate: boolean;
  applyAppUpdate: (targetVersion: string) => Promise<void>;
  preferAdminLanding: boolean;
  clearAdminLandingHint: () => void;
  activeService: TspService;
  pendingTabHint: DashboardTab | null;
  clearPendingTabHint: () => void;
  openService: (service: TspService, targetTab?: DashboardTab) => void;
  openHubHome: () => void;
}

const DEFAULT_BASELINE_RELEASE = getDefaultBaselineUpdate();

export const RootShellContext = React.createContext<RootShellContextValue>({
  openScanner: () => undefined,
  scannerSignal: 0,
  user: null,
  authReady: false,
  isAdmin: false,
  broadcasts: [],
  systemConfig: {
    maintenance_mode: false,
    maintenance_message: DEFAULT_MAINTENANCE_MESSAGE,
    registration_fee_slsh: REGISTRATION_PAYMENT_AMOUNT,
    telesom_enabled: true,
    somtel_enabled: true,
    soltelco_enabled: true,
    service_closed_message: DEFAULT_SERVICE_CLOSED_MESSAGE,
  },
  appUpdates: [],
  releasesWithBaseline: [DEFAULT_BASELINE_RELEASE],
  latestRelease: DEFAULT_BASELINE_RELEASE,
  appliedVersion: getEffectiveAppVersion(),
  hasPendingUpdate: false,
  applyAppUpdate: async () => undefined,
  preferAdminLanding: false,
  clearAdminLandingHint: () => undefined,
  activeService: 'telesom',
  pendingTabHint: null,
  clearPendingTabHint: () => undefined,
  openService: () => undefined,
  openHubHome: () => undefined,
});

const SEEN_BROADCASTS_PREFIX = 'tsp_seen_broadcasts_v1_';
const BROADCAST_SINCE_PREFIX = 'tsp_broadcast_since_v1_';

function readSeenBroadcastIds(uid: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${SEEN_BROADCASTS_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenBroadcastIds(uid: string, ids: Set<string>): void {
  try {
    const arr = Array.from(ids).slice(-120);
    localStorage.setItem(`${SEEN_BROADCASTS_PREFIX}${uid}`, JSON.stringify(arr));
  } catch {
    // Ignore storage errors
  }
}

function getOrInitBroadcastSince(uid: string): number {
  const key = `${BROADCAST_SINCE_PREFIX}${uid}`;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) return n;
    }
    const initial = Date.now() - 15 * 60 * 1000;
    localStorage.setItem(key, String(initial));
    return initial;
  } catch {
    return Date.now() - 15 * 60 * 1000;
  }
}

const ScannerFrameIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 8V6a2 2 0 0 1 2-2h2" />
    <path d="M16 4h2a2 2 0 0 1 2 2v2" />
    <path d="M20 16v2a2 2 0 0 1-2 2h-2" />
    <path d="M8 20H6a2 2 0 0 1-2-2v-2" />
    <path d="M7 12h10" />
  </svg>
);

const CrescentMoonIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
    <path
      d="M19.5 14.5A8.5 8.5 0 0 1 9.5 4.5a8.5 8.5 0 1 0 10 10z"
      fill="#F59E0B"
      stroke="#D97706"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
  </svg>
);

export const RootLayout: React.FC = () => {
  const queryClient = useQueryClient();
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tsp-theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [scannerSignal, setScannerSignal] = useState(0);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileData | null>(null);
  const [pendingSignup, setPendingSignup] = useState<PendingSignupDraft | null>(null);
  const [returnedDraft, setReturnedDraft] = useState<PendingSignupDraft | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [firebaseSettled, setFirebaseSettled] = useState(false);
  const [splashMinElapsed, setSplashMinElapsed] = useState(false);
  const [broadcasts, setBroadcasts] = useState<AdminBroadcast[]>([]);
  const [appUpdates, setAppUpdates] = useState<AppUpdateRelease[]>([]);
  const [liveServerRelease, setLiveServerRelease] = useState<AppUpdateRelease | null>(null);
  const [appliedVersion, setAppliedVersion] = useState<string>(() => getEffectiveAppVersion());
  const [systemConfig, setSystemConfig] = useState<SystemAppConfig>({
    maintenance_mode: false,
    maintenance_message: DEFAULT_MAINTENANCE_MESSAGE,
    registration_fee_slsh: REGISTRATION_PAYMENT_AMOUNT,
    telesom_enabled: true,
    somtel_enabled: true,
    soltelco_enabled: true,
    service_closed_message: DEFAULT_SERVICE_CLOSED_MESSAGE,
  });
  const [preferAdminLanding, setPreferAdminLanding] = useState(false);
  const [activeHubService, setActiveHubService] = useState<'hub' | 'caawimo' | TspService>('hub');
  const [pendingTabHint, setPendingTabHint] = useState<DashboardTab | null>(null);
  const lastFetchedUidRef = React.useRef<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('tsp-theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage failure
    }
  }, [darkMode]);

  useEffect(() => {
    void initializeTspNotifications();
    const timer = window.setTimeout(() => {
      setSplashMinElapsed(true);
    }, 700);
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setUserProfile(null);
        setProfileLoading(false);
        setBroadcasts([]);
        setAppUpdates([]);
        setPreferAdminLanding(false);
      }
      setFirebaseSettled(true);
    });
    return () => {
      window.clearTimeout(timer);
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!user) {
      lastFetchedUidRef.current = null;
      return;
    }
    if (lastFetchedUidRef.current === user.uid) {
      return;
    }
    lastFetchedUidRef.current = user.uid;

    let cancelled = false;
    setProfileLoading(true);
    void fetchUserProfile(user)
      .then((profile) => {
        if (!cancelled) {
          setUserProfile((prev) =>
            prev && prev.uid === profile.uid && prev.registration_paid && !profile.registration_paid
              ? { ...profile, registration_paid: true }
              : profile,
          );
          if (profile.is_admin) {
            setPreferAdminLanding(true);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUserProfile((prev) =>
            prev && prev.uid === user.uid
              ? prev
              : {
                  uid: user.uid,
                  name: user.displayName || user.email?.split('@')[0] || 'TSP User',
                  email: user.email || '',
                  role: 'user',
                  is_admin: false,
                  email_verified: user.emailVerified,
                  registration_paid: false,
                  is_blocked: false,
                },
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setProfileLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  // Live listener on own profile for instant block/unblock or manual payment approval
  useEffect(() => {
    if (!user) return;
    return subscribeOwnUserProfile(user, (patch) => {
      setUserProfile((prev) => (prev ? { ...prev, ...patch } : prev));
    });
  }, [user]);

  // Live listener on Maintenance Mode system config
  useEffect(() => {
    if (!user?.uid) return;
    return subscribeSystemConfig((cfg) => {
      setSystemConfig(cfg);
    });
  }, [user?.uid]);

  // Automatically detect newly deployed live versions on Cloudflare Pages / server
  // so EVERY user sees the update prompt immediately without manual Admin push.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;

    const checkLiveVersion = async () => {
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) return;
        const data = (await res.json()) as { version?: unknown; builtAt?: unknown };
        if (cancelled || typeof data.version !== 'string') return;
        const serverVer = data.version.trim().replace(/^v/i, '');
        if (!/^[0-9]+\.[0-9]+(?:\.[0-9]+)?$/.test(serverVer)) return;
        if (compareSemver(serverVer, appliedVersion) > 0) {
          setLiveServerRelease({
            id: `live_${serverVer.replace(/\./g, '_')}`,
            version: serverVer,
            title: `TSP Exchange v${serverVer} — Update Cusub`,
            notes: 'Nooc cusub oo TSP ah ayaa diyaar ah. Taabo NOW UPDATE si isbeddelladii ugu dambeeyay si toos ah kuugu soo galaan.',
            is_mandatory: true,
            created_by: 'system',
            created_at:
              typeof data.builtAt === 'string' && data.builtAt
                ? data.builtAt
                : new Date().toISOString(),
          });
        } else {
          setLiveServerRelease(null);
        }
      } catch {
        // Offline / unreachable — ignore silently
      }
    };

    void checkLiveVersion();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkLiveVersion();
      }
    }, 90_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkLiveVersion();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [appliedVersion]);

  const authReady = firebaseSettled && splashMinElapsed && (!user || !profileLoading);
  const isAdmin = Boolean(user && userProfile?.is_admin);
  const isBlocked = Boolean(user && !isAdmin && userProfile?.is_blocked);
  const inMaintenance = Boolean(user && !isAdmin && systemConfig.maintenance_mode);
  const registrationPaid = Boolean(user && (userProfile?.registration_paid || isAdmin));

  const releasesWithBaseline = React.useMemo(() => {
    const merged = [...appUpdates];
    if (
      liveServerRelease &&
      !merged.some((u) => compareSemver(u.version, liveServerRelease.version) === 0)
    ) {
      merged.push(liveServerRelease);
    }
    const hasBaseline = merged.some(
      (u) => compareSemver(u.version, DEFAULT_BASELINE_RELEASE.version) === 0,
    );
    const list = hasBaseline ? merged : [...merged, DEFAULT_BASELINE_RELEASE];
    list.sort((a, b) => {
      const cmp = compareSemver(b.version, a.version);
      if (cmp !== 0) return cmp;
      return b.created_at.localeCompare(a.created_at);
    });
    return list;
  }, [appUpdates, liveServerRelease]);

  const latestRelease = releasesWithBaseline[0] ?? DEFAULT_BASELINE_RELEASE;
  const hasPendingUpdate = compareSemver(latestRelease.version, appliedVersion) > 0;

  // Device telemetry & live online presence heartbeat
  useEffect(() => {
    if (!authReady || !registrationPaid || isBlocked || !user?.uid) return;
    const uid = user.uid;
    let lastBeatAt = Date.now();
    void reportDevicePresence(uid, true);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        lastBeatAt = Date.now();
        void reportDevicePresence(uid, true);
      }
    }, 90000);

    const handleVisibility = () => {
      const visible = document.visibilityState === 'visible';
      if (visible && Date.now() - lastBeatAt < 5000) return;
      lastBeatAt = Date.now();
      void reportDevicePresence(uid, visible);
    };

    const handlePageHide = () => {
      void reportDevicePresence(uid, false);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [authReady, isBlocked, registrationPaid, user?.uid]);

  // Global Admin broadcasts & Direct user messages -> real device notifications & toast
  useEffect(() => {
    if (!authReady || !registrationPaid || isBlocked || !user?.uid) return;
    const uid = user.uid;
    const seenIds = readSeenBroadcastIds(uid);
    const sinceMs = getOrInitBroadcastSince(uid);
    let initialBcDone = false;
    let initialDmDone = false;

    const unsubBroadcasts = subscribeAdminBroadcasts((rows) => {
      setBroadcasts(rows);

      let updated = false;
      for (const bc of rows) {
        if (seenIds.has(bc.id)) continue;
        seenIds.add(bc.id);
        updated = true;

        const createdMs = new Date(bc.created_at).getTime();
        const shouldNotify =
          initialBcDone || (Number.isFinite(createdMs) && createdMs >= sinceMs);
        const skipOwnFreshAdminEcho =
          isAdmin && bc.sender_uid === uid && Number.isFinite(createdMs) && Date.now() - createdMs < 8000;

        if (shouldNotify && !skipOwnFreshAdminEcho) {
          void notifyTspActivity(bc.title, bc.body, 'info');
        }
      }

      if (updated) {
        saveSeenBroadcastIds(uid, seenIds);
      }
      initialBcDone = true;
    });

    const unsubDirect = subscribeMyDirectMessages(uid, (rows) => {
      let updated = false;
      for (const dm of rows) {
        if (seenIds.has(dm.id)) continue;
        seenIds.add(dm.id);
        updated = true;

        const createdMs = new Date(dm.created_at).getTime();
        const shouldNotify =
          initialDmDone || (Number.isFinite(createdMs) && createdMs >= sinceMs);

        if (shouldNotify) {
          void notifyTspActivity(dm.title, dm.body, 'info');
        }
      }

      if (updated) {
        saveSeenBroadcastIds(uid, seenIds);
      }
      initialDmDone = true;
    });

    return () => {
      unsubBroadcasts();
      unsubDirect();
    };
  }, [authReady, isAdmin, isBlocked, registrationPaid, user?.uid]);

  // Automatic App Updates detection & device notification
  useEffect(() => {
    if (!authReady || !registrationPaid || isBlocked || !user?.uid) return;
    const uid = user.uid;
    return subscribeAppUpdates((rows) => {
      setAppUpdates(rows);
      const newest = rows[0];
      if (!newest) return;

      const currentApplied = getEffectiveAppVersion();
      if (compareSemver(newest.version, currentApplied) > 0) {
        const storageKey = `${NOTIFIED_UPDATE_VERSION_PREFIX}${uid}`;
        let alreadyNotifiedVersion = '';
        try {
          alreadyNotifiedVersion = localStorage.getItem(storageKey) || '';
        } catch {
          alreadyNotifiedVersion = '';
        }

        if (compareSemver(newest.version, alreadyNotifiedVersion) > 0) {
          try {
            localStorage.setItem(storageKey, newest.version);
          } catch {
            // Ignore storage errors
          }
          const skipFreshOwnAdmin =
            isAdmin &&
            newest.created_by === uid &&
            Date.now() - new Date(newest.created_at).getTime() < 8000;
          if (!skipFreshOwnAdmin) {
            void notifyTspActivity(
              'App-ka Update Garee',
              `Waxaa soo baxay nooc cusub (v${newest.version}) — ${newest.title}. Fur qaybta Updates si aad u cusboonaysiiso.`,
              newest.is_mandatory ? 'warning' : 'info',
            );
          }
        }
      }
    });
  }, [authReady, isAdmin, isBlocked, registrationPaid, user?.uid]);

  const applyAppUpdate = React.useCallback(
    async (targetVersion: string) => {
      const nextVer = setAppliedAppVersion(targetVersion);
      setAppliedVersion(nextVer);
      clearDeviceTelemetryCache();

      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((reg) => reg.update()));
        } catch {
          // Best-effort service worker check
        }
      }

      if (typeof window !== 'undefined' && 'caches' in window) {
        try {
          const keys = await window.caches.keys();
          await Promise.all(keys.map((key) => window.caches.delete(key)));
        } catch {
          // Best-effort cache cleanup
        }
      }

      await queryClient.invalidateQueries();
      if (user?.uid) {
        try {
          localStorage.setItem(`${NOTIFIED_UPDATE_VERSION_PREFIX}${user.uid}`, nextVer);
        } catch {
          // Ignore storage error
        }
        await reportDevicePresence(user.uid, true);
      }

      void notifyTspActivity(
        'App-ka Waa La Cusboonaysiiyey',
        `Xogta waa la kaydiyey. Noocaaga hadda waa v${nextVer}.`,
        'success',
      );
    },
    [queryClient, user?.uid],
  );

  const openScanner = () => {
    setScannerSignal((n) => n + 1);
  };

  const handleSignOut = async () => {
    await signOutUser();
    setUserProfile(null);
    setPendingSignup(null);
    setReturnedDraft(null);
    setBroadcasts([]);
    setAppUpdates([]);
    setPreferAdminLanding(false);
    setActiveHubService('hub');
    setPendingTabHint(null);
    queryClient.clear();
  };

  const serviceStatus = React.useMemo<Record<TspService, boolean>>(
    () => ({
      telesom: systemConfig.telesom_enabled !== false,
      somtel: systemConfig.somtel_enabled !== false,
      soltelco: systemConfig.soltelco_enabled !== false,
    }),
    [
      systemConfig.soltelco_enabled,
      systemConfig.somtel_enabled,
      systemConfig.telesom_enabled,
    ],
  );

  const openService = React.useCallback(
    (service: TspService, targetTab?: DashboardTab) => {
      if (!isAdmin && !serviceStatus[service]) {
        return;
      }
      setPreferAdminLanding(false);
      setPendingTabHint(targetTab ?? null);
      setActiveHubService(service);
    },
    [isAdmin, serviceStatus],
  );

  const openHubHome = React.useCallback(() => {
    setPreferAdminLanding(false);
    setPendingTabHint(null);
    setActiveHubService('hub');
  }, []);

  const clearPendingTabHint = React.useCallback(() => {
    setPendingTabHint(null);
  }, []);

  const isCaawimoOpen = activeHubService === 'caawimo';
  const resolvedActiveService: TspService =
    activeHubService === 'hub' || activeHubService === 'caawimo' ? 'telesom' : activeHubService;
  const isActiveServiceClosedForUser = Boolean(
    user &&
      registrationPaid &&
      !isBlocked &&
      !inMaintenance &&
      !isAdmin &&
      activeHubService !== 'hub' &&
      activeHubService !== 'caawimo' &&
      !serviceStatus[activeHubService],
  );
  const headerBrandService: BrandServiceKey | null =
    user && registrationPaid && !isBlocked && !inMaintenance
      ? isCaawimoOpen
        ? 'caawimo'
        : resolvedActiveService
      : null;
  const headerTheme = headerBrandService ? SERVICE_THEMES[headerBrandService] : null;

  const showHubScreen = Boolean(
    authReady &&
      user &&
      registrationPaid &&
      !isBlocked &&
      !inMaintenance &&
      !preferAdminLanding &&
      activeHubService === 'hub',
  );

  if (!authReady) {
    return (
      <>
        <LoadingSplashScreen />
        <ToastHost />
      </>
    );
  }

  return (
    <RootShellContext.Provider
      value={{
        openScanner,
        scannerSignal,
        user,
        authReady: authReady && registrationPaid && !isBlocked && !inMaintenance,
        isAdmin,
        broadcasts,
        systemConfig,
        appUpdates,
        releasesWithBaseline,
        latestRelease,
        appliedVersion,
        hasPendingUpdate,
        applyAppUpdate,
        preferAdminLanding,
        clearAdminLandingHint: () => setPreferAdminLanding(false),
        activeService: resolvedActiveService,
        pendingTabHint,
        clearPendingTabHint,
        openService,
        openHubHome,
      }}
    >
      {showHubScreen ? (
        <>
          <TspHubScreen
            userName={userProfile?.name || user?.displayName || undefined}
            userEmail={user?.email || undefined}
            isAdmin={isAdmin}
            darkMode={darkMode}
            serviceStatus={serviceStatus}
            serviceClosedMessage={systemConfig.service_closed_message}
            onToggleDarkMode={() => setDarkMode((prev) => !prev)}
            onOpenTelesom={() => openService('telesom')}
            onOpenSomtel={() => openService('somtel')}
            onOpenSoltelco={() => openService('soltelco')}
            onOpenCaawimo={() => {
              setPreferAdminLanding(false);
              setPendingTabHint(null);
              setActiveHubService('caawimo');
            }}
            onOpenAdmin={
              isAdmin
                ? () => {
                    setPreferAdminLanding(true);
                    setActiveHubService('telesom');
                  }
                : undefined
            }
            onSignOut={handleSignOut}
          />
          <ForceUpdateModal
            open={Boolean(!isAdmin && !isBlocked && !inMaintenance && hasPendingUpdate)}
            appliedVersion={appliedVersion}
            latestRelease={latestRelease}
            onApplyUpdate={applyAppUpdate}
          />
          <ToastHost />
        </>
      ) : (
      <div
        className="min-h-dvh flex flex-col bg-[var(--tsp-bg)] text-[var(--tsp-text)]"
        style={
          headerTheme
            ? {
                backgroundImage: `radial-gradient(ellipse 90% 240px at 50% 0%, ${headerTheme.ambientGlowColor} 0%, transparent 100%)`,
              }
            : undefined
        }
      >
        <header
          className={`sticky top-0 z-40 border-b bg-[var(--tsp-card)]/95 backdrop-blur-md ${
            headerTheme ? headerTheme.headerBorderClass : 'border-[var(--tsp-border)]'
          }`}
        >
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              {user && registrationPaid && !isBlocked && !inMaintenance && (
                <button
                  type="button"
                  onClick={openHubHome}
                  aria-label="Ku noqo TSP HUp"
                  title="Ku noqo TSP HUp"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-card)] text-[var(--tsp-text)] hover:bg-[var(--tsp-surface-subtle)] active:scale-95 transition"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
              )}
              {headerBrandService ? (
                <ServiceBrandBadge service={headerBrandService} size="md" />
              ) : (
                <TspLogo size="md" />
              )}
              <div className="min-w-0">
                <div className="text-lg font-extrabold leading-tight tracking-tight truncate">
                  {headerTheme ? headerTheme.label : 'TSP'}
                </div>
                <div
                  className={`text-xs font-semibold truncate ${
                    headerTheme ? headerTheme.accentDarkClass : 'text-[var(--tsp-text-muted)]'
                  }`}
                >
                  {headerTheme ? headerTheme.subtitle : 'Exchange System'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {user && registrationPaid && !isBlocked && !inMaintenance && !isCaawimoOpen && (
                <button
                  type="button"
                  onClick={openScanner}
                  aria-label="Scan Sarriflaha"
                  title="Scan Sarriflaha"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--tsp-border)] bg-[var(--tsp-card)] text-[var(--tsp-text)] shadow-xs hover:bg-[var(--tsp-surface-subtle)] active:scale-95 transition"
                >
                  <ScannerFrameIcon />
                </button>
              )}

              <button
                type="button"
                onClick={() => setDarkMode((prev) => !prev)}
                aria-label={darkMode ? 'U beddel iftiinka' : 'U beddel mugdiga'}
                title={darkMode ? 'Light Mode' : 'Dark Mode'}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--tsp-border)] bg-[var(--tsp-card)] text-[var(--tsp-text)] shadow-xs hover:bg-[var(--tsp-surface-subtle)] active:scale-95 transition"
              >
                {darkMode ? (
                  <Sun className="h-5 w-5 text-[#12C9F3]" />
                ) : (
                  <CrescentMoonIcon />
                )}
              </button>

              {user && (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  aria-label="Ka bax akoonka"
                  title="Ka bax (Sign out)"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--tsp-border)] bg-[var(--tsp-card)] text-[var(--tsp-text)] shadow-xs hover:bg-[var(--tsp-surface-subtle)] active:scale-95 transition"
                >
                  <LogOut className="h-4 w-4 text-[#E53935]" />
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-3 pb-6 sm:px-6">
          <ErrorBoundary>
            {!user && !pendingSignup ? (
              <AuthScreen
                initialDraft={returnedDraft}
                onStartSignupPayment={(draft) => {
                  setReturnedDraft(null);
                  setPendingSignup(draft);
                }}
                onAdminSignedIn={() => setPreferAdminLanding(true)}
              />
            ) : !user && pendingSignup ? (
              <RegistrationPaymentScreen
                pendingSignup={pendingSignup}
                initialName={pendingSignup.name}
                registrationFeeSlsh={systemConfig.registration_fee_slsh}
                onCompleted={(profile, signedInUser) => {
                  setPendingSignup(null);
                  setReturnedDraft(null);
                  setUser(signedInUser);
                  setUserProfile(profile);
                  setProfileLoading(false);
                  setActiveHubService('hub');
                }}
                onBackOrSignOut={() => {
                  setReturnedDraft(pendingSignup);
                  setPendingSignup(null);
                }}
              />
            ) : user && isBlocked ? (
              <section className="tsp-card mx-auto mt-6 max-w-md p-6 text-center space-y-4">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E53935]/10 text-[#E53935]">
                  <Ban className="h-7 w-7" />
                </div>
                <h1 className="text-xl font-extrabold tracking-tight">
                  Akoonkaaga Waa La Xidhay
                </h1>
                <p className="text-sm text-[var(--tsp-text-muted)]">
                  Maamulka nidaamka ayaa hakiyey isticmaalka akoonkan. Fadlan la xidhiidh maamulka haddii aad u baahan tahay in dib loo furo.
                </p>
                {userProfile?.blocked_reason && (
                  <div className="rounded-xl border border-[#E53935]/30 bg-[#E53935]/10 px-4 py-3 text-xs font-medium text-[#E53935]">
                    Sababta: {userProfile.blocked_reason}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="tsp-btn-primary w-full px-5 text-sm uppercase"
                >
                  Ka Bax Akoonka
                </button>
              </section>
            ) : user && inMaintenance ? (
              <section className="tsp-card mx-auto mt-6 max-w-md p-6 text-center space-y-4">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <Wrench className="h-7 w-7" />
                </div>
                <h1 className="text-xl font-extrabold tracking-tight">
                  Dayactir Ayaa Socda
                </h1>
                <p className="text-sm text-[var(--tsp-text)] whitespace-pre-wrap">
                  {systemConfig.maintenance_message}
                </p>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="tsp-btn-primary flex flex-1 items-center justify-center gap-2 px-4 text-sm"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>Dib u Hubi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 text-sm font-semibold"
                  >
                    Ka Bax
                  </button>
                </div>
              </section>
            ) : user && !registrationPaid ? (
              <RegistrationPaymentScreen
                existingUser={user}
                initialName={userProfile?.name || user.displayName || ''}
                registrationFeeSlsh={systemConfig.registration_fee_slsh}
                onCompleted={(profile, signedInUser) => {
                  setUser(signedInUser);
                  setUserProfile(profile);
                  setProfileLoading(false);
                  setActiveHubService('hub');
                }}
                onBackOrSignOut={handleSignOut}
              />
            ) : isActiveServiceClosedForUser ? (
              <section className="tsp-card mx-auto mt-6 max-w-md p-6 text-center space-y-4">
                <div className="flex justify-center">
                  <ServiceBrandBadge service={resolvedActiveService} size="xl" />
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    Adeeggan Waa Xidhan Yahay
                  </p>
                  <h1 className="text-xl font-extrabold tracking-tight">
                    {SERVICE_THEMES[resolvedActiveService].label} — Waa La Soo Wadaa
                  </h1>
                  <p className="text-sm leading-relaxed text-[var(--tsp-text)] whitespace-pre-wrap break-words">
                    {systemConfig.service_closed_message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openHubHome}
                  className="tsp-btn-primary flex min-h-[48px] w-full items-center justify-center px-5 text-sm uppercase"
                >
                  Ku Noqo Bogga Hore
                </button>
              </section>
            ) : isCaawimoOpen && user ? (
              isAdmin ? (
                <AdminCaawimoView user={user} onBack={openHubHome} />
              ) : (
                <HelpChatTab user={user} onBack={openHubHome} />
              )
            ) : (
              <Outlet />
            )}
          </ErrorBoundary>
        </main>

        <footer className="py-5 text-center text-xs font-medium text-[var(--tsp-text-muted)]">
          TSP Exchange System
        </footer>

        <ForceUpdateModal
          open={Boolean(!isAdmin && !isBlocked && !inMaintenance && hasPendingUpdate)}
          appliedVersion={appliedVersion}
          latestRelease={latestRelease}
          onApplyUpdate={applyAppUpdate}
        />

        <ToastHost />
      </div>
      )}
    </RootShellContext.Provider>
  );
};
