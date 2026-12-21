import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpCircle,
  Ban,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Eye,
  FileSpreadsheet,
  Globe,
  Headphones,
  Loader2,
  Lock,
  LockOpen,
  MailCheck,
  Minus,
  Pencil,
  Plus,
  ReceiptText,
  RefreshCw,
  ScanLine,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  Wrench,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import { ImageZoomModal } from './ImageZoomModal';
import {
  compareSemver,
  formatVersionBadge,
  normalizeSemver,
} from '../lib/app-version';
import {
  parseChangersExcelFile,
  type ExcelChangerParseResult,
} from '../lib/excel-changers';
import {
  adminApproveUserPayment,
  adminSetPaymentReviewStatus,
  adminSetUserBlocked,
  DEFAULT_MAINTENANCE_MESSAGE,
  DEFAULT_SERVICE_CLOSED_MESSAGE,
  deleteAdminBroadcast,
  deleteAppUpdate,
  deleteDirectUserMessage,
  deletePaymentFailureAttempt,
  fetchUserDevicesForAdmin,
  formatAuthError,
  publishAppUpdate,
  REGISTRATION_PAYMENT_AMOUNT,
  saveServiceClosedMessage,
  sendAdminBroadcast,
  sendAdminVerificationEmail,
  sendDirectUserMessage,
  sendUpdateReminderToOutdatedUsers,
  setMaintenanceMode,
  setRegistrationFeeSlsh,
  setServiceAvailability,
  subscribeAllDirectMessagesForAdmin,
  subscribeAllSupportThreadsForAdmin,
  subscribeAllUsersForAdmin,
  subscribePaymentFailuresForAdmin,
  updateAppUpdate,
} from '../lib/firebase';
import { notifyTspActivity } from '../lib/tsp-notifications';
import {
  batchInsertGlobalChangers,
  deleteGlobalRow,
  formatCurrencyAmount,
  formatPlainNumber,
  insertGlobalRow,
  stripToDigits,
  updateGlobalRow,
} from '../lib/tsp-offline';
import type {
  AdminBroadcast,
  AdminUserRow,
  AppUpdateRelease,
  CurrencyItem,
  DirectMessage,
  ExchangeAmount,
  MoneyChanger,
  PaymentFailureAttempt,
  RegistrationVerificationMethod,
  SendMoneyAmount,
  SendMoneyCurrency,
  SupportThread,
  SystemAppConfig,
  TspService,
  UserDeviceEntry,
} from '../lib/tsp-types';
import { SERVICE_THEMES, ServiceBrandBadge } from './ServiceBrandBadge';
import { SupportChatView } from './SupportChatView';

type AdminSubTab =
  | 'users'
  | 'review'
  | 'catalog'
  | 'excel'
  | 'revenue'
  | 'broadcast'
  | 'help'
  | 'updates'
  | 'system';
type UserFilter = 'all' | 'online' | 'unreviewed' | 'verified' | 'multidevice';
type ReviewBucket = 'unreviewed' | 'verified' | 'rejected' | 'failures';
type RevenueFilter = 'all' | 'paid' | 'unpaid';
type VersionListFilter = 'outdated' | 'updated' | 'all';

function formatVerificationLabel(method?: RegistrationVerificationMethod): string {
  if (method === 'sms_and_screenshot') return 'SMS + Sawir';
  if (method === 'screenshot') return 'Sawir Lagu Xaqiijiyey';
  if (method === 'admin_manual') return 'Maamulka Fasaxay';
  return 'SMS Toos ah';
}

const ONLINE_STALE_MS = 3 * 60 * 1000;

function isUserCurrentlyOnline(row: AdminUserRow, nowMs: number): boolean {
  if (!row.is_online || !row.last_seen_at) return false;
  const ts = new Date(row.last_seen_at).getTime();
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= ONLINE_STALE_MS;
}

function formatShortDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatPlatformLabel(platform?: string): string {
  if (platform === 'android_apk') return 'Android APK';
  if (platform === 'web_mobile') return 'Mobile Web';
  if (platform === 'web_desktop') return 'Desktop Web';
  return 'TSP App';
}

interface AdminPanelProps {
  user: User;
  globalChangers: MoneyChanger[];
  globalCurrencies: CurrencyItem[];
  globalExchangeAmounts: ExchangeAmount[];
  globalSendAmounts: SendMoneyAmount[];
  broadcasts: AdminBroadcast[];
  systemConfig: SystemAppConfig;
  appUpdates: AppUpdateRelease[];
  latestRelease: AppUpdateRelease;
  onOpenSomtelAdmin?: () => void;
  onOpenSoltelcoAdmin?: () => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  user,
  globalChangers,
  globalCurrencies,
  globalExchangeAmounts,
  globalSendAmounts,
  broadcasts,
  systemConfig,
  appUpdates,
  latestRelease,
  onOpenSomtelAdmin,
  onOpenSoltelcoAdmin,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('users');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // User moderation (Block / Unblock / Approve Payment / Proof Screenshot Review)
  const [userActionBusy, setUserActionBusy] = useState<string | null>(null);
  const [userActionError, setUserActionError] = useState<string | null>(null);
  const [blockingTargetUid, setBlockingTargetUid] = useState<string | null>(null);
  const [blockReasonInput, setBlockReasonInput] = useState('');
  const [proofPreviewUser, setProofPreviewUser] = useState<AdminUserRow | null>(null);
  const [proofZoomOpen, setProofZoomOpen] = useState(false);

  useEffect(() => {
    setProofZoomOpen(false);
  }, [proofPreviewUser?.uid]);
  const [reviewBucket, setReviewBucket] = useState<ReviewBucket>('unreviewed');
  const [reviewSearch, setReviewSearch] = useState('');
  const [rejectingReviewUid, setRejectingReviewUid] = useState<string | null>(null);
  const [rejectReviewReason, setRejectReviewReason] = useState('');

  // Failed / fake screenshot attempts & multi-device inspection
  const [paymentFailures, setPaymentFailures] = useState<PaymentFailureAttempt[]>([]);
  const [failuresLoading, setFailuresLoading] = useState(true);
  const [failurePreview, setFailurePreview] = useState<PaymentFailureAttempt | null>(null);
  const [failureZoomOpen, setFailureZoomOpen] = useState(false);
  const [expandedDevicesUid, setExpandedDevicesUid] = useState<string | null>(null);
  const [devicesByUid, setDevicesByUid] = useState<Record<string, UserDeviceEntry[]>>({});
  const [loadingDevicesUid, setLoadingDevicesUid] = useState<string | null>(null);

  useEffect(() => {
    setFailureZoomOpen(false);
  }, [failurePreview?.id]);

  // Help & Support Inbox state
  const [supportThreads, setSupportThreads] = useState<SupportThread[]>([]);
  const [supportLoading, setSupportLoading] = useState(true);
  const [supportError, setSupportError] = useState<string | null>(null);
  const [selectedSupportUid, setSelectedSupportUid] = useState<string>('');
  const supportNotifyMapRef = useRef<Map<string, string>>(new Map());
  const supportInitialLoadedRef = useRef(false);

  // Revenue Ledger filters
  const [revenueFilter, setRevenueFilter] = useState<RevenueFilter>('all');
  const [revenueSearch, setRevenueSearch] = useState('');

  // Maintenance Mode & Registration Fee controls
  const currentRegistrationFee =
    systemConfig.registration_fee_slsh || REGISTRATION_PAYMENT_AMOUNT;
  const [maintMessage, setMaintMessage] = useState(
    systemConfig.maintenance_message || DEFAULT_MAINTENANCE_MESSAGE,
  );
  const [maintBusy, setMaintBusy] = useState(false);
  const [maintError, setMaintError] = useState<string | null>(null);

  // Per-service ON/OFF controls (TELESOM, SOMTEL, SOLTELCO)
  const [serviceClosedMessage, setServiceClosedMessage] = useState(
    systemConfig.service_closed_message || DEFAULT_SERVICE_CLOSED_MESSAGE,
  );
  const [serviceBusyKey, setServiceBusyKey] = useState<TspService | 'message' | null>(null);
  const [serviceError, setServiceError] = useState<string | null>(null);

  const [feeInput, setFeeInput] = useState(() => String(currentRegistrationFee));
  const [feeBusy, setFeeBusy] = useState(false);
  const [feeError, setFeeError] = useState<string | null>(null);

