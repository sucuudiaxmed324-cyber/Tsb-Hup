import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Outlet } from '@tanstack/react-router';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { LogOut, Sun } from 'lucide-react';
import { AuthScreen, LoadingSplashScreen } from '../components/AuthScreen';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { RegistrationPaymentScreen } from '../components/RegistrationPaymentScreen';
import { ToastHost } from '../components/ToastHost';
import { TspLogo } from '../components/TspLogo';
import {
  auth,
  fetchUserProfile,
  signOutUser,
  type PendingSignupDraft,
  type UserProfileData,
} from '../lib/firebase';
import { initializeTspNotifications } from '../lib/tsp-notifications';

interface RootShellContextValue {
  openScanner: () => void;
  scannerSignal: number;
  user: User | null;
  authReady: boolean;
}

export const RootShellContext = React.createContext<RootShellContextValue>({
  openScanner: () => undefined,
  scannerSignal: 0,
  user: null,
  authReady: false,
});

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
      }
      setFirebaseSettled(true);
    });
    return () => {
      window.clearTimeout(timer);
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    // Skip redundant loading spinner if already resolved by completeSignupWithVerifiedPayment
    if (userProfile?.uid === user.uid && userProfile.registration_paid) {
      setProfileLoading(false);
      return;
    }

    let cancelled = false;
    setProfileLoading(true);
    void fetchUserProfile(user)
      .then((profile) => {
        if (!cancelled) {
          setUserProfile(profile);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUserProfile({
            uid: user.uid,
            name: user.displayName || user.email?.split('@')[0] || 'TSP User',
            email: user.email || '',
            registration_paid: false,
          });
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
  }, [user, userProfile?.registration_paid, userProfile?.uid]);

  const authReady = firebaseSettled && splashMinElapsed && (!user || !profileLoading);
  const registrationPaid = Boolean(user && userProfile?.registration_paid);

  const openScanner = () => {
    setScannerSignal((n) => n + 1);
  };

  const handleSignOut = async () => {
    await signOutUser();
    setUserProfile(null);
    setPendingSignup(null);
    setReturnedDraft(null);
    queryClient.clear();
  };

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
        authReady: authReady && registrationPaid,
      }}
    >
      <div className="min-h-dvh flex flex-col bg-[var(--tsp-bg)] text-[var(--tsp-text)]">
        <header className="sticky top-0 z-40 border-b border-[var(--tsp-border)] bg-[var(--tsp-card)]/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <TspLogo size="md" />
              <div className="min-w-0">
                <div className="text-lg font-extrabold leading-tight tracking-tight truncate">
                  TSP
                </div>
                <div className="text-xs text-[var(--tsp-text-muted)] truncate">
                  Exchange System
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {user && registrationPaid && (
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
              />
            ) : !user && pendingSignup ? (
              <RegistrationPaymentScreen
                pendingSignup={pendingSignup}
                initialName={pendingSignup.name}
                onCompleted={(profile, signedInUser) => {
                  setPendingSignup(null);
                  setReturnedDraft(null);
                  setUser(signedInUser);
                  setUserProfile(profile);
                  setProfileLoading(false);
                }}
                onBackOrSignOut={() => {
                  setReturnedDraft(pendingSignup);
                  setPendingSignup(null);
                }}
              />
            ) : user && !registrationPaid ? (
              <RegistrationPaymentScreen
                existingUser={user}
                initialName={userProfile?.name || user.displayName || ''}
                onCompleted={(profile, signedInUser) => {
                  setUser(signedInUser);
                  setUserProfile(profile);
                  setProfileLoading(false);
                }}
                onBackOrSignOut={handleSignOut}
              />
            ) : (
              <Outlet />
            )}
          </ErrorBoundary>
        </main>

        <footer className="py-5 text-center text-xs font-medium text-[var(--tsp-text-muted)]">
          TSP Exchange System
        </footer>

        <ToastHost />
      </div>
    </RootShellContext.Provider>
  );
};