  // Email verification prompt state (if secondary Admin email_verified === false)
  const [emailVerified, setEmailVerified] = useState(user.emailVerified);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);

  // Global Catalog forms
  const [changerIdInput, setChangerIdInput] = useState('');
  const [changerNameInput, setChangerNameInput] = useState('');
  const [currencyCodeInput, setCurrencyCodeInput] = useState('');
  const [currencyNameInput, setCurrencyNameInput] = useState('');
  const [exchangeAmountInput, setExchangeAmountInput] = useState('');
  const [sendCurrencyInput, setSendCurrencyInput] = useState<SendMoneyCurrency>('USD');
  const [sendAmountInput, setSendAmountInput] = useState('');
  const [catalogBusy, setCatalogBusy] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Inline Editing state for Global Catalog rows
  const [editChangerId, setEditChangerId] = useState<string | null>(null);
  const [editChangerNum, setEditChangerNum] = useState('');
  const [editChangerName, setEditChangerName] = useState('');

  const [editCurrencyId, setEditCurrencyId] = useState<string | null>(null);
  const [editCurrencyCode, setEditCurrencyCode] = useState('');
  const [editCurrencyName, setEditCurrencyName] = useState('');

  const [editExAmtId, setEditExAmtId] = useState<string | null>(null);
  const [editExAmtVal, setEditExAmtVal] = useState('');

  const [editSendAmtId, setEditSendAmtId] = useState<string | null>(null);
  const [editSendAmtCur, setEditSendAmtCur] = useState<SendMoneyCurrency>('USD');
  const [editSendAmtVal, setEditSendAmtVal] = useState('');

  // Excel / CSV Bulk Import for Money Changers
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const [excelPreview, setExcelPreview] = useState<ExcelChangerParseResult | null>(null);
  const [excelSkipExisting, setExcelSkipExisting] = useState(true);
  const [excelError, setExcelError] = useState<string | null>(null);
  const [excelBusy, setExcelBusy] = useState(false);

  // Messaging (Broadcast to all OR Direct to one user)
  const [msgMode, setMsgMode] = useState<'all' | 'direct'>('all');
  const [targetUserUid, setTargetUserUid] = useState('');
  const [bcTitle, setBcTitle] = useState('');
  const [bcBody, setBcBody] = useState('');
  const [bcBusy, setBcBusy] = useState(false);
  const [bcError, setBcError] = useState<string | null>(null);
  const [directMessages, setDirectMessages] = useState<DirectMessage[]>([]);

  // App Updates management & outdated user reminders
  const [editingUpdateId, setEditingUpdateId] = useState<string | null>(null);
  const [updVersion, setUpdVersion] = useState('');
  const [updTitle, setUpdTitle] = useState('');
  const [updNotes, setUpdNotes] = useState('');
  const [updUrl, setUpdUrl] = useState('');
  const [updMandatory, setUpdMandatory] = useState(false);
  const [updBusy, setUpdBusy] = useState(false);
  const [updError, setUpdError] = useState<string | null>(null);

  const [remTitle, setRemTitle] = useState('App-ka Update Garee');
  const [remBody, setRemBody] = useState(
    `Nooca cusub ee TSP (${formatVersionBadge(latestRelease.version)}) waa diyaar. Fadlan fur qaybta Updates ee app-ka si aad u cusboonaysiiso.`,
  );
  const [remBusy, setRemBusy] = useState(false);
  const [remError, setRemError] = useState<string | null>(null);
  const [remSuccess, setRemSuccess] = useState<string | null>(null);
  const [versionListFilter, setVersionListFilter] = useState<VersionListFilter>('outdated');

  useEffect(() => {
    setEmailVerified(user.emailVerified);
  }, [user.emailVerified]);

  useEffect(() => {
    setMaintMessage(systemConfig.maintenance_message || DEFAULT_MAINTENANCE_MESSAGE);
  }, [systemConfig.maintenance_message]);

  useEffect(() => {
    setServiceClosedMessage(
      systemConfig.service_closed_message || DEFAULT_SERVICE_CLOSED_MESSAGE,
    );
  }, [systemConfig.service_closed_message]);

  useEffect(() => {
    setFeeInput(String(currentRegistrationFee));
  }, [currentRegistrationFee]);

  useEffect(() => {
    setRemBody(
      `Nooca cusub ee TSP (${formatVersionBadge(latestRelease.version)}) waa diyaar. Fadlan fur qaybta Updates ee app-ka si aad u cusboonaysiiso.`,
    );
  }, [latestRelease.version]);

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    setUsersLoading(true);
    setUsersError(null);
    const unsubUsers = subscribeAllUsersForAdmin(
      (rows) => {
        setUsers(rows);
        setUsersLoading(false);
        setUsersError(null);
      },
      (err) => {
        setUsersLoading(false);
        setUsersError(
          err.message.includes('PERMISSION_DENIED') || err.message.includes('permission')
            ? 'Xogta users-ka waxaa loo furayaa marka email-ka Admin-ka la xaqiijiyo.'
            : err.message,
        );
      },
    );

    const unsubDirect = subscribeAllDirectMessagesForAdmin((rows) => {
      setDirectMessages(rows);
    });

    const unsubSupport = subscribeAllSupportThreadsForAdmin(
      (threads) => {
        setSupportThreads(threads);
        setSupportLoading(false);
        setSupportError(null);

        if (supportInitialLoadedRef.current) {
          for (const t of threads) {
            const prevUpdated = supportNotifyMapRef.current.get(t.id);
            if (
              t.unread_by_admin &&
              t.last_sender_role === 'user' &&
              t.updated_at !== prevUpdated
            ) {
              void notifyTspActivity(
                `Cabasho Cusub (${t.user_name})`,
                t.last_message,
                'info',
              );
            }
          }
        }
        const nextMap = new Map<string, string>();
        for (const t of threads) {
          nextMap.set(t.id, t.updated_at);
        }
        supportNotifyMapRef.current = nextMap;
        supportInitialLoadedRef.current = true;

        setSelectedSupportUid((prev) => {
          if (prev) return prev;
          return threads[0]?.user_uid || '';
        });
      },
      (err) => {
        setSupportLoading(false);
        setSupportError(err.message);
      },
    );

    const unsubFailures = subscribePaymentFailuresForAdmin(
      (rows) => {
        setPaymentFailures(rows);
        setFailuresLoading(false);
      },
      () => {
        setFailuresLoading(false);
      },
    );

    return () => {
      unsubUsers();
      unsubDirect();
      unsubSupport();
      unsubFailures();
    };
  }, []);

  const onlineUsersCount = useMemo(
    () => users.filter((u) => isUserCurrentlyOnline(u, nowMs)).length,
    [users, nowMs],
  );

  const regularUsers = useMemo(
    () => users.filter((u) => u.role !== 'admin'),
    [users],
  );

  // Strictly separated user buckets (zero mixing between active, unreviewed, verified, and rejected)
  const unreviewedUsers = useMemo(
    () =>
      regularUsers.filter(
        (u) =>
          u.registration_paid &&
          !u.is_blocked &&
          u.payment_review_status !== 'verified' &&
          u.payment_review_status !== 'rejected',
      ),
    [regularUsers],
  );

  const verifiedUsers = useMemo(
    () =>
      regularUsers.filter(
        (u) =>
          u.registration_paid &&
          !u.is_blocked &&
          u.payment_review_status === 'verified',
      ),
    [regularUsers],
  );

  const rejectedUsers = useMemo(
    () =>
      regularUsers.filter(
        (u) =>
          !u.registration_paid ||
          u.is_blocked ||
          u.payment_review_status === 'rejected',
      ),
    [regularUsers],
  );

  // Active users shown in main Users tab (excludes rejected / unpaid / no-screenshot users)
  const activePanelUsers = useMemo(
    () =>
      users.filter(
        (u) =>
          u.role === 'admin' ||
          (u.registration_paid &&
            !u.is_blocked &&
            u.payment_review_status !== 'rejected'),
      ),
    [users],
  );

  const activeOnlineCount = useMemo(
    () => activePanelUsers.filter((u) => isUserCurrentlyOnline(u, nowMs)).length,
    [activePanelUsers, nowMs],
  );

  const multiDeviceUsersCount = useMemo(
    () =>
      activePanelUsers.filter(
        (u) => u.role !== 'admin' && (u.known_device_ids?.length ?? 0) >= 2,
      ).length,
    [activePanelUsers],
  );

  const paidUsersCount = useMemo(
    () => regularUsers.filter((u) => u.registration_paid).length,
    [regularUsers],
  );

  const unpaidUsersCount = useMemo(
    () => regularUsers.filter((u) => !u.registration_paid).length,
    [regularUsers],
  );

  const unreadSupportCount = useMemo(
    () => supportThreads.filter((t) => t.unread_by_admin).length,
    [supportThreads],
  );

  const selectedSupportThread = useMemo(() => {
    if (!selectedSupportUid) return null;
    return supportThreads.find((t) => t.user_uid === selectedSupportUid) || null;
  }, [selectedSupportUid, supportThreads]);

  const selectedSupportUserFallback = useMemo(() => {
    if (!selectedSupportUid) return null;
    return regularUsers.find((u) => u.uid === selectedSupportUid) || null;
  }, [regularUsers, selectedSupportUid]);

  const updatedUsers = useMemo(
    () =>
      regularUsers.filter(
        (u) => compareSemver(u.app_version, latestRelease.version) >= 0,
      ),
    [latestRelease.version, regularUsers],
  );

  const outdatedUsers = useMemo(
    () =>
      regularUsers.filter(
        (u) => compareSemver(u.app_version, latestRelease.version) < 0,
      ),
    [latestRelease.version, regularUsers],
  );

  const filteredVersionUsers = useMemo(() => {
    if (versionListFilter === 'updated') return updatedUsers;
    if (versionListFilter === 'outdated') return outdatedUsers;
    return regularUsers;
  }, [outdatedUsers, regularUsers, updatedUsers, versionListFilter]);

  const totalRevenueSlsh = useMemo(
    () =>
      regularUsers
        .filter((u) => u.registration_paid)
        .reduce(
          (sum, u) =>
            sum +
            (typeof u.registration_payment_amount === 'number' && u.registration_payment_amount > 0
              ? u.registration_payment_amount
              : REGISTRATION_PAYMENT_AMOUNT),
          0,
        ),
    [regularUsers],
  );

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activePanelUsers.filter((row) => {
      if (userFilter === 'online' && !isUserCurrentlyOnline(row, nowMs)) return false;
      if (
        userFilter === 'unreviewed' &&
        (row.role === 'admin' || row.payment_review_status === 'verified')
      ) {
        return false;
      }
      if (
        userFilter === 'verified' &&
        (row.role === 'admin' || row.payment_review_status !== 'verified')
      ) {
        return false;
      }
      if (
        userFilter === 'multidevice' &&
        (row.role === 'admin' || (row.known_device_ids?.length ?? 0) < 2)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        (row.registration_payer_phone || '').toLowerCase().includes(q) ||
        (row.device_model || '').toLowerCase().includes(q) ||
        (row.device_os || '').toLowerCase().includes(q) ||
        (row.registration_payment_tx_ref || '').toLowerCase().includes(q)
      );
    });
  }, [activePanelUsers, nowMs, searchQuery, userFilter]);

  const filteredPaymentFailures = useMemo(() => {
    const q = reviewSearch.trim().toLowerCase();
    if (!q) return paymentFailures;
    return paymentFailures.filter(
      (item) =>
        item.user_name.toLowerCase().includes(q) ||
        item.user_email.toLowerCase().includes(q) ||
        (item.sender_phone || '').toLowerCase().includes(q) ||
        item.failure_reason.toLowerCase().includes(q),
    );
  }, [paymentFailures, reviewSearch]);

  const filteredReviewUsers = useMemo(() => {
    const source =
      reviewBucket === 'verified'
        ? verifiedUsers
        : reviewBucket === 'rejected'
          ? rejectedUsers
          : unreviewedUsers;
    const q = reviewSearch.trim().toLowerCase();
    if (!q) return source;
    return source.filter(
      (row) =>
        row.name.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        (row.registration_payer_name || '').toLowerCase().includes(q) ||
        (row.registration_payment_tx_ref || '').toLowerCase().includes(q) ||
        (row.blocked_reason || '').toLowerCase().includes(q),
    );
  }, [rejectedUsers, reviewBucket, reviewSearch, unreviewedUsers, verifiedUsers]);

  const filteredRevenueUsers = useMemo(() => {
    const q = revenueSearch.trim().toLowerCase();
    return regularUsers.filter((row) => {
      if (revenueFilter === 'paid' && !row.registration_paid) return false;
      if (revenueFilter === 'unpaid' && row.registration_paid) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        (row.registration_payer_name || '').toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        (row.registration_payment_tx_ref || '').toLowerCase().includes(q)
      );
    });
  }, [regularUsers, revenueFilter, revenueSearch]);

  const existingGlobalChangerIds = useMemo(
    () => new Set(globalChangers.map((c) => c.changer_id)),
    [globalChangers],
  );

  const handleSendVerifyEmail = async () => {
    if (verifyBusy) return;
    setVerifyBusy(true);
    setVerifyMessage(null);
    try {
      await sendAdminVerificationEmail(user);
      setVerifyMessage(
        `Fariinta xaqiijinta waxaa loo diray ${user.email}. Fur email-kaaga, taabo link-ga, kadibna taabo "Dib u Hubi".`,
      );
    } catch (err) {
      setVerifyMessage(err instanceof Error ? err.message : 'Dirista xaqiijinta way fashilantay.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleReloadVerifyStatus = async () => {
    if (verifyBusy) return;
    setVerifyBusy(true);
    try {
      await user.reload();
      setEmailVerified(user.emailVerified);
      if (user.emailVerified) {
        setVerifyMessage('Email-ka Admin-ka waa la xaqiijiyey!');
      } else {
        setVerifyMessage('Weli lama xaqiijin. Fadlan fur email-ka oo taabo link-ga xaqiijinta.');
      }
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleToggleMaintenance = async (nextEnabled: boolean) => {
    if (maintBusy) return;
    setMaintError(null);
    setMaintBusy(true);
    try {
      await setMaintenanceMode(
        nextEnabled,
        maintMessage,
        user.uid,
        currentRegistrationFee,
        {
          ...systemConfig,
          service_closed_message: serviceClosedMessage,
        },
      );
      void notifyTspActivity(
        nextEnabled ? 'Dayactir Waa La Daaray' : 'App-ku Waa Furan Yahay',
        'Xogta waa la kaydiyey.',
        nextEnabled ? 'warning' : 'success',
      );
    } catch (err) {
      setMaintError(err instanceof Error ? err.message : 'Kaydinta way fashilantay.');
    } finally {
      setMaintBusy(false);
    }
  };

  const handleToggleService = async (service: TspService, nextEnabled: boolean) => {
    if (serviceBusyKey !== null) return;
    setServiceError(null);
    setServiceBusyKey(service);
    const label = SERVICE_THEMES[service].label;
    try {
      await setServiceAvailability(
        service,
        nextEnabled,
        {
          ...systemConfig,
          maintenance_message: maintMessage,
          registration_fee_slsh: currentRegistrationFee,
        },
        user.uid,
        serviceClosedMessage,
      );
      void notifyTspActivity(
        nextEnabled ? `${label} — Waa La Furay (ON)` : `${label} — Waa La Xidhay (OFF)`,
        nextEnabled
          ? `Users-ka hadda way gali karaan adeegga ${label}.`
          : `Users-ka waxaa loo sheegayaa in ${label} la soo wado.`,
        nextEnabled ? 'success' : 'warning',
      );
    } catch (err) {
      setServiceError(
        err instanceof Error ? err.message : 'Kaydinta xaaladda adeegga way fashilantay.',
      );
    } finally {
      setServiceBusyKey(null);
    }
  };

  const handleSaveServiceClosedMessage = async () => {
    if (serviceBusyKey !== null) return;
    setServiceError(null);
    setServiceBusyKey('message');
    try {
      await saveServiceClosedMessage(
        serviceClosedMessage,
        {
          ...systemConfig,
          maintenance_message: maintMessage,
          registration_fee_slsh: currentRegistrationFee,
        },
        user.uid,
      );
      void notifyTspActivity(
        'Fariinta Adeegga Xidhan',
        'Fariinta cusub ee users-ka waa la kaydiyey.',
        'success',
      );
    } catch (err) {
      setServiceError(
        err instanceof Error ? err.message : 'Kaydinta fariinta way fashilantay.',
      );
    } finally {
      setServiceBusyKey(null);
    }
  };

  const handleAdjustRegistrationFee = (delta: number) => {
    const base = Number(stripToDigits(feeInput)) || currentRegistrationFee;
    const next = Math.max(100, Math.min(10_000_000, base + delta));
    setFeeInput(String(next));
    setFeeError(null);
  };

  const handleSaveRegistrationFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (feeBusy) return;
    setFeeError(null);
    const cleanDigits = stripToDigits(feeInput.trim());
    const nextFee = Number(cleanDigits);
    if (!cleanDigits || !Number.isFinite(nextFee) || nextFee < 1 || nextFee > 10_000_000) {
      setFeeError('Fadlan geli qaddar sax ah oo u dhexeeya 1 ilaa 10,000,000 SLSH.');
      return;
    }
    const rounded = Math.round(nextFee);
    setFeeBusy(true);
    try {
      await setRegistrationFeeSlsh(
        rounded,
        {
          ...systemConfig,
          maintenance_message: maintMessage,
          registration_fee_slsh: rounded,
          service_closed_message: serviceClosedMessage,
        },
        user.uid,
      );
      void notifyTspActivity(
        'Khidmada Diiwaangelinta',
        `Xogta waa la kaydiyey. Qiimaha cusub waa ${formatPlainNumber(rounded)} SLSH.`,
        'success',
      );
    } catch (err) {
      setFeeError(err instanceof Error ? err.message : 'Kaydinta lacagta way fashilantay.');
    } finally {
      setFeeBusy(false);
    }
  };

  const handleConfirmBlockUser = async (targetUid: string) => {
    if (userActionBusy) return;
    setUserActionBusy(`block_${targetUid}`);
    setUserActionError(null);
    try {
      await adminSetUserBlocked(targetUid, true, blockReasonInput);
      setBlockingTargetUid(null);
      setBlockReasonInput('');
      void notifyTspActivity('Akoon La Xidhay', 'Xogta waa la kaydiyey.', 'warning');
    } catch (err) {
      setUserActionError(err instanceof Error ? err.message : 'Xidhitaanka akoonka wuu fashilmay.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleUnblockUser = async (targetUid: string) => {
    if (userActionBusy) return;
    setUserActionBusy(`unblock_${targetUid}`);
    setUserActionError(null);
    try {
      await adminSetUserBlocked(targetUid, false);
      void notifyTspActivity('Akoon La Furay', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setUserActionError(err instanceof Error ? err.message : 'Furitaanka akoonka wuu fashilmay.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleApproveUserPayment = async (row: AdminUserRow) => {
    if (userActionBusy) return;
    setUserActionBusy(`pay_${row.uid}`);
    setUserActionError(null);
    try {
      await adminApproveUserPayment(row.uid, row.name, currentRegistrationFee);
      if (proofPreviewUser?.uid === row.uid) setProofPreviewUser(null);
      void notifyTspActivity(
        'Lacag-Bixin La Fasaxay',
        'User-ka waxaa loo gudbiyey qaybta La Baadhay & Sax.',
        'success',
      );
    } catch (err) {
      setUserActionError(err instanceof Error ? err.message : 'Fasaxa lacagta wuu fashilmay.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleVerifyUserPayment = async (row: AdminUserRow) => {
    if (userActionBusy) return;
    setUserActionBusy(`verify_${row.uid}`);
    setUserActionError(null);
    try {
      await adminSetPaymentReviewStatus(row.uid, 'verified');
      if (proofPreviewUser?.uid === row.uid) setProofPreviewUser(null);
      void notifyTspActivity(
        'Sawirka Waa La Xaqiijiyey',
        `${row.name} waxaa loo raray qaybta Users-ka La Baadhay & Sax.`,
        'success',
      );
    } catch (err) {
      setUserActionError(err instanceof Error ? err.message : 'Xaqiijinta sawirku way fashilantay.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleDeletePaymentFailure = async (attemptId: string) => {
    if (userActionBusy) return;
    setUserActionBusy(`del_pf_${attemptId}`);
    setUserActionError(null);
    try {
      await deletePaymentFailureAttempt(attemptId);
      if (failurePreview?.id === attemptId) setFailurePreview(null);
      void notifyTspActivity('La Tirtiray', 'Isku-daygii fashilmay waa la tirtiray.', 'info');
    } catch (err) {
      setUserActionError(err instanceof Error ? err.message : 'Tirtirista way fashilantay.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleBlockFromFailure = async (item: PaymentFailureAttempt) => {
    if (userActionBusy || !item.uid) return;
    setUserActionBusy(`block_pf_${item.id}`);
    setUserActionError(null);
    try {
      await adminSetUserBlocked(
        item.uid,
        true,
        `Sawir lacag-bixin oo aan sax ahayn: ${item.failure_reason.slice(0, 180)}`,
      );
      if (failurePreview?.id === item.id) setFailurePreview(null);
      void notifyTspActivity(
        'Akoon La Xidhay',
        `${item.user_name} waa la xidhay.`,
        'warning',
      );
    } catch (err) {
      setUserActionError(err instanceof Error ? err.message : 'Xidhitaanka akoonka wuu fashilmay.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleToggleInspectDevices = async (targetUid: string) => {
    if (expandedDevicesUid === targetUid) {
      setExpandedDevicesUid(null);
      return;
    }
    setExpandedDevicesUid(targetUid);
    setLoadingDevicesUid(targetUid);
    try {
      const list = await fetchUserDevicesForAdmin(targetUid);
      setDevicesByUid((prev) => ({ ...prev, [targetUid]: list }));
    } finally {
      setLoadingDevicesUid((prev) => (prev === targetUid ? null : prev));
    }
  };

  const handleSendMultiDeviceWarning = async (row: AdminUserRow) => {
    if (userActionBusy) return;
    setUserActionBusy(`warn_dev_${row.uid}`);
    setUserActionError(null);
    try {
      const deviceCount = row.known_device_ids?.length ?? 2;
      await sendDirectUserMessage(
        row.uid,
        row.email,
        'Digniin: Laba Qalab oo Kala Duwan',
        `Waxaa la ogaaday in akoonkaaga (${row.email}) lagu isticmaalayo ${deviceCount} qalab oo kala duwan. Fadlan hal qalab oo keliya ku isticmaal akoonkaaga si aan loo xidhin.`,
        { uid: user.uid, name: user.displayName || 'TSP Admin' },
      );
      void notifyTspActivity(
        'Digniin La Diray',
        `Digniin ku saabsan laba qalab ayaa loo diray ${row.name}.`,
        'success',
      );
    } catch (err) {
      setUserActionError(err instanceof Error ? err.message : 'Dirista digniintu way fashilantay.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleReturnToUnreviewed = async (row: AdminUserRow) => {
    if (userActionBusy) return;
    setUserActionBusy(`pending_${row.uid}`);
    setUserActionError(null);
    try {
      await adminSetPaymentReviewStatus(row.uid, 'pending');
      void notifyTspActivity(
        'Dib U Baadhis',
        `${row.name} waxaa lagu celiyey qaybta Aan La Baadhin.`,
        'info',
      );
    } catch (err) {
      setUserActionError(err instanceof Error ? err.message : 'Dib u celintu way fashilantay.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleRejectUserPayment = async (targetUid: string, targetName?: string) => {
    if (userActionBusy) return;
    setUserActionBusy(`reject_${targetUid}`);
    setUserActionError(null);
    try {
      await adminSetPaymentReviewStatus(targetUid, 'rejected', rejectReviewReason);
      setRejectingReviewUid(null);
      setRejectReviewReason('');
      if (proofPreviewUser?.uid === targetUid) setProofPreviewUser(null);
      void notifyTspActivity(
        'User Waa La Diiday & La Xidhay',
        `${targetName || 'User-ka'} waxaa loo raray qaybta La Diiday.`,
        'warning',
      );
    } catch (err) {
      setUserActionError(err instanceof Error ? err.message : 'Diidmada user-ku way fashilantay.');
    } finally {
      setUserActionBusy(null);
    }
  };

  const handleAddGlobalChanger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (catalogBusy) return;
    setCatalogError(null);
    const cleanId = stripToDigits(changerIdInput.trim());
    const cleanName = changerNameInput.trim();
    if (!cleanId || !cleanName) {
      setCatalogError('Fadlan buuxi Money Changer ID iyo Name.');
      return;
    }
    setCatalogBusy('add_changer');
    try {
      await insertGlobalRow('money_changers', { changer_id: cleanId, name: cleanName }, user.uid);
      setChangerIdInput('');
      setChangerNameInput('');
      void notifyTspActivity('Sarrifle Guud', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Kaydinta way fashilantay.');
    } finally {
      setCatalogBusy(null);
    }
  };

  const handleSaveChangerEdit = async (rowId: string) => {
    if (catalogBusy) return;
    setCatalogError(null);
    const cleanId = stripToDigits(editChangerNum.trim());
    const cleanName = editChangerName.trim();
    if (!cleanId || !cleanName) {
      setCatalogError('Fadlan geli ID iyo Magac sax ah.');
      return;
    }
    setCatalogBusy(`edit_${rowId}`);
    try {
      await updateGlobalRow(
        'money_changers',
        rowId,
        { changer_id: cleanId, name: cleanName },
        user.uid,
      );
      setEditChangerId(null);
      void notifyTspActivity('Sarrifle Guud', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Wax ka beddelka wuu fashilmay.');
    } finally {
      setCatalogBusy(null);
    }
  };

  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setExcelError(null);
    setExcelBusy(true);
    try {
      const parsed = await parseChangersExcelFile(file, existingGlobalChangerIds);
      setExcelPreview(parsed);
      setExcelSkipExisting(true);
    } catch (err) {
      setExcelPreview(null);
      setExcelError(err instanceof Error ? err.message : 'Akhrinta faylka Excel-ka way fashilantay.');
    } finally {
      setExcelBusy(false);
    }
  };

  const handleImportExcelChangers = async () => {
    if (!excelPreview || excelBusy) return;
    const toSave = excelSkipExisting
      ? excelPreview.items.filter((item) => !item.alreadyExists)
      : excelPreview.items;
    if (toSave.length === 0) {
      setExcelError('Dhammaan sariflaysha faylkan hore ayey ugu jireen liiska.');
      return;
    }
    setExcelError(null);
    setExcelBusy(true);
    try {
      const res = await batchInsertGlobalChangers(
        toSave.map((item) => ({ changer_id: item.changer_id, name: item.name })),
        user.uid,
      );
      setExcelPreview(null);
      void notifyTspActivity(
        `${res.inserted} Sarrifle La Soo Geliyey`,
        'Xogta waa la kaydiyey.',
        'success',
      );
    } catch (err) {
      setExcelError(err instanceof Error ? err.message : 'Kaydinta Excel-ka way fashilantay.');
    } finally {
      setExcelBusy(false);
    }
  };

  const handleAddGlobalCurrency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (catalogBusy) return;
    setCatalogError(null);
    const code = currencyCodeInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const name = currencyNameInput.trim();
    if (code.length < 2 || !name) {
      setCatalogError('Fadlan geli Currency Code (ugu yaraan 2 xaraf) iyo Currency Name.');
      return;
    }
    setCatalogBusy('add_currency');
    try {
      await insertGlobalRow('currencies', { code, name }, user.uid);
      setCurrencyCodeInput('');
      setCurrencyNameInput('');
      void notifyTspActivity('Lacag Guud', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Kaydinta way fashilantay.');
    } finally {
      setCatalogBusy(null);
    }
  };

  const handleSaveCurrencyEdit = async (rowId: string) => {
    if (catalogBusy) return;
    setCatalogError(null);
    const code = editCurrencyCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const name = editCurrencyName.trim();
    if (code.length < 2 || !name) {
      setCatalogError('Fadlan geli Code (ugu yaraan 2 xaraf) iyo Magac sax ah.');
      return;
    }
    setCatalogBusy(`edit_${rowId}`);
    try {
      await updateGlobalRow('currencies', rowId, { code, name }, user.uid);
      setEditCurrencyId(null);
      void notifyTspActivity('Lacag Guud', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Wax ka beddelka wuu fashilmay.');
    } finally {
      setCatalogBusy(null);
    }
  };

  const handleAddGlobalExchangeAmount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (catalogBusy) return;
    setCatalogError(null);
    const clean = stripToDigits(exchangeAmountInput.trim());
    const amount = Number(clean);
    if (!clean || !Number.isFinite(amount) || amount <= 0) {
      setCatalogError('Fadlan geli qaddar sax ah oo ka weyn 0.');
      return;
    }
    setCatalogBusy('add_ex_amount');
    try {
      await insertGlobalRow('exchange_amounts', { amount }, user.uid);
      setExchangeAmountInput('');
      void notifyTspActivity('Qaddar Sarrif', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Kaydinta way fashilantay.');
    } finally {
      setCatalogBusy(null);
    }
  };

  const handleSaveExAmtEdit = async (rowId: string) => {
    if (catalogBusy) return;
    setCatalogError(null);
    const clean = stripToDigits(editExAmtVal.trim());
    const amount = Number(clean);
    if (!clean || !Number.isFinite(amount) || amount <= 0) {
      setCatalogError('Fadlan geli qaddar sax ah oo ka weyn 0.');
      return;
    }
    setCatalogBusy(`edit_${rowId}`);
    try {
      await updateGlobalRow('exchange_amounts', rowId, { amount }, user.uid);
      setEditExAmtId(null);
      void notifyTspActivity('Qaddar Sarrif', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Wax ka beddelka wuu fashilmay.');
    } finally {
      setCatalogBusy(null);
    }
  };

  const handleAddGlobalSendAmount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (catalogBusy) return;
    setCatalogError(null);
    const clean = stripToDigits(sendAmountInput.trim());
    const amount = Number(clean);
    if (!clean || !Number.isFinite(amount) || amount <= 0) {
      setCatalogError('Fadlan geli qaddar sax ah oo ka weyn 0.');
      return;
    }
    setCatalogBusy('add_send_amount');
    try {
      await insertGlobalRow(
        'send_money_amounts',
        { currency: sendCurrencyInput, amount },
        user.uid,
      );
      setSendAmountInput('');
      void notifyTspActivity('Qaddar Diris', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Kaydinta way fashilantay.');
    } finally {
      setCatalogBusy(null);
    }
  };

  const handleSaveSendAmtEdit = async (rowId: string) => {
    if (catalogBusy) return;
    setCatalogError(null);
    const clean = stripToDigits(editSendAmtVal.trim());
    const amount = Number(clean);
    if (!clean || !Number.isFinite(amount) || amount <= 0) {
      setCatalogError('Fadlan geli qaddar sax ah oo ka weyn 0.');
      return;
    }
    setCatalogBusy(`edit_${rowId}`);
    try {
      await updateGlobalRow(
        'send_money_amounts',
        rowId,
        { currency: editSendAmtCur, amount },
        user.uid,
      );
      setEditSendAmtId(null);
      void notifyTspActivity('Qaddar Diris', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Wax ka beddelka wuu fashilmay.');
    } finally {
      setCatalogBusy(null);
    }
  };

  const handleDeleteGlobal = async (
    table: 'money_changers' | 'currencies' | 'exchange_amounts' | 'send_money_amounts',
    id: string,
  ) => {
    if (catalogBusy) return;
    setCatalogError(null);
    setCatalogBusy(`del_${id}`);
    try {
      await deleteGlobalRow(table, id);
      void notifyTspActivity('Admin', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Tirtirista way fashilantay.');
    } finally {
      setCatalogBusy(null);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bcBusy) return;
    setBcError(null);
    if (!bcTitle.trim() || !bcBody.trim()) {
      setBcError('Fadlan qor cinwaanka fariinta (Title) iyo nuxurka (Message).');
      return;
    }

    if (msgMode === 'direct' && !targetUserUid) {
      setBcError('Fadlan dooro user-ka gaarka ah ee aad fariinta u dirayso.');
      return;
    }

    setBcBusy(true);
    try {
      if (msgMode === 'all') {
        await sendAdminBroadcast(bcTitle, bcBody, {
          uid: user.uid,
          name: user.displayName || 'TSP Admin',
        });
        void notifyTspActivity(
          'Fariinta waa la diray',
          'Dhammaan users-ka isticmaalaya app-ka waxay helayaan fariintan.',
          'success',
        );
      } else {
        const target = users.find((u) => u.uid === targetUserUid);
        await sendDirectUserMessage(
          targetUserUid,
          target?.email,
          bcTitle,
          bcBody,
          {
            uid: user.uid,
            name: user.displayName || 'TSP Admin',
          },
        );
        void notifyTspActivity(
          'Fariin Gaar ah',
          `Fariinta waxaa loo diray ${target?.name || 'User-ka la doortay'}.`,
          'success',
        );
      }
      setBcTitle('');
      setBcBody('');
    } catch (err) {
      setBcError(err instanceof Error ? err.message : 'Dirista fariinta way fashilantay.');
    } finally {
      setBcBusy(false);
    }
  };

  const handleDeleteBroadcast = async (id: string) => {
    try {
      await deleteAdminBroadcast(id);
      void notifyTspActivity('Fariinta waa la tirtiray', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setBcError(err instanceof Error ? err.message : 'Tirtirista fariinta way fashilantay.');
    }
  };

  const handleDeleteDirectMessage = async (id: string) => {
    try {
      await deleteDirectUserMessage(id);
      void notifyTspActivity('Fariinta waa la tirtiray', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setBcError(err instanceof Error ? err.message : 'Tirtirista fariinta way fashilantay.');
    }
  };

  const resetUpdateForm = () => {
    setEditingUpdateId(null);
    setUpdVersion('');
    setUpdTitle('');
    setUpdNotes('');
    setUpdUrl('');
    setUpdMandatory(false);
    setUpdError(null);
  };

  const handleSaveAppUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (updBusy) return;
    setUpdError(null);
    setUpdBusy(true);
    try {
      if (editingUpdateId) {
        await updateAppUpdate(editingUpdateId, {
          version: updVersion,
          title: updTitle,
          notes: updNotes,
          download_url: updUrl,
          is_mandatory: updMandatory,
        });
      } else {
        await publishAppUpdate(
          {
            version: updVersion,
            title: updTitle,
            notes: updNotes,
            download_url: updUrl,
            is_mandatory: updMandatory,
          },
          user.uid,
        );
      }
      resetUpdateForm();
      void notifyTspActivity('Cusboonaysiinta App-ka', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setUpdError(err instanceof Error ? err.message : 'Kaydinta update-ka way fashilantay.');
    } finally {
      setUpdBusy(false);
    }
  };

  const handleDeleteAppUpdate = async (id: string) => {
    if (updBusy) return;
    setUpdError(null);
    setUpdBusy(true);
    try {
      await deleteAppUpdate(id);
      if (editingUpdateId === id) {
        resetUpdateForm();
      }
      void notifyTspActivity('Update La Tirtiray', 'Xogta waa la kaydiyey.', 'success');
    } catch (err) {
      setUpdError(err instanceof Error ? err.message : 'Tirtirista update-ka way fashilantay.');
    } finally {
      setUpdBusy(false);
    }
  };

  const handleRemindOutdatedUsers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (remBusy) return;
    setRemError(null);
    setRemSuccess(null);
    if (outdatedUsers.length === 0) {
      setRemError('Dhammaan users-ku waxay marayaan nooca ugu dambeeyey.');
      return;
    }
    setRemBusy(true);
    try {
      const sent = await sendUpdateReminderToOutdatedUsers(
        outdatedUsers.map((u) => ({ uid: u.uid, email: u.email })),
        remTitle,
        remBody,
        {
          uid: user.uid,
          name: user.displayName || 'TSP Admin',
        },
      );
      const okMsg = `Fariinta update-ka waa loo diray ${sent} user. Waad ku celcelin kartaa mar kasta oo aad rabto.`;
      setRemSuccess(okMsg);
      void notifyTspActivity('Fariinta Update-ka Waa La Diray', okMsg, 'success');
    } catch (err) {
      setRemError(formatAuthError(err));
    } finally {
      setRemBusy(false);
    }
  };

  const excelImportCount = useMemo(() => {
    if (!excelPreview) return 0;
    return excelSkipExisting ? excelPreview.newItemsCount : excelPreview.items.length;
  }, [excelPreview, excelSkipExisting]);

  const renderRegistrationFeeEditorCard = () => (
    <form onSubmit={(e) => void handleSaveRegistrationFee(e)} className="tsp-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#063CA4]/10 text-[#063CA4] dark:bg-[#12C9F3]/15 dark:text-[#12C9F3]">
            <Coins className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold">Lacagta Diiwaangelinta Users-ka (SLSH)</h2>
            <p className="text-xs text-[var(--tsp-text-muted)]">
              Halkan ka kordhi, ka yaree, ama ka beddel khidmada laga qaadayo user-ka cusub (tusaale: 5000 SLSH).
            </p>
          </div>
        </div>
        <div className="rounded-xl border border-[#12A150]/30 bg-[#12A150]/10 px-3 py-1.5 text-xs font-extrabold text-[#12A150] tabular-nums">
          Qiimaha Hadda: {formatPlainNumber(currentRegistrationFee)} SLSH
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div>
          <label htmlFor="reg-fee-input" className="mb-1.5 block text-sm font-bold">
            Qiimaha Cusub ee Diiwaangelinta (SLSH)
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={feeBusy}
              onClick={() => handleAdjustRegistrationFee(-500)}
              aria-label="Yaree 500 SLSH"
              className="inline-flex h-[48px] shrink-0 items-center justify-center gap-1 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3 text-xs font-bold hover:bg-[var(--tsp-surface-subtle)] disabled:opacity-50"
            >
              <Minus className="h-3.5 w-3.5" />
              <span>500</span>
            </button>
            <input
              id="reg-fee-input"
              type="text"
              inputMode="numeric"
              value={feeInput}
              onChange={(e) => {
                setFeeInput(stripToDigits(e.target.value));
                setFeeError(null);
              }}
              placeholder="5000"
              className="tsp-input flex-1 text-center font-mono text-base font-extrabold tabular-nums"
              disabled={feeBusy}
            />
            <button
              type="button"
              disabled={feeBusy}
              onClick={() => handleAdjustRegistrationFee(500)}
              aria-label="Kordhi 500 SLSH"
              className="inline-flex h-[48px] shrink-0 items-center justify-center gap-1 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3 text-xs font-bold hover:bg-[var(--tsp-surface-subtle)] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>500</span>
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={feeBusy}
          className="tsp-btn-primary inline-flex min-h-[48px] items-center justify-center gap-2 px-5 text-xs uppercase disabled:opacity-50 whitespace-nowrap"
        >
          {feeBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          <span>{feeBusy ? 'Waa la kaydinayaa...' : 'KAYDI LACAGTA CUSUB'}</span>
        </button>
      </div>

      {feeError && (
        <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
          {feeError}
        </div>
      )}
    </form>
  );

  return (
    <div className="space-y-5">
      {/* Header banner + KPIs */}
      <section className="tsp-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#063CA4]/10 text-[#063CA4] dark:bg-[#12C9F3]/15 dark:text-[#12C9F3]">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-extrabold tracking-tight truncate">Admin Control</h1>
              <p className="text-xs text-[var(--tsp-text-muted)] truncate">
                {user.email} · Maamulka Guud ee Users-ka, Sariflaysha iyo Dakhliga
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenSomtelAdmin && (
              <button
                type="button"
                onClick={onOpenSomtelAdmin}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#FFE000]/60 bg-[#02329E] px-3 text-xs font-extrabold text-white whitespace-nowrap transition hover:brightness-110 active:scale-95"
              >
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#FFE000]" aria-hidden="true" />
                <span>Maamul SOMTEL</span>
              </button>
            )}

            {onOpenSoltelcoAdmin && (
              <button
                type="button"
                onClick={onOpenSoltelcoAdmin}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-fuchsia-300/60 bg-[#3B178F] px-3 text-xs font-extrabold text-white whitespace-nowrap transition hover:brightness-110 active:scale-95"
              >
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-fuchsia-300" aria-hidden="true" />
                <span>Maamul SOLTELCO</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSubTab('revenue')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#063CA4]/30 bg-[#063CA4]/10 px-3 text-xs font-bold text-[#063CA4] dark:border-[#12C9F3]/30 dark:bg-[#12C9F3]/15 dark:text-[#12C9F3] whitespace-nowrap transition hover:opacity-90 tabular-nums"
            >
              <Coins className="h-3.5 w-3.5 shrink-0" />
              <span>Khidmada: {formatPlainNumber(currentRegistrationFee)} SLSH</span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('system')}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold whitespace-nowrap transition ${
                !systemConfig.telesom_enabled ||
                !systemConfig.somtel_enabled ||
                !systemConfig.soltelco_enabled
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-[#12A150]/40 bg-[#12A150]/10 text-[#12A150]'
              }`}
            >
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>
                {(() => {
                  const openCount = [
                    systemConfig.telesom_enabled !== false,
                    systemConfig.somtel_enabled !== false,
                    systemConfig.soltelco_enabled !== false,
                  ].filter(Boolean).length;
                  return openCount === 3
                    ? 'Adeegyada: 3/3 ON'
                    : `Adeegyada: ${openCount}/3 ON`;
                })()}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSubTab('system')}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold whitespace-nowrap transition ${
                systemConfig.maintenance_mode
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] text-[var(--tsp-text)] hover:bg-[var(--tsp-surface-subtle)]'
              }`}
            >
              <Wrench className="h-3.5 w-3.5 shrink-0" />
              <span>
                {systemConfig.maintenance_mode ? 'Dayactir: Daaran' : 'Dayactir: Damiyay'}
              </span>
            </button>
          </div>
        </div>

        {!emailVerified && user.uid !== 'NLodc9DaPdNllvY4ETU5SgAQgtk1' && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs space-y-2.5">
            <div className="font-semibold text-[var(--tsp-text)]">
              Si amniga app-ka u shaqeeyo 100%, fadlan hal mar xaqiiji email-ka Admin-ka ({user.email}).
            </div>
            {verifyMessage && (
              <div className="text-[var(--tsp-text-muted)]">{verifyMessage}</div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={verifyBusy}
                onClick={() => void handleSendVerifyEmail()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#063CA4] px-3 text-xs font-semibold text-white whitespace-nowrap"
              >
                <MailCheck className="h-3.5 w-3.5" />
                Dir Link-ga Xaqiijinta
              </button>
              <button
                type="button"
                disabled={verifyBusy}
                onClick={() => void handleReloadVerifyStatus()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 text-xs font-semibold whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Dib u Hubi
              </button>
            </div>
          </div>
        )}

        {/* 4 Clean KPI Metrics */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-3">
            <div className="text-xs text-[var(--tsp-text-muted)]">Users-ka Active</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums">{activePanelUsers.length}</div>
          </div>
          <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-3">
            <div className="text-xs text-[var(--tsp-text-muted)]">Online Hadda</div>
            <div className="mt-1 flex items-center gap-1.5 text-2xl font-extrabold text-[#12A150] tabular-nums">
              <Wifi className="h-4 w-4 shrink-0" />
              <span>{onlineUsersCount}</span>
            </div>
          </div>
          <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-3">
            <div className="text-xs text-[var(--tsp-text-muted)]">Sugaya Baadhis</div>
            <div className="mt-1 text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
              {unreviewedUsers.length}
            </div>
          </div>
          <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-3">
            <div className="text-xs text-[var(--tsp-text-muted)]">Wadarta Dakhliga</div>
            <div className="mt-1 text-xl font-extrabold text-[#063CA4] dark:text-[#12C9F3] tabular-nums">
              {formatPlainNumber(totalRevenueSlsh)} SLSH
            </div>
          </div>
        </div>
      </section>

      {/* 9 Clear Admin Sub-Tabs so every feature is immediately visible */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-card)] p-1.5 sm:grid-cols-5 lg:grid-cols-9">
        <button
          type="button"
          onClick={() => setSubTab('users')}
          className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[11px] font-bold whitespace-nowrap transition ${
            subTab === 'users'
              ? 'tsp-tab-active'
              : 'text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)]'
          }`}
        >
          <Users className="h-4 w-4 shrink-0" />
          <span>Users &amp; Xidhid</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('review')}
          className={`relative flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[11px] font-bold whitespace-nowrap transition ${
            subTab === 'review'
              ? 'tsp-tab-active'
              : 'text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)]'
          }`}
        >
          <span className="relative inline-flex">
            <ScanLine className="h-4 w-4 shrink-0" />
            {(unreviewedUsers.length > 0 || paymentFailures.length > 0) && (
              <span
                className={`absolute -top-1.5 -right-2.5 inline-flex min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-extrabold text-white tabular-nums ${
                  unreviewedUsers.length > 0 ? 'bg-amber-500' : 'bg-[#E53935]'
                }`}
              >
                {unreviewedUsers.length + paymentFailures.length}
              </span>
            )}
          </span>
          <span>Baadhista</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('catalog')}
          className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[11px] font-bold whitespace-nowrap transition ${
            subTab === 'catalog'
              ? 'tsp-tab-active'
              : 'text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)]'
          }`}
        >
          <Coins className="h-4 w-4 shrink-0" />
          <span>Sarifle &amp; Beddel</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('excel')}
          className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[11px] font-bold whitespace-nowrap transition ${
            subTab === 'excel'
              ? 'tsp-tab-active'
              : 'text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)]'
          }`}
        >
          <FileSpreadsheet className="h-4 w-4 shrink-0" />
          <span>Excel Soo Dejin</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('revenue')}
          className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[11px] font-bold whitespace-nowrap transition ${
            subTab === 'revenue'
              ? 'tsp-tab-active'
              : 'text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)]'
          }`}
        >
          <ReceiptText className="h-4 w-4 shrink-0" />
          <span>Dakhliga</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('broadcast')}
          className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[11px] font-bold whitespace-nowrap transition ${
            subTab === 'broadcast'
              ? 'tsp-tab-active'
              : 'text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)]'
          }`}
        >
          <Bell className="h-4 w-4 shrink-0" />
          <span>Fariin Guud/Gaar</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('help')}
          className={`relative flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[11px] font-bold whitespace-nowrap transition ${
            subTab === 'help'
              ? 'tsp-tab-active'
              : 'text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)]'
          }`}
        >
          <span className="relative inline-flex">
            <Headphones className="h-4 w-4 shrink-0" />
            {unreadSupportCount > 0 && (
              <span className="absolute -top-1.5 -right-2 inline-flex min-w-[16px] items-center justify-center rounded-full bg-[#E53935] px-1 text-[9px] font-extrabold text-white tabular-nums">
                {unreadSupportCount}
              </span>
            )}
          </span>
          <span>Cabasho &amp; Chat</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('updates')}
          className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[11px] font-bold whitespace-nowrap transition ${
            subTab === 'updates'
              ? 'tsp-tab-active'
              : 'text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)]'
          }`}
        >
          <ArrowUpCircle className="h-4 w-4 shrink-0" />
          <span>Updates</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('system')}
          className={`flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[11px] font-bold whitespace-nowrap transition ${
            subTab === 'system'
              ? 'tsp-tab-active'
              : 'text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)]'
          }`}
        >
          <Wrench className="h-4 w-4 shrink-0" />
          <span>Dayactirka</span>
        </button>
      </div>

      {/* SUB-TAB 1: ACTIVE USERS & DEVICES (Strictly excludes rejected / no-screenshot users) */}
      {subTab === 'users' && (
        <section className="tsp-card p-5 space-y-4">
          <div className="space-y-3">
            <div>
              <h2 className="text-lg font-bold">Users-ka Active &amp; Qalabkooda</h2>
              <p className="text-xs text-[var(--tsp-text-muted)]">
                Halkan waxaa ka muuqda keliya users-ka sawirkooda la baadhay ama app-ka isticmaalaya. Users-ka la diiday ama aan sawir soo gelin waxay si gooni ah ugu jiraan qaybta <strong>Baadhista → La Diiday</strong>.
              </p>
            </div>

            {unreviewedUsers.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-amber-800 dark:text-amber-300">
                  {unreviewedUsers.length} user oo cusub ayaa sugaya in sawirka lacagtooda la baadho.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setReviewBucket('unreviewed');
                    setSubTab('review');
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-bold text-white hover:opacity-95 whitespace-nowrap"
                >
                  <ScanLine className="h-3.5 w-3.5" />
                  <span>Fur Baadhista</span>
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-1">
              {(
                [
                  { id: 'all', label: `Active (${activePanelUsers.length})` },
                  { id: 'online', label: `Online (${activeOnlineCount})` },
                  { id: 'unreviewed', label: `Aan La Baadhin (${unreviewedUsers.length})` },
                  { id: 'verified', label: `La Saxay (${verifiedUsers.length})` },
                  { id: 'multidevice', label: `Laba Qalab (${multiDeviceUsersCount})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setUserFilter(f.id)}
                  className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap transition ${
                    userFilter === f.id
                      ? 'bg-[var(--tsp-card)] text-[var(--tsp-text)] shadow-xs'
                      : 'text-[var(--tsp-text-muted)] hover:text-[var(--tsp-text)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--tsp-text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Raadi magac, email, nooca mobilka, ama tixraac..."
              className="tsp-input pl-10"
            />
          </div>

          {(usersError || userActionError) && (
            <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
              {usersError || userActionError}
            </div>
          )}

          {usersLoading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-[var(--tsp-text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Waa la soo akhrinayaa users-ka...</span>
            </div>
          ) : filteredUsers.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--tsp-text-muted)]">
              Ma jiro user ku habboon raadintan.
            </p>
          ) : (
            <div className="divide-y divide-[var(--tsp-border)]">
              {filteredUsers.map((row) => {
                const online = isUserCurrentlyOnline(row, nowMs);
                const isRegularUser = row.role !== 'admin' && row.uid !== user.uid;
                const isBlockingThisRow = blockingTargetUid === row.uid;
                return (
                  <div key={row.uid} className="py-4 space-y-2.5">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm truncate">{row.name}</span>
                          {row.role === 'admin' && (
                            <span className="text-xs font-bold text-[#063CA4] dark:text-[#12C9F3]">
                              · Admin
                            </span>
                          )}
                          {row.role !== 'admin' && row.payment_review_status === 'verified' && (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#12A150]">
                              · La Baadhay &amp; Sax
                            </span>
                          )}
                          {row.role !== 'admin' &&
                            row.registration_paid &&
                            row.payment_review_status !== 'verified' &&
                            row.payment_review_status !== 'rejected' && (
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400">
                                · Sugaya Baadhista
                              </span>
                            )}
                          {row.is_blocked && (
                            <span className="text-xs font-bold text-[#E53935]">
                              · Waa La Xidhay
                            </span>
                          )}
                          {row.role !== 'admin' && (row.known_device_ids?.length ?? 0) >= 2 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              <span>{row.known_device_ids?.length} Qalab</span>
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[var(--tsp-text-muted)] truncate">
                          {row.email}
                          {row.registration_payer_phone ? ` · ${row.registration_payer_phone}` : ''}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--tsp-text)]">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Smartphone className="h-3.5 w-3.5 text-[#063CA4] dark:text-[#12C9F3]" />
                            <span>{row.device_model || 'Qalab aan la aqoonsan'}</span>
                          </span>
                          {row.device_os && (
                            <span className="text-[var(--tsp-text-muted)]">· {row.device_os}</span>
                          )}
                          <span className="text-[var(--tsp-text-muted)]">
                            · {formatPlatformLabel(row.device_platform)}
                          </span>
                          <span className="font-mono font-semibold text-[#063CA4] dark:text-[#12C9F3] tabular-nums">
                            · {formatVersionBadge(row.app_version)}
                          </span>
                        </div>
                        {row.is_blocked && row.blocked_reason && (
                          <div className="text-xs text-[#E53935]">
                            Sababta xidhitaanka: {row.blocked_reason}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col items-start gap-1 text-xs sm:items-end shrink-0">
                        <div
                          className={`inline-flex items-center gap-1.5 font-bold ${
                            online ? 'text-[#12A150]' : 'text-[var(--tsp-text-muted)]'
                          }`}
                        >
                          {online ? (
                            <Wifi className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <WifiOff className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>{online ? 'Online hadda' : 'Offline'}</span>
                        </div>
                        <div className="text-[var(--tsp-text-muted)] tabular-nums">
                          Ugu dambeysay: {formatShortDateTime(row.last_seen_at || row.created_at)}
                        </div>
                        <div className="inline-flex items-center gap-1.5 text-[var(--tsp-text-muted)] tabular-nums">
                          <CheckCircle2
                            className={`h-3.5 w-3.5 shrink-0 ${
                              row.registration_paid ? 'text-[#12A150]' : 'text-amber-500'
                            }`}
                          />
                          <span>
                            {row.registration_paid
                              ? formatVerificationLabel(row.registration_verification_method)
                              : 'Sugaya Lacagta'}
                            {row.registration_payment_tx_ref
                              ? ` · Tixraac: ${row.registration_payment_tx_ref}`
                              : ''}
                          </span>
                        </div>
                      </div>
                    </div>

                    {isRegularUser && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {row.registration_payment_screenshot && (
                          <button
                            type="button"
                            onClick={() => setProofPreviewUser(row)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#063CA4]/35 bg-[#063CA4]/10 px-3 text-xs font-bold text-[#063CA4] dark:border-[#12C9F3]/35 dark:bg-[#12C9F3]/15 dark:text-[#12C9F3] hover:opacity-90 whitespace-nowrap"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Eeg Sawirka Lacagta</span>
                          </button>
                        )}

                        {!row.registration_paid && (
                          <button
                            type="button"
                            disabled={userActionBusy !== null}
                            onClick={() => void handleApproveUserPayment(row)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#12A150] px-3 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>
                              {userActionBusy === `pay_${row.uid}`
                                ? 'Waa la fasaxayaa...'
                                : 'Fasaxi Lacagta'}
                            </span>
                          </button>
                        )}

                        {!row.is_blocked ? (
                          <button
                            type="button"
                            disabled={userActionBusy !== null}
                            onClick={() => {
                              setBlockingTargetUid(isBlockingThisRow ? null : row.uid);
                              setBlockReasonInput('');
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E53935]/40 bg-[#E53935]/10 px-3 text-xs font-bold text-[#E53935] hover:bg-[#E53935]/15 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>Xidh Akoonka</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={userActionBusy !== null}
                            onClick={() => void handleUnblockUser(row.uid)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#12A150]/40 bg-[#12A150]/10 px-3 text-xs font-bold text-[#12A150] hover:bg-[#12A150]/15 disabled:opacity-50 whitespace-nowrap"
                          >
                            <LockOpen className="h-3.5 w-3.5" />
                            <span>
                              {userActionBusy === `unblock_${row.uid}`
                                ? 'Waa la furayaa...'
                                : 'Fur Akoonka'}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setMsgMode('direct');
                            setTargetUserUid(row.uid);
                            setSubTab('broadcast');
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3 text-xs font-semibold hover:bg-[var(--tsp-surface-subtle)] whitespace-nowrap"
                        >
                          <Bell className="h-3.5 w-3.5" />
                          <span>U Dir Fariin</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSupportUid(row.uid);
                            setSubTab('help');
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3 text-xs font-semibold hover:bg-[var(--tsp-surface-subtle)] whitespace-nowrap"
                        >
                          <Headphones className="h-3.5 w-3.5" />
                          <span>Chat / Cod</span>
                        </button>

                        {(row.known_device_ids?.length ?? 0) >= 2 && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleToggleInspectDevices(row.uid)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-500/15 whitespace-nowrap"
                            >
                              <Smartphone className="h-3.5 w-3.5" />
                              <span>
                                {expandedDevicesUid === row.uid ? 'Qari Qalabka' : 'Eeg Qalabka'}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={userActionBusy !== null}
                              onClick={() => void handleSendMultiDeviceWarning(row)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                            >
                              <AlertTriangle className="h-3.5 w-3.5" />
                              <span>
                                {userActionBusy === `warn_dev_${row.uid}`
                                  ? 'Waa la dirayaa...'
                                  : 'Dir Digniin'}
                              </span>
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    {expandedDevicesUid === row.uid && (
                      <div className="rounded-xl border border-amber-500/35 bg-amber-500/5 p-3 space-y-2 text-xs">
                        <div className="font-bold text-amber-800 dark:text-amber-300">
                          Qalabka Lagu Arkay Akoonkan ({row.known_device_ids?.length ?? 0}):
                        </div>
                        {loadingDevicesUid === row.uid ? (
                          <div className="flex items-center gap-2 text-[var(--tsp-text-muted)]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Waa la akhrinayaa qalabka...</span>
                          </div>
                        ) : (devicesByUid[row.uid]?.length ?? 0) === 0 ? (
                          <p className="text-[var(--tsp-text-muted)]">
                            Faahfaahin qalab oo dheeraad ah weli lama helin.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {devicesByUid[row.uid].map((dev) => (
                              <div
                                key={dev.device_id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-2.5 py-2"
                              >
                                <span className="font-semibold text-[var(--tsp-text)]">
                                  {dev.device_model} · {formatPlatformLabel(dev.device_platform)} ({dev.device_os || '—'})
                                </span>
                                <span className="text-[11px] text-[var(--tsp-text-muted)] tabular-nums">
                                  {formatVersionBadge(dev.app_version)} · {formatShortDateTime(dev.last_seen_at)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {isBlockingThisRow && (
                      <div className="rounded-xl border border-[#E53935]/30 bg-[#E53935]/5 p-3 space-y-2.5">
                        <input
                          type="text"
                          maxLength={240}
                          value={blockReasonInput}
                          onChange={(e) => setBlockReasonInput(e.target.value)}
                          placeholder="Sababta loo xidhayo akoonkan (ikhtiyaari)..."
                          className="tsp-input text-xs"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={userActionBusy !== null}
                            onClick={() => void handleConfirmBlockUser(row.uid)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E53935] px-3 text-xs font-bold text-white whitespace-nowrap"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>
                              {userActionBusy === `block_${row.uid}`
                                ? 'Waa la xidhayaa...'
                                : 'Xaqiiji Xidhitaanka'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setBlockingTargetUid(null);
                              setBlockReasonInput('');
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 text-xs font-semibold whitespace-nowrap"
                          >
                            Ka Noqo
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* SUB-TAB 2: DEDICATED PAYMENT SCREENSHOT REVIEW (3 STRICTLY SEPARATED LISTS) */}
      {subTab === 'review' && (
        <section className="tsp-card p-5 space-y-4">
          <div className="space-y-3">
            <div>
              <h2 className="text-lg font-bold">Baadhista Sawirada Lacag-Bixinta</h2>
              <p className="text-xs text-[var(--tsp-text-muted)]">
                Users-ku waxay u kala saaran yihiin 3 qaybood oo aan isku dhex jirin: kuwa cusub ee sugaya baadhista sawirkooda, kuwa la baadhay ee la saxay, iyo kuwa la diiday ama aan sawir sax ah soo gelin.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => setReviewBucket('unreviewed')}
                className={`flex min-h-[48px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                  reviewBucket === 'unreviewed'
                    ? 'border-amber-500 bg-amber-500/12 text-amber-800 dark:text-amber-300'
                    : 'border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] text-[var(--tsp-text-muted)] hover:text-[var(--tsp-text)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 shrink-0" />
                  <span>Aan La Baadhin</span>
                </span>
                <span className="rounded-md bg-amber-500 px-2 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                  {unreviewedUsers.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setReviewBucket('verified')}
                className={`flex min-h-[48px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                  reviewBucket === 'verified'
                    ? 'border-[#12A150] bg-[#12A150]/12 text-[#12A150]'
                    : 'border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] text-[var(--tsp-text-muted)] hover:text-[var(--tsp-text)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>La Baadhay &amp; Sax</span>
                </span>
                <span className="rounded-md bg-[#12A150] px-2 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                  {verifiedUsers.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setReviewBucket('rejected')}
                className={`flex min-h-[48px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                  reviewBucket === 'rejected'
                    ? 'border-[#E53935] bg-[#E53935]/12 text-[#E53935]'
                    : 'border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] text-[var(--tsp-text-muted)] hover:text-[var(--tsp-text)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <XCircle className="h-4 w-4 shrink-0" />
                  <span>La Diiday</span>
                </span>
                <span className="rounded-md bg-[#E53935] px-2 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                  {rejectedUsers.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setReviewBucket('failures')}
                className={`flex min-h-[48px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                  reviewBucket === 'failures'
                    ? 'border-[#E53935] bg-[#E53935]/15 text-[#E53935]'
                    : 'border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] text-[var(--tsp-text-muted)] hover:text-[var(--tsp-text)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Isku-dayadii Fashilmay</span>
                </span>
                <span className="rounded-md bg-[#E53935] px-2 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
                  {paymentFailures.length}
                </span>
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--tsp-text-muted)]" />
            <input
              type="text"
              value={reviewSearch}
              onChange={(e) => setReviewSearch(e.target.value)}
              placeholder="Raadi magac, email, lambar, tixraac, ama sabab..."
              className="tsp-input pl-10"
            />
          </div>

          {(usersError || userActionError) && (
            <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
              {usersError || userActionError}
            </div>
          )}

          {reviewBucket === 'failures' ? (
            failuresLoading ? (
              <div className="flex items-center gap-2 py-8 text-sm text-[var(--tsp-text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Waa la soo akhrinayaa isku-dayadii fashilmay...</span>
              </div>
            ) : filteredPaymentFailures.length === 0 ? (
              <p className="py-8 text-center text-sm text-[var(--tsp-text-muted)]">
                Ma jiro isku-day fashilmay ama sawir been-abuur ah hadda.
              </p>
            ) : (
              <div className="space-y-3">
                {filteredPaymentFailures.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-[#E53935]/35 bg-[#E53935]/5 p-4 space-y-3"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                      {item.screenshot_data_url ? (
                        <button
                          type="button"
                          onClick={() => setFailurePreview(item)}
                          className="group relative h-28 w-full shrink-0 overflow-hidden rounded-xl border border-[var(--tsp-border)] bg-black/10 sm:w-28"
                        >
                          <img
                            src={item.screenshot_data_url}
                            alt={`Sawirka fashilmay ee ${item.user_name}`}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-black/65 py-1 text-[10px] font-bold text-white">
                            <Eye className="h-3 w-3" />
                            <span>Balladhi</span>
                          </span>
                        </button>
                      ) : (
                        <div className="flex h-20 w-full shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-[#E53935]/40 bg-[var(--tsp-card)] px-2 text-center text-[11px] font-semibold text-[var(--tsp-text-muted)] sm:h-28 sm:w-28">
                          <AlertTriangle className="mb-1 h-5 w-5 text-[#E53935] opacity-80" />
                          <span>Sawir ma jiro</span>
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold truncate">{item.user_name}</span>
                          <span className="text-xs font-bold text-[#E53935]">
                            · Isku-day Fashilmay
                          </span>
                        </div>
                        <div className="text-xs text-[var(--tsp-text-muted)] truncate">
                          {item.user_email}
                          {item.sender_phone ? ` · Tel: ${item.sender_phone}` : ''}
                        </div>
                        <div className="text-xs font-semibold text-[#E53935]">
                          Sababta: {item.failure_reason}
                        </div>
                        <div className="text-[11px] text-[var(--tsp-text-muted)] tabular-nums">
                          Lacagtii la sugayey: {formatPlainNumber(item.expected_amount)} SLSH ·{' '}
                          {formatShortDateTime(item.created_at)}
                        </div>
                        {item.extracted_text && (
                          <div className="rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-2.5 py-2 text-[11px] text-[var(--tsp-text)] break-words">
                            {item.extracted_text}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {item.screenshot_data_url && (
                        <button
                          type="button"
                          onClick={() => setFailurePreview(item)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#063CA4]/35 bg-[#063CA4]/10 px-3 text-xs font-bold text-[#063CA4] dark:border-[#12C9F3]/35 dark:bg-[#12C9F3]/15 dark:text-[#12C9F3] hover:opacity-90 whitespace-nowrap"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Eeg Sawirka</span>
                        </button>
                      )}
                      {item.uid && (
                        <button
                          type="button"
                          disabled={userActionBusy !== null}
                          onClick={() => void handleBlockFromFailure(item)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E53935] px-3 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>
                            {userActionBusy === `block_pf_${item.id}`
                              ? 'Waa la xidhayaa...'
                              : 'Xidh Akoonka'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={userActionBusy !== null}
                        onClick={() => void handleDeletePaymentFailure(item.id)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 text-xs font-bold text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>
                          {userActionBusy === `del_pf_${item.id}` ? 'Waa la tirtirayaa...' : 'Tirtir'}
                        </span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : usersLoading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-[var(--tsp-text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Waa la soo akhrinayaa diiwaanka baadhista...</span>
            </div>
          ) : filteredReviewUsers.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--tsp-text-muted)]">
              {reviewBucket === 'unreviewed'
                ? 'Ma jiro user cusub oo sugaya baadhista sawirka hadda.'
                : reviewBucket === 'verified'
                  ? 'Weli ma jiro user ku jira qaybta La Baadhay & Sax.'
                  : 'Ma jiro user la diiday ama aan sawir soo gelin.'}
            </p>
          ) : (
            <div className="space-y-3">
              {filteredReviewUsers.map((row) => {
                const isRejectingThisRow = rejectingReviewUid === row.uid;
                const noScreenshotSubmitted = !row.registration_paid;
                return (
                  <div
                    key={row.uid}
                    className={`rounded-2xl border p-4 space-y-3 ${
                      reviewBucket === 'verified'
                        ? 'border-[#12A150]/35 bg-[#12A150]/4'
                        : reviewBucket === 'rejected'
                          ? 'border-[#E53935]/35 bg-[#E53935]/4'
                          : 'border-amber-500/40 bg-amber-500/5'
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                      {row.registration_payment_screenshot ? (
                        <button
                          type="button"
                          onClick={() => setProofPreviewUser(row)}
                          className="group relative h-28 w-full shrink-0 overflow-hidden rounded-xl border border-[var(--tsp-border)] bg-black/10 sm:w-28"
                        >
                          <img
                            src={row.registration_payment_screenshot}
                            alt={`Sawirka lacag-bixinta ee ${row.name}`}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-black/65 py-1 text-[10px] font-bold text-white">
                            <Eye className="h-3 w-3" />
                            <span>Balladhi</span>
                          </span>
                        </button>
                      ) : (
                        <div className="flex h-20 w-full shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--tsp-border)] bg-[var(--tsp-card)] px-2 text-center text-[11px] font-semibold text-[var(--tsp-text-muted)] sm:h-28 sm:w-28">
                          <ScanLine className="mb-1 h-5 w-5 opacity-60" />
                          <span>Sawir lama hayo</span>
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold truncate">{row.name}</span>
                          {reviewBucket === 'unreviewed' && (
                            <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
                              · Sugaya Baadhista
                            </span>
                          )}
                          {reviewBucket === 'verified' && (
                            <span className="text-xs font-bold text-[#12A150]">
                              · La Baadhay &amp; Sax
                            </span>
                          )}
                          {reviewBucket === 'rejected' && (
                            <span className="text-xs font-bold text-[#E53935]">
                              · {noScreenshotSubmitted ? 'Sawir Ma Soo Gelin (Lama Soo Dayn)' : 'Maamulka Diiday / Xidhay'}
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-[var(--tsp-text-muted)] truncate">
                          {row.email}
                          {row.registration_payer_phone ? ` · Tel: ${row.registration_payer_phone}` : ''}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--tsp-text)]">
                          <span className="font-semibold tabular-nums">
                            {row.registration_paid
                              ? `${formatPlainNumber(row.registration_payment_amount || REGISTRATION_PAYMENT_AMOUNT)} SLSH`
                              : 'Ma bixin / Ma xaqiijin'}
                          </span>
                          {row.registration_paid && (
                            <span className="text-[var(--tsp-text-muted)]">
                              · {formatVerificationLabel(row.registration_verification_method)}
                            </span>
                          )}
                          {row.registration_payment_tx_ref && (
                            <span className="font-mono text-[var(--tsp-text-muted)]">
                              · Tixraac: {row.registration_payment_tx_ref}
                            </span>
                          )}
                          <span className="text-[var(--tsp-text-muted)] tabular-nums">
                            · {row.registration_payment_date || formatShortDateTime(row.registration_paid_at || row.created_at)}
                          </span>
                        </div>

                        {row.payment_reviewed_at && reviewBucket === 'verified' && (
                          <div className="text-[11px] font-semibold text-[#12A150] tabular-nums">
                            La xaqiijiyey: {formatShortDateTime(row.payment_reviewed_at)}
                          </div>
                        )}

                        {row.blocked_reason && reviewBucket === 'rejected' && (
                          <div className="text-xs font-medium text-[#E53935]">
                            Sababta: {row.blocked_reason}
                          </div>
                        )}

                        {row.registration_payment_sms && (
                          <div className="rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-2.5 py-2 text-[11px] leading-relaxed text-[var(--tsp-text)] break-words">
                            {row.registration_payment_sms}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {row.registration_payment_screenshot && (
                        <button
                          type="button"
                          onClick={() => setProofPreviewUser(row)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#063CA4]/35 bg-[#063CA4]/10 px-3 text-xs font-bold text-[#063CA4] dark:border-[#12C9F3]/35 dark:bg-[#12C9F3]/15 dark:text-[#12C9F3] hover:opacity-90 whitespace-nowrap"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Eeg Sawirka</span>
                        </button>
                      )}

                      {reviewBucket === 'unreviewed' && (
                        <>
                          <button
                            type="button"
                            disabled={userActionBusy !== null}
                            onClick={() => void handleVerifyUserPayment(row)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#12A150] px-3 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>
                              {userActionBusy === `verify_${row.uid}`
                                ? 'Waa la xaqiijinayaa...'
                                : 'Sax & Xaqiiji'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={userActionBusy !== null}
                            onClick={() => {
                              setRejectingReviewUid(isRejectingThisRow ? null : row.uid);
                              setRejectReviewReason('');
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E53935]/40 bg-[#E53935]/10 px-3 text-xs font-bold text-[#E53935] hover:bg-[#E53935]/15 disabled:opacity-50 whitespace-nowrap"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Diid &amp; Xidh</span>
                          </button>
                        </>
                      )}

                      {reviewBucket === 'verified' && (
                        <>
                          <button
                            type="button"
                            disabled={userActionBusy !== null}
                            onClick={() => void handleReturnToUnreviewed(row)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 text-xs font-semibold hover:bg-[var(--tsp-surface-subtle)] disabled:opacity-50 whitespace-nowrap"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>Dib u Baadh</span>
                          </button>
                          <button
                            type="button"
                            disabled={userActionBusy !== null}
                            onClick={() => {
                              setRejectingReviewUid(isRejectingThisRow ? null : row.uid);
                              setRejectReviewReason('');
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E53935]/40 bg-[#E53935]/10 px-3 text-xs font-bold text-[#E53935] hover:bg-[#E53935]/15 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            <span>Diid &amp; Xidh</span>
                          </button>
                        </>
                      )}

                      {reviewBucket === 'rejected' && (
                        <button
                          type="button"
                          disabled={userActionBusy !== null}
                          onClick={() => void handleApproveUserPayment(row)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#12A150] px-3 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>
                            {userActionBusy === `pay_${row.uid}`
                              ? 'Waa la fasaxayaa...'
                              : 'Fasaxi & U Guuri La Saxay'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSupportUid(row.uid);
                          setSubTab('help');
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 text-xs font-semibold hover:bg-[var(--tsp-surface-subtle)] whitespace-nowrap"
                      >
                        <Headphones className="h-3.5 w-3.5" />
                        <span>Chat / Cod</span>
                      </button>
                    </div>

                    {isRejectingThisRow && (
                      <div className="rounded-xl border border-[#E53935]/30 bg-[#E53935]/5 p-3 space-y-2.5">
                        <input
                          type="text"
                          maxLength={240}
                          value={rejectReviewReason}
                          onChange={(e) => setRejectReviewReason(e.target.value)}
                          placeholder="Sababta loo diiday sawirka ama loo xidhayo akoonkan..."
                          className="tsp-input text-xs"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={userActionBusy !== null}
                            onClick={() => void handleRejectUserPayment(row.uid, row.name)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E53935] px-3 text-xs font-bold text-white whitespace-nowrap"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>
                              {userActionBusy === `reject_${row.uid}`
                                ? 'Waa la diidayaa...'
                                : 'Xaqiiji Diidmada & Xidh'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingReviewUid(null);
                              setRejectReviewReason('');
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 text-xs font-semibold whitespace-nowrap"
                          >
                            Ka Noqo
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* SUB-TAB 2: GLOBAL CATALOG MANAGEMENT WITH EXPLICIT EDIT BUTTONS */}
      {subTab === 'catalog' && (
        <section className="space-y-5">
          {catalogError && (
            <div className="rounded-2xl border border-[#E53935]/40 bg-[#E53935]/10 px-4 py-3 text-sm text-[#E53935]">
              {catalogError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-4 py-3 text-xs">
            <div className="flex items-center gap-2 text-[var(--tsp-text-muted)]">
              <Globe className="h-4 w-4 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
              <span>
                Wax kasta oo aad halkan ku darto ama ka beddesho isla markiiba waxay u muuqanayaan dhammaan users-ka.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSubTab('excel')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#12A150] px-3 text-xs font-bold text-white whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Soo Geli Excel</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Global Money Changers */}
            <div className="tsp-card p-5 space-y-4">
              <h2 className="text-lg font-bold">Sariflaysha Guud (All Users)</h2>
              <form onSubmit={(e) => void handleAddGlobalChanger(e)} className="space-y-3">
                <input
                  type="text"
                  inputMode="numeric"
                  value={changerIdInput}
                  onChange={(e) => setChangerIdInput(stripToDigits(e.target.value))}
                  placeholder="Money Changer ID (tusaale: 123456)"
                  className="tsp-input tabular-nums"
                />
                <input
                  type="text"
                  value={changerNameInput}
                  onChange={(e) => setChangerNameInput(e.target.value)}
                  placeholder="Magaca sarriflaha"
                  className="tsp-input"
                />
                <button
                  type="submit"
                  disabled={catalogBusy !== null}
                  className="tsp-btn-primary w-full px-4 text-sm whitespace-nowrap"
                >
                  {catalogBusy === 'add_changer'
                    ? 'Waa la kaydinayaa...'
                    : 'KU DAR SARRIFLE GUUD'}
                </button>
              </form>

              <div className="max-h-72 space-y-2 overflow-y-auto pt-1">
                {globalChangers.length === 0 ? (
                  <p className="text-xs text-[var(--tsp-text-muted)]">
                    Weli sarrifle guud laguma darin.
                  </p>
                ) : (
                  globalChangers.map((mc) => (
                    <div
                      key={mc.id}
                      className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3 py-2"
                    >
                      {editChangerId === mc.id ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={editChangerNum}
                            onChange={(e) => setEditChangerNum(stripToDigits(e.target.value))}
                            placeholder="ID"
                            className="tsp-input py-1.5 text-xs tabular-nums"
                          />
                          <input
                            type="text"
                            value={editChangerName}
                            onChange={(e) => setEditChangerName(e.target.value)}
                            placeholder="Magaca"
                            className="tsp-input py-1.5 text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={catalogBusy !== null}
                              onClick={() => void handleSaveChangerEdit(mc.id)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#12A150] px-3 text-xs font-bold text-white"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Kaydi
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditChangerId(null)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 text-xs font-semibold"
                            >
                              <X className="h-3.5 w-3.5" />
                              Ka Noqo
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold">{mc.name}</div>
                            <div className="font-mono text-xs text-[var(--tsp-text-muted)] tabular-nums">
                              ID: {mc.changer_id}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={catalogBusy !== null}
                              onClick={() => {
                                setEditChangerId(mc.id);
                                setEditChangerNum(mc.changer_id);
                                setEditChangerName(mc.name);
                              }}
                              aria-label={`Beddel ${mc.name}`}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[#063CA4] hover:bg-[#063CA4]/10 dark:text-[#12C9F3]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Beddel</span>
                            </button>
                            <button
                              type="button"
                              disabled={catalogBusy !== null}
                              onClick={() => void handleDeleteGlobal('money_changers', mc.id)}
                              aria-label={`Tirtir ${mc.name}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Global Currencies */}
            <div className="tsp-card p-5 space-y-4">
              <h2 className="text-lg font-bold">Lacagaha Sarrifka (Currencies)</h2>
              <form onSubmit={(e) => void handleAddGlobalCurrency(e)} className="space-y-3">
                <input
                  type="text"
                  value={currencyCodeInput}
                  onChange={(e) =>
                    setCurrencyCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                  placeholder="Code (tusaale: USD ama SLSH)"
                  className="tsp-input font-mono uppercase"
                />
                <input
                  type="text"
                  value={currencyNameInput}
                  onChange={(e) => setCurrencyNameInput(e.target.value)}
                  placeholder="Magaca lacagta (tusaale: US Dollar)"
                  className="tsp-input"
                />
                <button
                  type="submit"
                  disabled={catalogBusy !== null}
                  className="tsp-btn-primary w-full px-4 text-sm whitespace-nowrap"
                >
                  {catalogBusy === 'add_currency' ? 'Waa la kaydinayaa...' : 'KU DAR LACAG GUUD'}
                </button>
              </form>

              <div className="max-h-72 space-y-2 overflow-y-auto pt-1">
                {globalCurrencies.length === 0 ? (
                  <p className="text-xs text-[var(--tsp-text-muted)]">
                    Weli lacag guud laguma darin.
                  </p>
                ) : (
                  globalCurrencies.map((cur) => (
                    <div
                      key={cur.id}
                      className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3 py-2"
                    >
                      {editCurrencyId === cur.id ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={editCurrencyCode}
                            onChange={(e) =>
                              setEditCurrencyCode(
                                e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                              )
                            }
                            placeholder="Code"
                            className="tsp-input py-1.5 font-mono text-xs uppercase"
                          />
                          <input
                            type="text"
                            value={editCurrencyName}
                            onChange={(e) => setEditCurrencyName(e.target.value)}
                            placeholder="Magaca lacagta"
                            className="tsp-input py-1.5 text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={catalogBusy !== null}
                              onClick={() => void handleSaveCurrencyEdit(cur.id)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#12A150] px-3 text-xs font-bold text-white"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Kaydi
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditCurrencyId(null)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 text-xs font-semibold"
                            >
                              <X className="h-3.5 w-3.5" />
                              Ka Noqo
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono text-sm font-bold">{cur.code}</div>
                            <div className="truncate text-xs text-[var(--tsp-text-muted)]">
                              {cur.name}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={catalogBusy !== null}
                              onClick={() => {
                                setEditCurrencyId(cur.id);
                                setEditCurrencyCode(cur.code);
                                setEditCurrencyName(cur.name);
                              }}
                              aria-label={`Beddel ${cur.code}`}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[#063CA4] hover:bg-[#063CA4]/10 dark:text-[#12C9F3]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Beddel</span>
                            </button>
                            <button
                              type="button"
                              disabled={catalogBusy !== null}
                              onClick={() => void handleDeleteGlobal('currencies', cur.id)}
                              aria-label={`Tirtir ${cur.code}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Global Exchange Amounts */}
            <div className="tsp-card p-5 space-y-4">
              <h2 className="text-lg font-bold">Qaddarrada Sarrifka (Exchange)</h2>
              <form onSubmit={(e) => void handleAddGlobalExchangeAmount(e)} className="space-y-3">
                <input
                  type="text"
                  inputMode="numeric"
                  value={exchangeAmountInput}
                  onChange={(e) => setExchangeAmountInput(stripToDigits(e.target.value))}
                  placeholder="Qaddarka (tusaale: 100)"
                  className="tsp-input tabular-nums"
                />
                <button
                  type="submit"
                  disabled={catalogBusy !== null}
                  className="tsp-btn-primary w-full px-4 text-sm whitespace-nowrap"
                >
                  {catalogBusy === 'add_ex_amount'
                    ? 'Waa la kaydinayaa...'
                    : 'KU DAR QADDAR EXCHANGE'}
                </button>
              </form>

              <div className="max-h-56 space-y-2 overflow-y-auto pt-1">
                {globalExchangeAmounts.length === 0 ? (
                  <p className="text-xs text-[var(--tsp-text-muted)]">
                    Weli qaddar Exchange laguma darin.
                  </p>
                ) : (
                  globalExchangeAmounts.map((amt) => (
                    <div
                      key={amt.id}
                      className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3 py-2"
                    >
                      {editExAmtId === amt.id ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={editExAmtVal}
                            onChange={(e) => setEditExAmtVal(stripToDigits(e.target.value))}
                            className="tsp-input flex-1 min-w-[90px] py-1.5 text-xs tabular-nums"
                          />
                          <button
                            type="button"
                            disabled={catalogBusy !== null}
                            onClick={() => void handleSaveExAmtEdit(amt.id)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#12A150] px-2.5 text-xs font-bold text-white"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Kaydi
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditExAmtId(null)}
                            className="inline-flex min-h-[34px] items-center rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-2.5 text-xs font-semibold"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold tabular-nums">
                            {formatPlainNumber(amt.amount)}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={catalogBusy !== null}
                              onClick={() => {
                                setEditExAmtId(amt.id);
                                setEditExAmtVal(String(amt.amount));
                              }}
                              aria-label={`Beddel ${amt.amount}`}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[#063CA4] hover:bg-[#063CA4]/10 dark:text-[#12C9F3]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Beddel</span>
                            </button>
                            <button
                              type="button"
                              disabled={catalogBusy !== null}
                              onClick={() => void handleDeleteGlobal('exchange_amounts', amt.id)}
                              aria-label={`Tirtir ${amt.amount}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Global Send Money Amounts */}
            <div className="tsp-card p-5 space-y-4">
              <h2 className="text-lg font-bold">Qaddarrada Lacag-Dirista (Send Money)</h2>
              <form onSubmit={(e) => void handleAddGlobalSendAmount(e)} className="space-y-3">
                <select
                  value={sendCurrencyInput}
                  onChange={(e) =>
                    setSendCurrencyInput(e.target.value === 'SLSH' ? 'SLSH' : 'USD')
                  }
                  className="tsp-select"
                >
                  <option value="USD">USD</option>
                  <option value="SLSH">SLSH</option>
                </select>
                <input
                  type="text"
                  inputMode="numeric"
                  value={sendAmountInput}
                  onChange={(e) => setSendAmountInput(stripToDigits(e.target.value))}
                  placeholder="Qaddarka (tusaale: 10 ama 20000)"
                  className="tsp-input tabular-nums"
                />
                <button
                  type="submit"
                  disabled={catalogBusy !== null}
                  className="tsp-btn-primary w-full px-4 text-sm whitespace-nowrap"
                >
                  {catalogBusy === 'add_send_amount'
                    ? 'Waa la kaydinayaa...'
                    : 'KU DAR QADDAR SEND MONEY'}
                </button>
              </form>

              <div className="max-h-56 space-y-2 overflow-y-auto pt-1">
                {globalSendAmounts.length === 0 ? (
                  <p className="text-xs text-[var(--tsp-text-muted)]">
                    Weli qaddar Send Money laguma darin.
                  </p>
                ) : (
                  globalSendAmounts.map((amt) => (
                    <div
                      key={amt.id}
                      className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3 py-2"
                    >
                      {editSendAmtId === amt.id ? (
                        <div className="space-y-2">
                          <div className="flex gap-2">
                            <select
                              value={editSendAmtCur}
                              onChange={(e) =>
                                setEditSendAmtCur(e.target.value === 'SLSH' ? 'SLSH' : 'USD')
                              }
                              className="tsp-select w-28 py-1.5 text-xs"
                            >
                              <option value="USD">USD</option>
                              <option value="SLSH">SLSH</option>
                            </select>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={editSendAmtVal}
                              onChange={(e) => setEditSendAmtVal(stripToDigits(e.target.value))}
                              className="tsp-input flex-1 py-1.5 text-xs tabular-nums"
                            />
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={catalogBusy !== null}
                              onClick={() => void handleSaveSendAmtEdit(amt.id)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#12A150] px-2.5 text-xs font-bold text-white"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Kaydi
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditSendAmtId(null)}
                              className="inline-flex min-h-[34px] items-center rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-2.5 text-xs font-semibold"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold tabular-nums">
                            {formatCurrencyAmount(amt.currency, amt.amount)}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={catalogBusy !== null}
                              onClick={() => {
                                setEditSendAmtId(amt.id);
                                setEditSendAmtCur(amt.currency);
                                setEditSendAmtVal(String(amt.amount));
                              }}
                              aria-label={`Beddel ${amt.amount}`}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[#063CA4] hover:bg-[#063CA4]/10 dark:text-[#12C9F3]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Beddel</span>
                            </button>
                            <button
                              type="button"
                              disabled={catalogBusy !== null}
                              onClick={() => void handleDeleteGlobal('send_money_amounts', amt.id)}
                              aria-label={`Tirtir ${amt.amount}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SUB-TAB 3: EXCEL / CSV BULK IMPORT FOR MONEY CHANGERS */}
      {subTab === 'excel' && (
        <section className="tsp-card p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#12A150]/10 text-[#12A150]">
                <FileSpreadsheet className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold">Soo Geli Kayd Excel ah (Sariflaysha)</h2>
                <p className="text-xs text-[var(--tsp-text-muted)]">
                  Dooro fayl Excel ah (.xlsx, .xls, ama .csv) oo leh ID-ga iyo Magaca sarrifle kasta si dhammaan users-ka loogu kaydiyo hal mar.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-dashed border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-5 text-center space-y-3">
            <p className="text-xs text-[var(--tsp-text-muted)]">
              Faylkaagu ha lahaado laba tiir (column): <strong className="text-[var(--tsp-text)]">ID (Tiro)</strong> iyo <strong className="text-[var(--tsp-text)]">Magaca Sarriflaha</strong>.
            </p>
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
              onChange={(e) => void handleExcelFileSelected(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={excelBusy}
              onClick={() => excelInputRef.current?.click()}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#12A150] px-5 text-sm font-bold text-white hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
            >
              {excelBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              <span>Dooro Fayl Excel / CSV</span>
            </button>
          </div>

          {excelError && (
            <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
              {excelError}
            </div>
          )}

          {excelPreview && (
            <div className="rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold">
                  Bogga "{excelPreview.sheetName}" · {excelPreview.items.length} Sarrifle
                </div>
                <div className="text-xs text-[var(--tsp-text-muted)] tabular-nums">
                  {excelPreview.newItemsCount} cusub · {excelPreview.existingCount} hore u jiray
                  {excelPreview.skippedInvalid > 0
                    ? ` · ${excelPreview.skippedInvalid} aan dhammaystirnayn`
                    : ''}
                </div>
              </div>

              {excelPreview.existingCount > 0 && (
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={excelSkipExisting}
                    onChange={(e) => setExcelSkipExisting(e.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  <span>
                    Ka bood sariflaysha hore u diiwaangashan ({excelPreview.existingCount})
                  </span>
                </label>
              )}

              <div className="max-h-60 overflow-y-auto rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-card)] divide-y divide-[var(--tsp-border)]">
                {excelPreview.items.slice(0, 100).map((item) => (
                  <div
                    key={item.changer_id}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold truncate">{item.name}</span>
                      <span className="ml-2 font-mono text-[var(--tsp-text-muted)] tabular-nums">
                        ID: {item.changer_id}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 font-bold ${
                        item.alreadyExists ? 'text-amber-600 dark:text-amber-400' : 'text-[#12A150]'
                      }`}
                    >
                      {item.alreadyExists ? 'Hore u jiray' : 'Cusub'}
                    </span>
                  </div>
                ))}
                {excelPreview.items.length > 100 && (
                  <div className="px-3 py-2 text-center text-xs text-[var(--tsp-text-muted)]">
                    + {excelPreview.items.length - 100} kale oo faylka ku jira...
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={excelBusy || excelImportCount === 0}
                  onClick={() => void handleImportExcelChangers()}
                  className="tsp-btn-primary inline-flex flex-1 items-center justify-center gap-2 px-4 text-xs uppercase disabled:opacity-50 whitespace-nowrap"
                >
                  {excelBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  <span>
                    {excelBusy
                      ? 'Waa la kaydinayaa...'
                      : `Ku Kaydi Sariflaysha (${excelImportCount})`}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={excelBusy}
                  onClick={() => setExcelPreview(null)}
                  className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-4 text-xs font-bold whitespace-nowrap"
                >
                  Iska Dhaaf
                </button>
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-[var(--tsp-border)]">
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--tsp-text-muted)]">
              <span>Sariflaysha Guud ee hadda kaydsan: <strong className="text-[var(--tsp-text)] tabular-nums">{globalChangers.length}</strong></span>
              <button
                type="button"
                onClick={() => setSubTab('catalog')}
                className="font-bold text-[#063CA4] dark:text-[#12C9F3] hover:underline"
              >
                Eeg &amp; Beddel Liiska &rarr;
              </button>
            </div>
          </div>
        </section>
      )}

      {/* SUB-TAB 4: REVENUE & REGISTRATION PAYMENTS LEDGER */}
      {subTab === 'revenue' && (
        <section className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="tsp-card p-4">
              <div className="text-xs text-[var(--tsp-text-muted)]">Wadarta Dakhliga La Ururiyey</div>
              <div className="mt-1 text-2xl font-extrabold text-[#12A150] tabular-nums">
                {formatPlainNumber(totalRevenueSlsh)} SLSH
              </div>
            </div>
            <div className="tsp-card p-4">
              <div className="text-xs text-[var(--tsp-text-muted)]">Users-ka Bixiyey</div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums">{paidUsersCount}</div>
            </div>
            <div className="tsp-card p-4">
              <div className="text-xs text-[var(--tsp-text-muted)]">Users-ka Sugaya</div>
              <div className="mt-1 text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                {unpaidUsersCount}
              </div>
            </div>
          </div>

          {renderRegistrationFeeEditorCard()}

          <div className="tsp-card p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-bold">Liiska Lacag-Bixinta Diiwaangelinta</h2>
                <p className="text-xs text-[var(--tsp-text-muted)]">
                  Xisaabta lacagta diiwaangelinta qof kasta (hadda{' '}
                  {formatPlainNumber(currentRegistrationFee)} SLSH), tixraaca, iyo taariikhda.
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-1">
                {(
                  [
                    { id: 'all', label: `Dhammaan (${regularUsers.length})` },
                    { id: 'paid', label: `Bixiyey (${paidUsersCount})` },
                    { id: 'unpaid', label: `Sugaya (${unpaidUsersCount})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setRevenueFilter(f.id)}
                    className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap transition ${
                      revenueFilter === f.id
                        ? 'bg-[var(--tsp-card)] text-[var(--tsp-text)] shadow-xs'
                        : 'text-[var(--tsp-text-muted)] hover:text-[var(--tsp-text)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--tsp-text-muted)]" />
              <input
                type="text"
                value={revenueSearch}
                onChange={(e) => setRevenueSearch(e.target.value)}
                placeholder="Raadi magaca bixiyaha, email, ama tixraaca (Tixraac)..."
                className="tsp-input pl-10"
              />
            </div>

            {filteredRevenueUsers.length === 0 ? (
              <p className="py-6 text-center text-sm text-[var(--tsp-text-muted)]">
                Ma jiro diiwaan lacag-bixin oo ku habboon raadintan.
              </p>
            ) : (
              <div className="divide-y divide-[var(--tsp-border)]">
                {filteredRevenueUsers.map((row) => (
                  <div
                    key={row.uid}
                    className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-sm truncate">
                        {row.registration_payer_name || row.name}
                      </div>
                      <div className="text-xs text-[var(--tsp-text-muted)] truncate">
                        {row.email}
                      </div>
                      <div className="text-xs text-[var(--tsp-text-muted)] tabular-nums">
                        Tixraac: {row.registration_payment_tx_ref || '—'} ·{' '}
                        {formatShortDateTime(row.registration_paid_at || row.created_at)}
                        {row.registration_paid
                          ? ` · ${formatVerificationLabel(row.registration_verification_method)}`
                          : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      {row.registration_payment_screenshot && (
                        <button
                          type="button"
                          onClick={() => setProofPreviewUser(row)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#063CA4]/35 bg-[#063CA4]/10 px-3 text-xs font-bold text-[#063CA4] dark:border-[#12C9F3]/35 dark:bg-[#12C9F3]/15 dark:text-[#12C9F3] hover:opacity-90 whitespace-nowrap"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Eeg Sawirka</span>
                        </button>
                      )}
                      {row.registration_paid ? (
                        <div className="text-right">
                          <div className="text-sm font-extrabold text-[#12A150] tabular-nums">
                            +
                            {formatPlainNumber(
                              row.registration_payment_amount && row.registration_payment_amount > 0
                                ? row.registration_payment_amount
                                : REGISTRATION_PAYMENT_AMOUNT,
                            )}{' '}
                            SLSH
                          </div>
                          <div className="text-[11px] font-semibold text-[#12A150]">
                            {row.registration_verification_method === 'screenshot'
                              ? 'Sawir Lagu Xaqiijiyey'
                              : 'La Xaqiijiyey'}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={userActionBusy !== null}
                          onClick={() => void handleApproveUserPayment(row)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#12A150] px-3 text-xs font-bold text-white whitespace-nowrap"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>
                            {userActionBusy === `pay_${row.uid}`
                              ? 'Waa la fasaxayaa...'
                              : 'Fasaxi Lacagta'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* SUB-TAB 5: BROADCAST & DIRECT USER NOTIFICATIONS */}
      {subTab === 'broadcast' && (
        <section className="space-y-5">
          <div className="tsp-card p-5 space-y-4">
            <div>
              <h2 className="text-lg font-bold">U Dir Fariin Dhammaan ama Hal User</h2>
              <p className="text-xs text-[var(--tsp-text-muted)]">
                Dooro inaad fariinta u dirto dhammaan users-ka hal mar ama hal user oo gaar ah moobilkiisa.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-1">
              <button
                type="button"
                onClick={() => {
                  setMsgMode('all');
                  setBcError(null);
                }}
                className={`min-h-[40px] rounded-lg px-3 text-xs font-bold whitespace-nowrap transition ${
                  msgMode === 'all'
                    ? 'bg-[var(--tsp-card)] text-[var(--tsp-text)] shadow-xs'
                    : 'text-[var(--tsp-text-muted)]'
                }`}
              >
                Dhammaan Users-ka
              </button>
              <button
                type="button"
                onClick={() => {
                  setMsgMode('direct');
                  setBcError(null);
                }}
                className={`min-h-[40px] rounded-lg px-3 text-xs font-bold whitespace-nowrap transition ${
                  msgMode === 'direct'
                    ? 'bg-[var(--tsp-card)] text-[var(--tsp-text)] shadow-xs'
                    : 'text-[var(--tsp-text-muted)]'
                }`}
              >
                Hal User oo Gaar ah
              </button>
            </div>

            <form onSubmit={(e) => void handleSendMessage(e)} className="space-y-3.5">
              {msgMode === 'direct' && (
                <div>
                  <label htmlFor="dm-user" className="mb-1.5 block text-sm font-bold">
                    Dooro User-ka
                  </label>
                  <select
                    id="dm-user"
                    value={targetUserUid}
                    onChange={(e) => setTargetUserUid(e.target.value)}
                    className="tsp-select"
                  >
                    <option value="">-- Dooro User --</option>
                    {regularUsers.map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="bc-title" className="mb-1.5 block text-sm font-bold">
                  Cinwaanka Fariinta (Title)
                </label>
                <input
                  id="bc-title"
                  type="text"
                  maxLength={120}
                  value={bcTitle}
                  onChange={(e) => setBcTitle(e.target.value)}
                  placeholder="Tusaale: Ogeysiis Muhiim ah"
                  className="tsp-input"
                />
              </div>

              <div>
                <label htmlFor="bc-body" className="mb-1.5 block text-sm font-bold">
                  Waxa ay ku saabsan tahay (Message)
                </label>
                <textarea
                  id="bc-body"
                  rows={4}
                  maxLength={1000}
                  value={bcBody}
                  onChange={(e) => setBcBody(e.target.value)}
                  placeholder="Qor fariinta aad dirayso..."
                  className="tsp-input min-h-[110px] py-3"
                />
              </div>

              {bcError && (
                <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
                  {bcError}
                </div>
              )}

              <button
                type="submit"
                disabled={bcBusy}
                className="tsp-btn-primary flex w-full items-center justify-center gap-2 px-5 text-sm uppercase whitespace-nowrap"
              >
                {bcBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>
                  {bcBusy
                    ? 'Waa la dirayaa...'
                    : msgMode === 'all'
                      ? 'U DIR DHAMMAAN USERS-KA'
                      : 'U DIR USER-KA LA DOORTAY'}
                </span>
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="tsp-card p-5 space-y-3">
              <h3 className="text-base font-bold">Fariimihii Guud (All Users)</h3>
              {broadcasts.length === 0 ? (
                <p className="text-xs text-[var(--tsp-text-muted)]">
                  Weli fariin guud lama dirin.
                </p>
              ) : (
                <div className="divide-y divide-[var(--tsp-border)]">
                  {broadcasts.map((bc) => (
                    <div key={bc.id} className="flex items-start justify-between gap-3 py-3">
                      <div className="min-w-0 space-y-1">
                        <div className="font-bold text-sm">{bc.title}</div>
                        <p className="text-xs text-[var(--tsp-text)] whitespace-pre-wrap break-words">
                          {bc.body}
                        </p>
                        <div className="text-[11px] text-[var(--tsp-text-muted)] tabular-nums">
                          {formatShortDateTime(bc.created_at)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBroadcast(bc.id)}
                        aria-label={`Tirtir ${bc.title}`}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="tsp-card p-5 space-y-3">
              <h3 className="text-base font-bold">Fariimihii Gaarka Ahaa (Direct)</h3>
              {directMessages.length === 0 ? (
                <p className="text-xs text-[var(--tsp-text-muted)]">
                  Weli fariin gaar ah lama dirin.
                </p>
              ) : (
                <div className="divide-y divide-[var(--tsp-border)]">
                  {directMessages.map((dm) => {
                    const recipient = users.find((u) => u.uid === dm.target_uid);
                    return (
                      <div key={dm.id} className="flex items-start justify-between gap-3 py-3">
                        <div className="min-w-0 space-y-1">
                          <div className="font-bold text-sm">{dm.title}</div>
                          <div className="text-[11px] font-semibold text-[#063CA4] dark:text-[#12C9F3] truncate">
                            Ku socota: {recipient?.name || dm.target_email || dm.target_uid}
                          </div>
                          <p className="text-xs text-[var(--tsp-text)] whitespace-pre-wrap break-words">
                            {dm.body}
                          </p>
                          <div className="text-[11px] text-[var(--tsp-text-muted)] tabular-nums">
                            {formatShortDateTime(dm.created_at)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteDirectMessage(dm.id)}
                          aria-label={`Tirtir ${dm.title}`}
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* SUB-TAB 6: HELP & SUPPORT CHAT + VOICE REPLIES */}
      {subTab === 'help' && (
        <section className="space-y-4">
          <div className="tsp-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#063CA4]/10 text-[#063CA4] dark:bg-[#12C9F3]/15 dark:text-[#12C9F3]">
                  <Headphones className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold">Cabashooyinka &amp; Wada-Hadalka Users-ka</h2>
                  <p className="text-xs text-[var(--tsp-text-muted)]">
                    Halkan ka arag fariimaha, sawirrada, video-yada, iyo codadka users-ka, toosna ugaga jawaab.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSubTab('users')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3 text-xs font-bold text-[var(--tsp-text)] hover:bg-[var(--tsp-surface-subtle)] active:scale-95 transition whitespace-nowrap"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Ku noqo Dashboard-ka</span>
                </button>

                {regularUsers.length > 0 && (
                  <select
                    aria-label="Dooro user aad la hadasho"
                    value={selectedSupportUid}
                    onChange={(e) => setSelectedSupportUid(e.target.value)}
                    className="tsp-select max-w-xs py-2 text-xs"
                  >
                    <option value="">-- Dooro User aad la hadasho --</option>
                    {regularUsers.map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {supportError && (
              <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
                {supportError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-[260px_1fr]">
              {/* Conversations sidebar */}
              <div className="rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-2 space-y-1.5 max-h-[420px] overflow-y-auto">
                <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--tsp-text-muted)]">
                  Wada-hadallada ({supportThreads.length})
                </div>

                {supportLoading ? (
                  <div className="flex items-center gap-2 px-2 py-4 text-xs text-[var(--tsp-text-muted)]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Waa la soo akhrinayaa...</span>
                  </div>
                ) : supportThreads.length === 0 ? (
                  <p className="px-2 py-4 text-xs text-[var(--tsp-text-muted)]">
                    Weli wax cabasho ah lama soo dirin. Kor ka dooro user haddii aad adigu bilaabayso wada-hadal.
                  </p>
                ) : (
                  supportThreads.map((t) => {
                    const active = selectedSupportUid === t.user_uid;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedSupportUid(t.user_uid)}
                        className={`w-full rounded-xl p-2.5 text-left transition ${
                          active
                            ? 'bg-[#063CA4] text-white shadow-xs'
                            : 'bg-[var(--tsp-card)] text-[var(--tsp-text)] hover:opacity-90'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-extrabold">{t.user_name}</span>
                          {t.unread_by_admin && (
                            <span
                              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                active ? 'bg-amber-300' : 'bg-[#E53935]'
                              }`}
                            />
                          )}
                        </div>
                        <div
                          className={`mt-0.5 truncate text-[11px] ${
                            active ? 'text-white/85' : 'text-[var(--tsp-text-muted)]'
                          }`}
                        >
                          {t.last_message}
                        </div>
                        <div
                          className={`mt-1 text-[10px] tabular-nums ${
                            active ? 'text-white/70' : 'text-[var(--tsp-text-muted)]'
                          }`}
                        >
                          {formatShortDateTime(t.updated_at)}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Active conversation pane */}
              <div className="min-w-0 space-y-2">
                {selectedSupportUid ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-extrabold truncate">
                          {selectedSupportThread?.user_name ||
                            selectedSupportUserFallback?.name ||
                            'TSP User'}
                        </div>
                        <div className="text-[var(--tsp-text-muted)] truncate">
                          {selectedSupportThread?.user_email ||
                            selectedSupportUserFallback?.email ||
                            selectedSupportUid}
                        </div>
                      </div>
                      <span className="rounded-lg bg-[#063CA4]/10 px-2.5 py-1 text-[11px] font-bold text-[#063CA4] dark:bg-[#12C9F3]/15 dark:text-[#12C9F3]">
                        Qoraal, Cod, Sawir &amp; Video
                      </span>
                    </div>

                    <SupportChatView
                      threadUid={selectedSupportUid}
                      threadUserName={
                        selectedSupportThread?.user_name ||
                        selectedSupportUserFallback?.name ||
                        'TSP User'
                      }
                      threadUserEmail={
                        selectedSupportThread?.user_email ||
                        selectedSupportUserFallback?.email ||
                        'user@tsp.local'
                      }
                      currentUserUid={user.uid}
                      currentUserName={user.displayName || 'TSP Admin'}
                      senderRole="admin"
                      emptyTitle="Wada-hadal cusub la bilow user-kan"
                      emptyBody="Qor jawaabtaada, soo dir sawir ama video, ama duub cod adigoo taabanaya makarafoonka hoose."
                    />
                  </>
                ) : (
                  <div className="flex h-[320px] items-center justify-center rounded-2xl border border-dashed border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-6 text-center text-xs text-[var(--tsp-text-muted)]">
                    Dooro wada-hadal dhinaca bidix ka muuqda ama kor ka xulo user si aad ugaga jawaabto.
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SUB-TAB 7: APP UPDATES ANALYTICS, PUBLISH & OUTDATED REMINDERS */}
      {subTab === 'updates' && (
        <section className="space-y-5">
          {/* Update KPIs */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="tsp-card p-4">
              <div className="text-xs text-[var(--tsp-text-muted)]">Nooca Ugu Dambeeyey</div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-[#063CA4] dark:text-[#12C9F3] tabular-nums">
                {formatVersionBadge(latestRelease.version)}
              </div>
            </div>
            <div className="tsp-card p-4">
              <div className="text-xs text-[var(--tsp-text-muted)]">Users-ka Update Garayey</div>
              <div className="mt-1 text-2xl font-extrabold text-[#12A150] tabular-nums">
                {updatedUsers.length}
              </div>
            </div>
            <div className="tsp-card p-4">
              <div className="text-xs text-[var(--tsp-text-muted)]">Users-ka Aan Marin</div>
              <div className="mt-1 text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                {outdatedUsers.length}
              </div>
            </div>
          </div>

          {/* Send Targeted Update Reminder ONLY to Outdated Users */}
          <div className="tsp-card p-5 space-y-4">
            <div>
              <h2 className="text-lg font-bold">
                U Dir Fariin Kuwa Aan Update-ka Marin ({outdatedUsers.length})
              </h2>
              <p className="text-xs text-[var(--tsp-text-muted)]">
                Fariintan waxay si toos ah ugu dhacaysaa moobillada users-ka aan weli marin nooca{' '}
                <strong className="font-mono">{formatVersionBadge(latestRelease.version)}</strong>.
              </p>
            </div>

            <form onSubmit={(e) => void handleRemindOutdatedUsers(e)} className="space-y-3.5">
              <div>
                <label htmlFor="rem-title" className="mb-1.5 block text-sm font-bold">
                  Cinwaanka Fariinta Update-ka
                </label>
                <input
                  id="rem-title"
                  type="text"
                  maxLength={120}
                  value={remTitle}
                  onChange={(e) => setRemTitle(e.target.value)}
                  className="tsp-input"
                />
              </div>
              <div>
                <label htmlFor="rem-body" className="mb-1.5 block text-sm font-bold">
                  Nuxurka Fariinta
                </label>
                <textarea
                  id="rem-body"
                  rows={3}
                  maxLength={1000}
                  value={remBody}
                  onChange={(e) => setRemBody(e.target.value)}
                  className="tsp-input min-h-[90px] py-2.5 text-sm"
                />
              </div>

              {remSuccess && (
                <div className="rounded-xl border border-[#12A150]/40 bg-[#12A150]/10 px-3.5 py-2.5 text-sm font-medium text-[#12A150] break-words">
                  {remSuccess}
                </div>
              )}

              {remError && (
                <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935] break-words">
                  {remError}
                </div>
              )}

              <button
                type="submit"
                disabled={remBusy || outdatedUsers.length === 0}
                className="tsp-btn-primary flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm uppercase disabled:opacity-50 whitespace-normal text-center leading-tight"
              >
                {remBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>
                  {remBusy
                    ? 'Waa la dirayaa...'
                    : `U DIR FARIIN KUWA AAN UPDATE GARAYN (${outdatedUsers.length})`}
                </span>
              </button>
            </form>
          </div>

          {/* Publish or Edit App Update Release */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="tsp-card p-5 space-y-4">
              <div>
                <h2 className="text-lg font-bold">
                  {editingUpdateId ? 'Wax Ka Beddel Update-ka' : 'Daabac Update Cusub'}
                </h2>
                <p className="text-xs text-[var(--tsp-text-muted)]">
                  Marka aad halkan ku darto update cusub, dhammaan users-ku waxay si toos ah uga helayaan fariin ah "App-ka Update Garee".
                </p>
              </div>

              <form onSubmit={(e) => void handleSaveAppUpdate(e)} className="space-y-3.5">
                <div>
                  <label htmlFor="upd-version" className="mb-1 block text-sm font-semibold">
                    Number-ka Nooca (Version)
                  </label>
                  <input
                    id="upd-version"
                    type="text"
                    maxLength={32}
                    value={updVersion}
                    onChange={(e) => setUpdVersion(e.target.value)}
                    placeholder={`Tusaale: 2.5.0 (hadda ${normalizeSemver(latestRelease.version)})`}
                    className="tsp-input font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="upd-title" className="mb-1 block text-sm font-semibold">
                    Cinwaanka Update-ka
                  </label>
                  <input
                    id="upd-title"
                    type="text"
                    maxLength={120}
                    value={updTitle}
                    onChange={(e) => setUpdTitle(e.target.value)}
                    placeholder="Tusaale: Sariflaysha iyo lacagaha cusub"
                    className="tsp-input"
                  />
                </div>
                <div>
                  <label htmlFor="upd-notes" className="mb-1 block text-sm font-semibold">
                    Waxyaabaha Cusub ee Lagu Daray (Notes)
                  </label>
                  <textarea
                    id="upd-notes"
                    rows={4}
                    maxLength={1500}
                    value={updNotes}
                    onChange={(e) => setUpdNotes(e.target.value)}
                    placeholder="Sharaxaad ka bixi waxa cusub ee lagu soo daray..."
                    className="tsp-input min-h-[100px] py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="upd-url" className="mb-1 block text-sm font-semibold">
                    Link-ga APK Cusub (Ikhtiyaari)
                  </label>
                  <input
                    id="upd-url"
                    type="url"
                    maxLength={500}
                    value={updUrl}
                    onChange={(e) => setUpdUrl(e.target.value)}
                    placeholder="https://... (haddii APK fayl cusub jiro)"
                    className="tsp-input text-xs"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={updMandatory}
                    onChange={(e) => setUpdMandatory(e.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  <span>Update Muhiim ah (Degdeg ah)</span>
                </label>

                {updError && (
                  <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
                    {updError}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={updBusy}
                    className="tsp-btn-primary flex flex-1 items-center justify-center gap-2 px-4 text-xs uppercase disabled:opacity-50 whitespace-nowrap"
                  >
                    {updBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowUpCircle className="h-4 w-4" />
                    )}
                    <span>
                      {updBusy
                        ? 'Waa la kaydinayaa...'
                        : editingUpdateId
                          ? 'KAYDI ISBEDDELKA'
                          : 'DAABAC UPDATE CUSUB'}
                    </span>
                  </button>
                  {editingUpdateId && (
                    <button
                      type="button"
                      onClick={resetUpdateForm}
                      className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 text-xs font-bold"
                    >
                      Ka Noqo
                    </button>
                  )}
                </div>
              </form>
            </div>

            {/* Published Updates List */}
            <div className="tsp-card p-5 space-y-3">
              <h3 className="text-base font-bold">
                Updates-ka La Daabacay ({appUpdates.length})
              </h3>
              {appUpdates.length === 0 ? (
                <p className="text-xs text-[var(--tsp-text-muted)]">
                  Weli update cusub kama aadan daabicin halkan. Nooca aasaasiga ah waa{' '}
                  <strong className="font-mono">{formatVersionBadge(latestRelease.version)}</strong>.
                </p>
              ) : (
                <div className="divide-y divide-[var(--tsp-border)] max-h-[420px] overflow-y-auto pr-1">
                  {appUpdates.map((upd) => (
                    <div key={upd.id} className="py-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-extrabold text-[#063CA4] dark:text-[#12C9F3] tabular-nums">
                              {formatVersionBadge(upd.version)}
                            </span>
                            <span className="font-bold text-sm truncate">{upd.title}</span>
                          </div>
                          <p className="mt-1 text-xs text-[var(--tsp-text-muted)] whitespace-pre-wrap break-words">
                            {upd.notes}
                          </p>
                          <div className="mt-1 text-[11px] text-[var(--tsp-text-muted)] tabular-nums">
                            {formatShortDateTime(upd.created_at)}
                            {upd.is_mandatory ? ' · Update Muhiim ah' : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUpdateId(upd.id);
                              setUpdVersion(upd.version);
                              setUpdTitle(upd.title);
                              setUpdNotes(upd.notes);
                              setUpdUrl(upd.download_url || '');
                              setUpdMandatory(upd.is_mandatory);
                              setUpdError(null);
                            }}
                            aria-label={`Beddel ${upd.version}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--tsp-border)] hover:bg-[var(--tsp-surface-subtle)]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={updBusy}
                            onClick={() => void handleDeleteAppUpdate(upd.id)}
                            aria-label={`Tirtir ${upd.version}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Per-User Update Status Table */}
          <div className="tsp-card p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-base font-bold">Xaaladda Update-ka ee User Kasta</h3>
                <p className="text-xs text-[var(--tsp-text-muted)]">
                  La soco nooca app-ka ee ku jira user kasta iyo cidda aan weli cusboonaysiin.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-1">
                {(
                  [
                    { id: 'outdated', label: `Aan Marin (${outdatedUsers.length})` },
                    { id: 'updated', label: `Update Garayey (${updatedUsers.length})` },
                    { id: 'all', label: `Dhammaan (${regularUsers.length})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setVersionListFilter(f.id)}
                    className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap transition ${
                      versionListFilter === f.id
                        ? 'bg-[var(--tsp-card)] text-[var(--tsp-text)] shadow-xs'
                        : 'text-[var(--tsp-text-muted)] hover:text-[var(--tsp-text)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredVersionUsers.length === 0 ? (
              <p className="py-6 text-center text-sm text-[var(--tsp-text-muted)]">
                Ma jiro user ku jira qaybtan.
              </p>
            ) : (
              <div className="divide-y divide-[var(--tsp-border)]">
                {filteredVersionUsers.map((row) => {
                  const isUpToDate =
                    compareSemver(row.app_version, latestRelease.version) >= 0;
                  return (
                    <div
                      key={row.uid}
                      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-bold text-sm truncate">{row.name}</div>
                        <div className="text-xs text-[var(--tsp-text-muted)] truncate">
                          {row.email} · {row.device_model || 'Qalab'}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 text-xs">
                        <span className="font-mono font-bold tabular-nums">
                          {formatVersionBadge(row.app_version)}
                        </span>
                        <span
                          className={`font-bold ${
                            isUpToDate
                              ? 'text-[#12A150]'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {isUpToDate ? 'Cusboonaysiiyey' : 'Sugaya Update'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* SUB-TAB 7: SYSTEM SERVICES ON/OFF, MAINTENANCE MODE & REGISTRATION FEE */}
      {subTab === 'system' && (
        <div className="space-y-5">
          {/* Per-service ON / OFF Switch Controls */}
          <section className="tsp-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#063CA4]/10 text-[#063CA4] dark:bg-[#12C9F3]/15 dark:text-[#12C9F3]">
                  <Lock className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold">Xakamaynta Adeegyada (ON / OFF)</h2>
                  <p className="text-xs text-[var(--tsp-text-muted)]">
                    Xidh (OFF) ama fur (ON) mid kasta oo ka mid ah 3-da adeeg. Marka adeeg OFF yahay, users-ku waxay arkayaan in adeeggaas la soo wado. Adigu Admin ahaan mar walba waad gali kartaa.
                  </p>
                </div>
              </div>
            </div>

            <div className="divide-y divide-[var(--tsp-border)] rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)]">
              {(
                [
                  {
                    service: 'telesom' as TspService,
                    enabled: systemConfig.telesom_enabled !== false,
                    desc: 'Adeegga ZAAD / Sarrif & Lacag Diris (Telesom)',
                  },
                  {
                    service: 'somtel' as TspService,
                    enabled: systemConfig.somtel_enabled !== false,
                    desc: 'Adeegga eDahab / Sarrif & Lacag Diris (Somtel)',
                  },
                  {
                    service: 'soltelco' as TspService,
                    enabled: systemConfig.soltelco_enabled !== false,
                    desc: 'Adeegga Soltelco / Sarrif & Lacag Diris',
                  },
                ]
              ).map(({ service, enabled, desc }) => {
                const theme = SERVICE_THEMES[service];
                const isBusy = serviceBusyKey === service;
                return (
                  <div
                    key={service}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ServiceBrandBadge service={service} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`text-sm font-black tracking-wide ${theme.accentDarkClass}`}>
                            {theme.label}
                          </span>
                          <span
                            className={`text-xs font-extrabold ${
                              enabled
                                ? 'text-[#12A150]'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {enabled ? '· FURAN' : '· XIDHAN'}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--tsp-text-muted)] truncate">{desc}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`${theme.label} ${enabled ? 'ON' : 'OFF'}`}
                      disabled={serviceBusyKey !== null}
                      onClick={() => void handleToggleService(service, !enabled)}
                      className={`inline-flex min-h-[42px] min-w-[96px] shrink-0 items-center justify-between gap-2 rounded-full border-2 px-1.5 py-1 text-xs font-black transition active:scale-95 disabled:opacity-60 ${
                        enabled
                          ? 'border-[#12A150] bg-[#12A150] text-white'
                          : 'border-amber-500/70 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {enabled ? (
                        <>
                          <span className="pl-2 tracking-wider">ON</span>
                          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-[#12A150] shadow-sm">
                            {isBusy ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <LockOpen className="h-3.5 w-3.5" />
                            )}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-600 text-white shadow-sm">
                            {isBusy ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Lock className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <span className="pr-2 tracking-wider">OFF</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            <div>
              <label htmlFor="service-closed-msg" className="mb-1.5 block text-sm font-bold">
                Fariinta Users-ka Loo Sheegayo Marka Adeeg Xidhan Yahay
              </label>
              <textarea
                id="service-closed-msg"
                rows={2}
                maxLength={500}
                value={serviceClosedMessage}
                onChange={(e) => setServiceClosedMessage(e.target.value)}
                placeholder="Tusaale: Adeeggan waa la soo wadaa — fadlan dib u soo noqo dhowaan."
                className="tsp-input min-h-[76px] py-2.5 text-sm"
              />
            </div>

            {serviceError && (
              <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
                {serviceError}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={serviceBusyKey !== null}
                onClick={() => void handleSaveServiceClosedMessage()}
                className="tsp-btn-primary inline-flex min-h-[44px] items-center justify-center gap-2 px-5 text-xs uppercase disabled:opacity-50 whitespace-nowrap"
              >
                {serviceBusyKey === 'message' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                <span>
                  {serviceBusyKey === 'message' ? 'Waa la kaydinayaa...' : 'KAYDI FARIINTA'}
                </span>
              </button>
            </div>
          </section>

          {renderRegistrationFeeEditorCard()}

          <section className="tsp-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <Wrench className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold">Xaaladda Dayactirka (Maintenance Mode)</h2>
                  <p className="text-xs text-[var(--tsp-text-muted)]">
                    Marka aad daarto dayactirka, users-ka caadiga ah waxay arkayaan fariin dayactir ilaa aad ka furto app-ka. Adigu Admin ahaan mar walba waad gali kartaa.
                  </p>
                </div>
              </div>

              <span
                className={`text-xs font-extrabold ${
                  systemConfig.maintenance_mode
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-[#12A150]'
                }`}
              >
                {systemConfig.maintenance_mode
                  ? 'XAALADDA: DAYACTIR AYAA DAARAN'
                  : 'XAALADDA: APP-KU WAA FURAN YAHAY'}
              </span>
            </div>

            <div>
              <label htmlFor="maint-msg" className="mb-1.5 block text-sm font-bold">
                Fariinta u Muuqanaysa Users-ka
              </label>
              <textarea
                id="maint-msg"
                rows={3}
                maxLength={500}
                value={maintMessage}
                onChange={(e) => setMaintMessage(e.target.value)}
                placeholder="Fariinta u muuqanaysa users-ka marka dayactirku daaranyahay..."
                className="tsp-input min-h-[92px] py-2.5 text-sm"
              />
            </div>

            {maintError && (
              <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
                {maintError}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              {!systemConfig.maintenance_mode ? (
                <button
                  type="button"
                  disabled={maintBusy}
                  onClick={() => void handleToggleMaintenance(true)}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 text-sm font-bold text-white hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                >
                  <Wrench className="h-4 w-4" />
                  <span>{maintBusy ? 'Waa la kaydinayaa...' : 'DAAR DAYACTIRKA (XIDH APP-KA)'}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={maintBusy}
                    onClick={() => void handleToggleMaintenance(false)}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#12A150] px-5 text-sm font-bold text-white hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                  >
                    <LockOpen className="h-4 w-4" />
                    <span>{maintBusy ? 'Waa la kaydinayaa...' : 'DAMI DAYACTIRKA (FUR APP-KA)'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={maintBusy}
                    onClick={() => void handleToggleMaintenance(true)}
                    className="inline-flex min-h-[46px] items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 text-sm font-bold whitespace-nowrap"
                  >
                    Cusboonaysii Fariinta
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      )}
      {/* Proof Screenshot Inspection Modal */}
      {proofPreviewUser && proofPreviewUser.registration_payment_screenshot && (
        <div
          className="tsp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Sawirka Caddeynta Lacag-Bixinta"
          onClick={() => setProofPreviewUser(null)}
        >
          <div
            className="tsp-modal-card max-w-lg p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold truncate">
                  Caddeynta Lacag-Bixinta ({proofPreviewUser.name})
                </h2>
                <p className="text-xs text-[var(--tsp-text-muted)] truncate">
                  {proofPreviewUser.email}
                  {proofPreviewUser.registration_payer_phone
                    ? ` · Tel: ${proofPreviewUser.registration_payer_phone}`
                    : ''}{' '}
                  ·{' '}
                  {formatPlainNumber(
                    proofPreviewUser.registration_payment_amount || REGISTRATION_PAYMENT_AMOUNT,
                  )}{' '}
                  SLSH
                  {proofPreviewUser.registration_payment_tx_ref
                    ? ` · Tixraac: ${proofPreviewUser.registration_payment_tx_ref}`
                    : ''}
                  {proofPreviewUser.registration_payment_date
                    ? ` · ${proofPreviewUser.registration_payment_date}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProofPreviewUser(null)}
                aria-label="Xidh daaqadda sawirka"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] hover:bg-[var(--tsp-surface-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {proofPreviewUser.registration_payment_sms && (
              <div className="rounded-xl border border-[#12A150]/35 bg-[#12A150]/10 p-3 text-xs">
                <div className="font-bold text-[#12A150]">Fariinta Laga Helay Sawirka:</div>
                <p className="mt-1 whitespace-pre-wrap break-words text-[var(--tsp-text)]">
                  {proofPreviewUser.registration_payment_sms}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setProofZoomOpen(true)}
              aria-label="Taabo si aad sawirka ugu weyneyso"
              className="group relative block w-full overflow-hidden rounded-2xl border border-[var(--tsp-border)] bg-black/5 cursor-zoom-in"
            >
              <img
                src={proofPreviewUser.registration_payment_screenshot}
                alt={`Sawirka lacag-bixinta ee ${proofPreviewUser.name}`}
                className="max-h-[60vh] w-full object-contain transition-transform duration-150 group-hover:scale-[1.02]"
              />
              <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1.5 rounded-xl bg-black/75 px-3 py-1.5 text-xs font-bold text-white shadow-lg">
                <ZoomIn className="h-4 w-4" />
                <span>Dhex Gal / Weynee</span>
              </span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {proofPreviewUser.role !== 'admin' &&
                proofPreviewUser.registration_paid &&
                proofPreviewUser.payment_review_status !== 'verified' && (
                  <button
                    type="button"
                    disabled={userActionBusy !== null}
                    onClick={() => void handleVerifyUserPayment(proofPreviewUser)}
                    className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#12A150] px-4 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Sax &amp; Xaqiiji</span>
                  </button>
                )}
              {proofPreviewUser.role !== 'admin' && !proofPreviewUser.is_blocked && (
                <button
                  type="button"
                  disabled={userActionBusy !== null}
                  onClick={() =>
                    void handleRejectUserPayment(proofPreviewUser.uid, proofPreviewUser.name)
                  }
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#E53935] px-4 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" />
                  <span>Diid &amp; Xidh</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setProofPreviewUser(null)}
                className="inline-flex min-h-[42px] flex-1 items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 text-xs font-bold uppercase hover:bg-[var(--tsp-surface-subtle)]"
              >
                Xidh
              </button>
            </div>
          </div>
        </div>
      )}

      <ImageZoomModal
        open={Boolean(proofZoomOpen && proofPreviewUser?.registration_payment_screenshot)}
        src={proofPreviewUser?.registration_payment_screenshot ?? null}
        alt={`Sawirka lacag-bixinta ee ${proofPreviewUser?.name ?? ''}`}
        title={proofPreviewUser ? `Caddeynta: ${proofPreviewUser.name}` : undefined}
        subtitle={
          proofPreviewUser
            ? `${proofPreviewUser.email} · ${formatPlainNumber(
                proofPreviewUser.registration_payment_amount || REGISTRATION_PAYMENT_AMOUNT,
              )} SLSH${
                proofPreviewUser.registration_payment_tx_ref
                  ? ` · Tixraac: ${proofPreviewUser.registration_payment_tx_ref}`
                  : ''
              }`
            : undefined
        }
        onClose={() => setProofZoomOpen(false)}
      />

      {/* Failed Payment Screenshot Inspection Modal */}
      {failurePreview && failurePreview.screenshot_data_url && (
        <div
          className="tsp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Sawirka Isku-dayga Fashilmay"
          onClick={() => setFailurePreview(null)}
        >
          <div
            className="tsp-modal-card max-w-lg p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold truncate text-[#E53935]">
                  Isku-day Fashilmay ({failurePreview.user_name})
                </h2>
                <p className="text-xs text-[var(--tsp-text-muted)] truncate">
                  {failurePreview.user_email}
                  {failurePreview.sender_phone ? ` · Tel: ${failurePreview.sender_phone}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFailurePreview(null)}
                aria-label="Xidh daaqadda"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] hover:bg-[var(--tsp-surface-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-[#E53935]/35 bg-[#E53935]/10 p-3 text-xs text-[#E53935]">
              <div className="font-bold">Sababta loo diiday:</div>
              <p className="mt-1">{failurePreview.failure_reason}</p>
            </div>

            <button
              type="button"
              onClick={() => setFailureZoomOpen(true)}
              className="group relative block w-full overflow-hidden rounded-2xl border border-[var(--tsp-border)] bg-black/5 cursor-zoom-in"
            >
              <img
                src={failurePreview.screenshot_data_url}
                alt={`Sawirka fashilmay ee ${failurePreview.user_name}`}
                className="max-h-[60vh] w-full object-contain"
              />
              <span className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1.5 rounded-xl bg-black/75 px-3 py-1.5 text-xs font-bold text-white shadow-lg">
                <ZoomIn className="h-4 w-4" />
                <span>Dhex Gal / Weynee</span>
              </span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {failurePreview.uid && (
                <button
                  type="button"
                  disabled={userActionBusy !== null}
                  onClick={() => void handleBlockFromFailure(failurePreview)}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#E53935] px-4 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50"
                >
                  <Ban className="h-4 w-4" />
                  <span>Xidh Akoonka</span>
                </button>
              )}
              <button
                type="button"
                disabled={userActionBusy !== null}
                onClick={() => void handleDeletePaymentFailure(failurePreview.id)}
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E53935]/40 bg-[var(--tsp-card)] px-4 text-xs font-bold text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>Tirtir</span>
              </button>
              <button
                type="button"
                onClick={() => setFailurePreview(null)}
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 text-xs font-bold uppercase hover:bg-[var(--tsp-surface-subtle)]"
              >
                Xidh
              </button>
            </div>
          </div>
        </div>
      )}

      <ImageZoomModal
        open={Boolean(failureZoomOpen && failurePreview?.screenshot_data_url)}
        src={failurePreview?.screenshot_data_url ?? null}
        alt={`Sawirka fashilmay ee ${failurePreview?.user_name ?? ''}`}
        title={failurePreview ? `Isku-day Fashilmay: ${failurePreview.user_name}` : undefined}
        subtitle={failurePreview?.failure_reason}
        onClose={() => setFailureZoomOpen(false)}
      />
    </div>
  );
};
