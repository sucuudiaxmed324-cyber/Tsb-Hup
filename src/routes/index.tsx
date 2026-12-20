import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpCircle,
  Headphones,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { AdminPanel } from '../components/AdminPanel';
import { BalanceModal } from '../components/BalanceModal';
import { ChangerScanner } from '../components/ChangerScanner';
import { HelpChatTab } from '../components/HelpChatTab';
import { SettingsModal } from '../components/SettingsModal';
import { SimPickerModal } from '../components/SimPickerModal';
import { SmsInboxModal } from '../components/SmsInboxModal';
import { SomtelAdminPanel } from '../components/SomtelAdminPanel';
import { ServiceBrandBadge, SERVICE_THEMES } from '../components/ServiceBrandBadge';
import { UpdatesTab } from '../components/UpdatesTab';
import { formatVersionBadge } from '../lib/app-version';
import { subscribeMySupportThread } from '../lib/firebase';
import { emitTspNotification } from '../lib/tsp-notification-events';
import { notifyTspActivity } from '../lib/tsp-notifications';
import {
  deleteGlobalRow,
  deleteRow,
  fetchGlobalTable,
  fetchTable,
  flushQueue,
  formatCurrencyAmount,
  formatPlainNumber,
  insertGlobalRow,
  insertRow,
  mergeCatalogRows,
  readPendingQueue,
  stripPhoneForUssd,
  stripToDigits,
  subscribeGlobalTable,
  subscribeTable,
} from '../lib/tsp-offline';
import type {
  CurrencyItem,
  DashboardTab,
  ExchangeAmount,
  MoneyChanger,
  SendMoneyAmount,
  SendMoneyCurrency,
  SimAccount,
  SupportThread,
  TspService,
} from '../lib/tsp-types';
import {
  dialUssdCode,
  isAndroidNative,
  listAndroidSims,
  type ClassifiedNativeError,
} from '../lib/ussd-native';
import { prepareAndStartExchangeSmsWatch } from '../lib/ussd-sms-watch';
import { RootShellContext } from './__root';

const PHONE_HISTORY_PREFIX = 'tsp_send_phone_history_v2_';
const SOMTEL_PHONE_HISTORY_PREFIX = 'tsp_somtel_send_phone_history_v1_';
const SOLTELCO_PHONE_HISTORY_PREFIX = 'tsp_soltelco_send_phone_history_v1_';
const MAX_PHONE_HISTORY = 15;

function getPhoneHistoryKey(userId?: string, service: TspService = 'telesom'): string {
  const prefix =
    service === 'somtel'
      ? SOMTEL_PHONE_HISTORY_PREFIX
      : service === 'soltelco'
        ? SOLTELCO_PHONE_HISTORY_PREFIX
        : PHONE_HISTORY_PREFIX;
  return `${prefix}${userId || 'guest'}`;
}

function readPhoneHistory(userId?: string, service: TspService = 'telesom'): string[] {
  try {
    const raw = localStorage.getItem(getPhoneHistoryKey(userId, service));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x) => typeof x === 'string').slice(0, MAX_PHONE_HISTORY)
      : [];
  } catch {
    return [];
  }
}

function savePhoneHistory(
  list: string[],
  userId?: string,
  service: TspService = 'telesom',
): void {
  try {
    localStorage.setItem(
      getPhoneHistoryKey(userId, service),
      JSON.stringify(list.slice(0, MAX_PHONE_HISTORY)),
    );
  } catch {
    // Ignore storage error
  }
}

const TabExchangeIcon: React.FC<{ active: boolean }> = ({ active }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
    <path
      d="M7 7h10m0 0-3-3m3 3-3 3"
      stroke={active ? '#22C55E' : '#16A34A'}
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M17 17H7m0 0 3 3m-3-3 3-3"
      stroke={active ? '#38BDF8' : '#063CA4'}
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const TabSendMoneyIcon: React.FC<{ active: boolean }> = ({ active }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
    <path
      d="M12 14V4m0 0-3.5 3.5M12 4l3.5 3.5"
      stroke="#EF4444"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"
      stroke={active ? '#FFFFFF' : '#64748B'}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const TabPartnersIcon: React.FC<{ active: boolean }> = ({ active }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
    <circle cx="9.5" cy="8.5" r="3" fill={active ? '#FFFFFF' : '#475569'} />
    <path
      d="M3.5 18.5c0-2.8 2.7-4.5 6-4.5s6 1.7 6 4.5"
      fill={active ? '#FFFFFF' : '#475569'}
    />
    <circle cx="16.5" cy="9.5" r="2.3" fill={active ? '#BAE6FD' : '#64748B'} />
    <path
      d="M16 14.5c2.4.2 4.5 1.5 4.5 4"
      stroke={active ? '#BAE6FD' : '#64748B'}
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

const TabCurrenciesIcon: React.FC<{ active: boolean }> = ({ active }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
    <rect
      x="3"
      y="6"
      width="18"
      height="12"
      rx="2.5"
      fill={active ? '#86EFAC' : '#BBF7D0'}
      stroke="#15803D"
      strokeWidth="1.6"
    />
    <circle cx="12" cy="12" r="2.5" fill="#15803D" />
    <path d="M6.5 9.5v5M17.5 9.5v5" stroke="#15803D" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const DashboardPage: React.FC = () => {
  const queryClient = useQueryClient();
  const {
    scannerSignal,
    user,
    authReady,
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
    clearAdminLandingHint,
    activeService,
    pendingTabHint,
    clearPendingTabHint,
    openService,
  } = useContext(RootShellContext);

  const isSomtel = activeService === 'somtel';
  const isSoltelco = activeService === 'soltelco';
  const serviceLabel = isSomtel ? 'SOMTEL' : isSoltelco ? 'SOLTELCO' : 'TELESOM';
  const serviceTheme = SERVICE_THEMES[activeService];

  const [activeTab, setActiveTab] = useState<DashboardTab>(() =>
    pendingTabHint ?? (isAdmin && !isSomtel && !isSoltelco ? 'admin' : 'exchange'),
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const userId = user?.uid;
  const [pendingQueueCount, setPendingQueueCount] = useState<number>(() =>
    readPendingQueue(userId, activeService).length,
  );
  const [syncError, setSyncError] = useState<string | null>(null);

  // Modal states
  const [scannerOpen, setScannerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [balanceOpen, setBalanceOpen] = useState(false);
  const [smsInboxOpen, setSmsInboxOpen] = useState(false);
  const [simPickerOpen, setSimPickerOpen] = useState(false);
  const [simPickerTarget, setSimPickerTarget] = useState<'exchange' | 'send'>('send');
  const [mySupportThread, setMySupportThread] = useState<SupportThread | null>(null);
  const lastAdminReplyAtRef = useRef<string>('');
  const activeTabRef = useRef<DashboardTab>(activeTab);
  activeTabRef.current = activeTab;

  // Exchange state
  const [selectedChangerDocId, setSelectedChangerDocId] = useState('');
  const [selectedExchangeCurrency, setSelectedExchangeCurrency] = useState('');
  const [selectedExchangeAmountId, setSelectedExchangeAmountId] = useState('');
  const [exchangeCustomAmount, setExchangeCustomAmount] = useState('');
  const [exchangeUssd, setExchangeUssd] = useState<string | null>(null);
  const [exchangeError, setExchangeError] = useState<string | null>(null);

  // Send Money state
  const [sendCurrency, setSendCurrency] = useState<SendMoneyCurrency>('USD');
  const [sendPhone, setSendPhone] = useState('');
  const [sendAmountId, setSendAmountId] = useState('');
  const [sendCustomAmount, setSendCustomAmount] = useState('');
  const [sendUssd, setSendUssd] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [phoneHistory, setPhoneHistory] = useState<string[]>(() =>
    readPhoneHistory(userId, activeService),
  );
  const [phoneHistoryOpen, setPhoneHistoryOpen] = useState(false);
  const phoneContainerRef = useRef<HTMLDivElement | null>(null);

  // Android SIM picker state
  const androidNative = isAndroidNative();
  const [sims, setSims] = useState<SimAccount[]>([]);
  const [simsLoading, setSimsLoading] = useState(false);
  const [simsError, setSimsError] = useState<ClassifiedNativeError | null>(null);
  const [selectedSimAccountId, setSelectedSimAccountId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('tsp_selected_sim_account_v1') || null;
    } catch {
      return null;
    }
  });

  // Partners & Currencies form state
  const [newChangerId, setNewChangerId] = useState('');
  const [newChangerName, setNewChangerName] = useState('');
  const [newExchangeAmount, setNewExchangeAmount] = useState('');
  const [newCurrencyCode, setNewCurrencyCode] = useState('');
  const [newCurrencyName, setNewCurrencyName] = useState('');
  const [manageError, setManageError] = useState<string | null>(null);
  const [manageBusy, setManageBusy] = useState<string | null>(null);

  // Reset form selections & reload isolated service history whenever switching Telesom <-> Somtel
  useEffect(() => {
    setPhoneHistory(readPhoneHistory(userId, activeService));
    setPendingQueueCount(readPendingQueue(userId, activeService).length);
    setSelectedChangerDocId('');
    setSelectedExchangeCurrency('');
    setSelectedExchangeAmountId('');
    setExchangeUssd(null);
    setExchangeError(null);
    setSendAmountId('');
    setSendCustomAmount('');
    setSendUssd(null);
    setSendError(null);
    setPhoneHistoryOpen(false);
    setManageError(null);
    setSyncError(null);
  }, [userId, activeService]);

  useEffect(() => {
    if (pendingTabHint) {
      if (isAdmin || (pendingTabHint !== 'admin' && pendingTabHint !== 'currencies')) {
        setActiveTab(pendingTabHint);
      } else {
        setActiveTab('exchange');
      }
      clearPendingTabHint();
      return;
    }
    if (isAdmin && preferAdminLanding) {
      setActiveTab('admin');
      clearAdminLandingHint();
    } else if (!isAdmin && (activeTab === 'admin' || activeTab === 'currencies')) {
      setActiveTab('exchange');
    }
  }, [activeTab, clearAdminLandingHint, clearPendingTabHint, isAdmin, pendingTabHint, preferAdminLanding]);

  useEffect(() => {
    if (scannerSignal > 0) {
      setScannerOpen(true);
    }
  }, [scannerSignal]);

  // Listen for real-time Admin support replies for regular users
  useEffect(() => {
    if (!authReady || !userId || isAdmin) {
      setMySupportThread(null);
      return;
    }
    return subscribeMySupportThread(userId, (thread) => {
      setMySupportThread(thread);
      if (
        thread &&
        thread.unread_by_user &&
        thread.last_sender_role === 'admin' &&
        thread.updated_at &&
        thread.updated_at !== lastAdminReplyAtRef.current
      ) {
        lastAdminReplyAtRef.current = thread.updated_at;
        if (activeTabRef.current !== 'help') {
          void notifyTspActivity('Jawaab Caawimaad (Admin)', thread.last_message, 'info');
        }
      }
    });
  }, [authReady, isAdmin, userId]);

  const queriesEnabled = authReady && Boolean(userId);

  // Personal per-user queries (isolated by activeService)
  const changersQuery = useQuery({
    queryKey: ['money_changers', userId, activeService],
    queryFn: () => fetchTable<MoneyChanger>('money_changers', userId, activeService),
    enabled: queriesEnabled,
  });

  const exchangeAmountsQuery = useQuery({
    queryKey: ['exchange_amounts', userId, activeService],
    queryFn: () => fetchTable<ExchangeAmount>('exchange_amounts', userId, activeService),
    enabled: queriesEnabled,
  });

  const currenciesQuery = useQuery({
    queryKey: ['currencies', userId, activeService],
    queryFn: () => fetchTable<CurrencyItem>('currencies', userId, activeService),
    enabled: queriesEnabled,
  });

  const sendMoneyAmountsQuery = useQuery({
    queryKey: ['send_money_amounts', userId, activeService],
    queryFn: () => fetchTable<SendMoneyAmount>('send_money_amounts', userId, activeService),
    enabled: queriesEnabled,
  });

  // Global Admin-published catalog queries (isolated by activeService)
  const globalChangersQuery = useQuery({
    queryKey: ['global_money_changers', activeService],
    queryFn: () => fetchGlobalTable<MoneyChanger>('money_changers', activeService),
    enabled: queriesEnabled,
  });

  const globalExchangeAmountsQuery = useQuery({
    queryKey: ['global_exchange_amounts', activeService],
    queryFn: () => fetchGlobalTable<ExchangeAmount>('exchange_amounts', activeService),
    enabled: queriesEnabled,
  });

  const globalCurrenciesQuery = useQuery({
    queryKey: ['global_currencies', activeService],
    queryFn: () => fetchGlobalTable<CurrencyItem>('currencies', activeService),
    enabled: queriesEnabled,
  });

  const globalSendAmountsQuery = useQuery({
    queryKey: ['global_send_money_amounts', activeService],
    queryFn: () => fetchGlobalTable<SendMoneyAmount>('send_money_amounts', activeService),
    enabled: queriesEnabled,
  });

  useEffect(() => {
    if (!authReady || !userId || !isOnline) return;
    const unsubs = [
      subscribeTable<MoneyChanger>(
        'money_changers',
        userId,
        (res) => {
          queryClient.setQueryData(['money_changers', userId, activeService], res);
        },
        activeService,
      ),
      subscribeTable<ExchangeAmount>(
        'exchange_amounts',
        userId,
        (res) => {
          queryClient.setQueryData(['exchange_amounts', userId, activeService], res);
        },
        activeService,
      ),
      subscribeTable<CurrencyItem>(
        'currencies',
        userId,
        (res) => {
          queryClient.setQueryData(['currencies', userId, activeService], res);
        },
        activeService,
      ),
      subscribeTable<SendMoneyAmount>(
        'send_money_amounts',
        userId,
        (res) => {
          queryClient.setQueryData(['send_money_amounts', userId, activeService], res);
        },
        activeService,
      ),
      subscribeGlobalTable<MoneyChanger>(
        'money_changers',
        (rows) => {
          queryClient.setQueryData(['global_money_changers', activeService], rows);
        },
        activeService,
      ),
      subscribeGlobalTable<ExchangeAmount>(
        'exchange_amounts',
        (rows) => {
          queryClient.setQueryData(['global_exchange_amounts', activeService], rows);
        },
        activeService,
      ),
      subscribeGlobalTable<CurrencyItem>(
        'currencies',
        (rows) => {
          queryClient.setQueryData(['global_currencies', activeService], rows);
        },
        activeService,
      ),
      subscribeGlobalTable<SendMoneyAmount>(
        'send_money_amounts',
        (rows) => {
          queryClient.setQueryData(['global_send_money_amounts', activeService], rows);
        },
        activeService,
      ),
    ];
    return () => {
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }, [activeService, authReady, isOnline, queryClient, userId]);

  const invalidateAllTables = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['money_changers', userId, activeService] }),
      queryClient.invalidateQueries({ queryKey: ['exchange_amounts', userId, activeService] }),
      queryClient.invalidateQueries({ queryKey: ['currencies', userId, activeService] }),
      queryClient.invalidateQueries({ queryKey: ['send_money_amounts', userId, activeService] }),
      queryClient.invalidateQueries({ queryKey: ['global_money_changers', activeService] }),
      queryClient.invalidateQueries({ queryKey: ['global_exchange_amounts', activeService] }),
      queryClient.invalidateQueries({ queryKey: ['global_currencies', activeService] }),
      queryClient.invalidateQueries({ queryKey: ['global_send_money_amounts', activeService] }),
    ]);
  }, [activeService, queryClient, userId]);

  const runQueueSync = useCallback(async () => {
    if (!userId) return;
    const res = await flushQueue(userId, activeService);
    setPendingQueueCount(res.remainingCount);
    if (res.lastError) {
      setSyncError(res.lastError);
    } else {
      setSyncError(null);
    }
    if (res.syncedCount > 0) {
      await invalidateAllTables();
      void notifyTspActivity(
        'Xogta waa la kaydiyey',
        'Isbeddelladii sugayey waa la kaydiyey.',
        'success',
      );
    }
  }, [activeService, invalidateAllTables, userId]);

  useEffect(() => {
    if (authReady && userId && isOnline && pendingQueueCount > 0) {
      void runQueueSync();
    }
  }, [authReady, userId, isOnline, pendingQueueCount, runQueueSync]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void runQueueSync();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [runQueueSync]);

  const persistSelectedSimAccountId = useCallback((accountId: string | null) => {
    setSelectedSimAccountId(accountId);
    try {
      if (accountId) {
        localStorage.setItem('tsp_selected_sim_account_v1', accountId);
      } else {
        localStorage.removeItem('tsp_selected_sim_account_v1');
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  const refreshSims = useCallback(async (): Promise<SimAccount[]> => {
    if (!androidNative) return [];
    setSimsLoading(true);
    setSimsError(null);
    const res = await listAndroidSims();
    setSims(res.sims);
    setSimsError(res.error ?? null);
    setSimsLoading(false);

    setSelectedSimAccountId((prev) => {
      let next = prev;
      if (prev && !res.sims.some((s) => s.accountId === prev)) {
        next = null;
      } else if (!prev && res.sims.length === 1) {
        next = res.sims[0].accountId;
      }
      try {
        if (next) {
          localStorage.setItem('tsp_selected_sim_account_v1', next);
        } else {
          localStorage.removeItem('tsp_selected_sim_account_v1');
        }
      } catch {
        // Ignore storage error
      }
      return next;
    });

    return res.sims;
  }, [androidNative]);

  useEffect(() => {
    if (androidNative) {
      void refreshSims();
    }
  }, [androidNative, refreshSims]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (
        phoneContainerRef.current &&
        !phoneContainerRef.current.contains(e.target as Node)
      ) {
        setPhoneHistoryOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const globalChangers = globalChangersQuery.data ?? [];
  const personalChangers = changersQuery.data?.rows ?? [];
  const moneyChangers = useMemo(
    () => mergeCatalogRows(globalChangers, personalChangers),
    [globalChangers, personalChangers],
  );

  const globalExchangeAmounts = globalExchangeAmountsQuery.data ?? [];
  const exchangeAmounts = useMemo(
    () => mergeCatalogRows(globalExchangeAmounts, exchangeAmountsQuery.data?.rows ?? []),
    [globalExchangeAmounts, exchangeAmountsQuery.data?.rows],
  );

  const globalCurrencies = globalCurrenciesQuery.data ?? [];
  const currencies = useMemo(
    () => mergeCatalogRows(globalCurrencies, currenciesQuery.data?.rows ?? []),
    [globalCurrencies, currenciesQuery.data?.rows],
  );

  const globalSendAmounts = globalSendAmountsQuery.data ?? [];
  const sendMoneyAmounts = useMemo(
    () => mergeCatalogRows(globalSendAmounts, sendMoneyAmountsQuery.data?.rows ?? []),
    [globalSendAmounts, sendMoneyAmountsQuery.data?.rows],
  );

  const filteredSendAmounts = useMemo(
    () => sendMoneyAmounts.filter((item) => item.currency === sendCurrency),
    [sendMoneyAmounts, sendCurrency],
  );

  const filteredPhoneHistory = useMemo(() => {
    const q = sendPhone.trim().toLowerCase();
    if (!q) return phoneHistory;
    return phoneHistory.filter((num) => num.toLowerCase().includes(q));
  }, [phoneHistory, sendPhone]);

  const selectedSimLabel = useMemo(() => {
    if (!selectedSimAccountId) return null;
    return sims.find((s) => s.accountId === selectedSimAccountId)?.label ?? null;
  }, [sims, selectedSimAccountId]);

  const resolveTargetSimForCall = async (
    target: 'exchange' | 'send',
    setError: (msg: string | null) => void,
    forceRefresh = false,
  ): Promise<{ ok: boolean; accountId?: string }> => {
    let targetAccountId = selectedSimAccountId ?? undefined;
    if (!androidNative) {
      return { ok: true, accountId: undefined };
    }

    let currentSims = sims;
    if (forceRefresh || simsLoading || currentSims.length === 0) {
      currentSims = await refreshSims();
    }

    if (currentSims.length >= 2 && !targetAccountId) {
      setSimPickerTarget(target);
      setError(
        target === 'exchange'
          ? 'Waxaa la helay laba SIM. Fadlan dooro SIM-ka aad sarifka ku samaynayso.'
          : 'Waxaa la helay laba SIM. Fadlan dooro SIM-ka aad lacagta ka dirayso.',
      );
      setSimPickerOpen(true);
      return { ok: false };
    }

    if (
      targetAccountId &&
      currentSims.length > 0 &&
      !currentSims.some((s) => s.accountId === targetAccountId)
    ) {
      persistSelectedSimAccountId(null);
      setSimPickerTarget(target);
      setError('SIM-kii la doortay lama heli karo. Fadlan dib u dooro SIM sax ah.');
      setSimPickerOpen(true);
      return { ok: false };
    }

    if (!targetAccountId && currentSims.length === 1) {
      targetAccountId = currentSims[0].accountId;
      persistSelectedSimAccountId(targetAccountId);
    }

    return { ok: true, accountId: targetAccountId };
  };

  const handleExchangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setExchangeError(null);

    const changer = moneyChangers.find((c) => c.id === selectedChangerDocId);
    const currency = currencies.find((c) => c.id === selectedExchangeCurrency);
    const amountRow = exchangeAmounts.find((a) => a.id === selectedExchangeAmountId);
    const customDigits = stripToDigits(exchangeCustomAmount.trim());

    if (!changer || !currency || (!amountRow && !customDigits)) {
      setExchangeError(
        'Fadlan dooro Money Changer, Currency, oo dooro ama gacanta ku geli Amount ka hor intaadan wicin.',
      );
      return;
    }

    const cleanDigits = amountRow
      ? stripToDigits(String(amountRow.amount))
      : customDigits;
    const resolvedAmountNum = Number(cleanDigits);
    if (!cleanDigits || !Number.isFinite(resolvedAmountNum) || resolvedAmountNum <= 0) {
      setExchangeError('Qaddarka la doortay ama la geliyey ma laha tirooyin sax ah.');
      return;
    }

    const simCheck = await resolveTargetSimForCall('exchange', setExchangeError);
    if (!simCheck.ok) return;

    const isUsdCurrency =
      currency.code.trim().toUpperCase() === 'USD' ||
      currency.name.trim().toUpperCase() === 'USD';
    const code = isSoltelco
      ? isUsdCurrency
        ? `*477*${changer.changer_id}*${cleanDigits}#`
        : `*577*${changer.changer_id}*${cleanDigits}#`
      : isSomtel
        ? isUsdCurrency
          ? `*109*${changer.changer_id}*${cleanDigits}#`
          : `*119*${changer.changer_id}*${cleanDigits}#`
        : isUsdCurrency
          ? `*377*${changer.changer_id}*${cleanDigits}#`
          : `*277*${changer.changer_id}*${cleanDigits}#`;
    setExchangeUssd(code);

    void notifyTspActivity(
      isSoltelco
        ? 'Sarrif Cusub (SOLTELCO)'
        : isSomtel
          ? 'Sarrif Cusub (SOMTEL)'
          : 'Sarrif Cusub',
      `Sarrifka ${formatPlainNumber(resolvedAmountNum)} ${currency.code} (${changer.name}) ayaa la diyaariyey; adeegga USSD ha laga xaqiijiyo.`,
      'info',
    );

    if (androidNative) {
      await prepareAndStartExchangeSmsWatch();
    }

    const dialRes = await dialUssdCode(code, simCheck.accountId);
    if (!dialRes.ok && dialRes.error) {
      setExchangeError(dialRes.error.message);
    }
  };

  const handleRetryExchangeUssd = async () => {
    if (!exchangeUssd) return;
    setExchangeError(null);
    const simCheck = await resolveTargetSimForCall('exchange', setExchangeError, true);
    if (!simCheck.ok) return;
    if (androidNative) {
      await prepareAndStartExchangeSmsWatch();
    }
    const dialRes = await dialUssdCode(exchangeUssd, simCheck.accountId);
    if (!dialRes.ok && dialRes.error) {
      setExchangeError(dialRes.error.message);
    }
  };

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendError(null);

    const cleanPhone = stripPhoneForUssd(sendPhone.trim());
    const presetRow = sendAmountId
      ? filteredSendAmounts.find((a) => a.id === sendAmountId)
      : undefined;
    const customDigits = stripToDigits(sendCustomAmount.trim());
    const resolvedAmountNum = presetRow
      ? presetRow.amount
      : customDigits
        ? Number(customDigits)
        : NaN;

    if (!sendCurrency || !cleanPhone || !Number.isFinite(resolvedAmountNum) || resolvedAmountNum <= 0) {
      setSendError('Fadlan dooro Currency, geli Phone Number, oo dooro ama gacanta ku geli Amount.');
      return;
    }

    if (resolvedAmountNum > 1_000_000_000) {
      setSendError('Qaddarka lacagtu aad buu u weyn yahay. Fadlan hubi tirada aad gelisay.');
      return;
    }

    const cleanAmountDigits = stripToDigits(String(Math.round(resolvedAmountNum)));
    if (!cleanAmountDigits) {
      setSendError('Qaddarka la doortay ama la geliyey ma saxna.');
      return;
    }

    const simCheck = await resolveTargetSimForCall('send', setSendError);
    if (!simCheck.ok) return;

    const prefix = isSoltelco
      ? sendCurrency === 'USD'
        ? '*660'
        : '*770'
      : isSomtel
        ? sendCurrency === 'USD'
          ? '*110'
          : '*770'
        : sendCurrency === 'USD'
          ? '*880'
          : '*220';
    const code = `${prefix}*${cleanPhone}*${cleanAmountDigits}#`;
    setSendUssd(code);

    const nextHistory = [
      cleanPhone,
      ...phoneHistory.filter((item) => item !== cleanPhone),
    ].slice(0, MAX_PHONE_HISTORY);
    setPhoneHistory(nextHistory);
    savePhoneHistory(nextHistory, userId, activeService);
    setPhoneHistoryOpen(false);

    void notifyTspActivity(
      isSoltelco
        ? 'Lacag-Diris Cusub (SOLTELCO)'
        : isSomtel
          ? 'Lacag-Diris Cusub (SOMTEL)'
          : 'Lacag-Diris Cusub',
      `Lacag-dirista ${formatCurrencyAmount(sendCurrency, resolvedAmountNum)} ee ${cleanPhone} waa la diyaariyey; adeegga USSD ha laga xaqiijiyo.`,
      'info',
    );

    const dialRes = await dialUssdCode(code, simCheck.accountId);
    if (!dialRes.ok && dialRes.error) {
      setSendError(dialRes.error.message);
    }
  };

  const handleRetrySendUssd = async () => {
    if (!sendUssd) return;
    setSendError(null);
    const simCheck = await resolveTargetSimForCall('send', setSendError, true);
    if (!simCheck.ok) return;
    const dialRes = await dialUssdCode(sendUssd, simCheck.accountId);
    if (!dialRes.ok && dialRes.error) {
      setSendError(dialRes.error.message);
    }
  };

  const handleSmsChecking = async () => {
    setSendError(null);
    const dialRes = await dialUssdCode('*999#');
    if (!dialRes.ok && dialRes.error) {
      setSendError(dialRes.error.message);
      emitTspNotification('SMS Checking', dialRes.error.message, 'error');
    }
  };

  const mutateAndNotify = async (
    actionLabel: string,
    queryKey: string,
    fn: () => Promise<{ status: 'saved' | 'queued' }>,
  ) => {
    const res = await fn();
    setPendingQueueCount(readPendingQueue(userId, activeService).length);
    await queryClient.invalidateQueries({ queryKey: [queryKey, userId, activeService] });
    if (res.status === 'saved') {
      void notifyTspActivity(actionLabel, 'Xogta waa la kaydiyey.', 'success');
    } else {
      void notifyTspActivity(
        actionLabel,
        'Xogta waa la kaydinayaa marka internet-ku soo noqdo.',
        'warning',
      );
    }
  };

  const handleAddMoneyChanger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (manageBusy) return;
    setManageError(null);

    const cleanId = stripToDigits(newChangerId.trim());
    const cleanName = newChangerName.trim();
    if (!cleanId || !cleanName) {
      setManageError('Fadlan buuxi Money Changer ID iyo Money Changer Name labadaba.');
      return;
    }

    setManageBusy('add_changer');
    try {
      if (isAdmin) {
        await insertGlobalRow(
          'money_changers',
          { changer_id: cleanId, name: cleanName },
          userId,
          activeService,
        );
        await queryClient.invalidateQueries({ queryKey: ['global_money_changers', activeService] });
        void notifyTspActivity(`${serviceLabel} — Money Changer`, 'Xogta waa la kaydiyey.', 'success');
      } else {
        await mutateAndNotify(`${serviceLabel} — Money Changer`, 'money_changers', () =>
          insertRow('money_changers', { changer_id: cleanId, name: cleanName }, userId, activeService),
        );
      }
      setNewChangerId('');
      setNewChangerName('');
    } catch (err) {
      setManageError(err instanceof Error ? err.message : 'Kaydinta sarriflaha way fashilantay.');
    } finally {
      setManageBusy(null);
    }
  };

  const handleDeleteMoneyChanger = async (mc: MoneyChanger) => {
    if (manageBusy) return;
    if (mc.source === 'global' && !isAdmin) return;
    setManageError(null);
    setManageBusy(`del_changer_${mc.id}`);
    try {
      if (mc.source === 'global') {
        await deleteGlobalRow('money_changers', mc.id, activeService);
        await queryClient.invalidateQueries({ queryKey: ['global_money_changers', activeService] });
        void notifyTspActivity(`${serviceLabel} — Money Changer`, 'Xogta waa la kaydiyey.', 'success');
      } else {
        await mutateAndNotify(`${serviceLabel} — Money Changer Tirtiris`, 'money_changers', () =>
          deleteRow('money_changers', mc.id, userId, activeService),
        );
      }
    } catch (err) {
      setManageError(err instanceof Error ? err.message : 'Tirtirista sarriflaha way fashilantay.');
    } finally {
      setManageBusy(null);
    }
  };

  const handleAddExchangeAmount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (manageBusy || !isAdmin) return;
    setManageError(null);

    const cleanDigits = stripToDigits(newExchangeAmount.trim());
    const amount = Number(cleanDigits);
    if (!cleanDigits || !Number.isFinite(amount) || amount <= 0) {
      setManageError('Fadlan geli qaddar tiro ah oo ka weyn 0.');
      return;
    }

    setManageBusy('add_ex_amount');
    try {
      await insertGlobalRow('exchange_amounts', { amount }, userId, activeService);
      await queryClient.invalidateQueries({ queryKey: ['global_exchange_amounts', activeService] });
      void notifyTspActivity(`${serviceLabel} — Exchange Amount`, 'Xogta waa la kaydiyey.', 'success');
      setNewExchangeAmount('');
    } catch (err) {
      setManageError(err instanceof Error ? err.message : 'Kaydinta qaddarka way fashilantay.');
    } finally {
      setManageBusy(null);
    }
  };

  const handleDeleteExchangeAmount = async (amt: ExchangeAmount) => {
    if (manageBusy || !isAdmin) return;
    setManageError(null);
    setManageBusy(`del_ex_${amt.id}`);
    try {
      if (amt.source === 'global') {
        await deleteGlobalRow('exchange_amounts', amt.id, activeService);
        await queryClient.invalidateQueries({ queryKey: ['global_exchange_amounts', activeService] });
        void notifyTspActivity(`${serviceLabel} — Exchange Amount`, 'Xogta waa la kaydiyey.', 'success');
      } else {
        await mutateAndNotify(`${serviceLabel} — Exchange Amount Tirtiris`, 'exchange_amounts', () =>
          deleteRow('exchange_amounts', amt.id, userId, activeService),
        );
      }
    } catch (err) {
      setManageError(err instanceof Error ? err.message : 'Tirtirista qaddarka way fashilantay.');
    } finally {
      setManageBusy(null);
    }
  };

  const handleAddCurrency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (manageBusy || !isAdmin) return;
    setManageError(null);

    const code = newCurrencyCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const name = newCurrencyName.trim();
    if (!code || code.length < 2 || !name) {
      setManageError('Fadlan geli Currency Code sax ah (ugu yaraan 2 xaraf) iyo Currency Name.');
      return;
    }

    setManageBusy('add_currency');
    try {
      await insertGlobalRow('currencies', { code, name }, userId, activeService);
      await queryClient.invalidateQueries({ queryKey: ['global_currencies', activeService] });
      void notifyTspActivity(`${serviceLabel} — Currency`, 'Xogta waa la kaydiyey.', 'success');
      setNewCurrencyCode('');
      setNewCurrencyName('');
    } catch (err) {
      setManageError(err instanceof Error ? err.message : 'Kaydinta lacagta way fashilantay.');
    } finally {
      setManageBusy(null);
    }
  };

  const handleDeleteCurrency = async (cur: CurrencyItem) => {
    if (manageBusy || !isAdmin) return;
    setManageError(null);
    setManageBusy(`del_cur_${cur.id}`);
    try {
      if (cur.source === 'global') {
        await deleteGlobalRow('currencies', cur.id, activeService);
        await queryClient.invalidateQueries({ queryKey: ['global_currencies', activeService] });
        void notifyTspActivity(`${serviceLabel} — Currency`, 'Xogta waa la kaydiyey.', 'success');
      } else {
        await mutateAndNotify(`${serviceLabel} — Currency Tirtiris`, 'currencies', () =>
          deleteRow('currencies', cur.id, userId, activeService),
        );
      }
    } catch (err) {
      setManageError(err instanceof Error ? err.message : 'Tirtirista lacagta way fashilantay.');
    } finally {
      setManageBusy(null);
    }
  };

  const handleAddSendMoneyAmount = async (currency: SendMoneyCurrency, amount: number) => {
    if (!isAdmin) return;
    await insertGlobalRow('send_money_amounts', { currency, amount }, userId, activeService);
    await queryClient.invalidateQueries({ queryKey: ['global_send_money_amounts', activeService] });
    void notifyTspActivity(`${serviceLabel} — Send Money Amount`, 'Xogta waa la kaydiyey.', 'success');
  };

  const handleDeleteSendMoneyAmount = async (id: string) => {
    if (!isAdmin) return;
    const target = sendMoneyAmounts.find((x) => x.id === id);
    if (target?.source === 'personal') {
      await mutateAndNotify(`${serviceLabel} — Send Money Amount Tirtiris`, 'send_money_amounts', () =>
        deleteRow('send_money_amounts', id, userId, activeService),
      );
      return;
    }
    await deleteGlobalRow('send_money_amounts', id, activeService);
    await queryClient.invalidateQueries({ queryKey: ['global_send_money_amounts', activeService] });
    void notifyTspActivity(`${serviceLabel} — Send Money Amount`, 'Xogta waa la kaydiyey.', 'success');
  };

  const anyCacheNotice =
    changersQuery.data?.errorMessage ||
    exchangeAmountsQuery.data?.errorMessage ||
    currenciesQuery.data?.errorMessage ||
    sendMoneyAmountsQuery.data?.errorMessage;

  const visibleTabs = useMemo(() => {
    if (isAdmin) {
      return [
        { id: 'admin' as const, label: 'Admin' },
        { id: 'exchange' as const, label: 'Exchange' },
        { id: 'send' as const, label: 'Send Money' },
        { id: 'partners' as const, label: 'Partners' },
        { id: 'updates' as const, label: 'Updates' },
        { id: 'currencies' as const, label: 'Currencies' },
      ];
    }
    return [
      { id: 'exchange' as const, label: 'Exchange' },
      { id: 'send' as const, label: 'Send Money' },
      { id: 'partners' as const, label: 'Partners' },
      { id: 'updates' as const, label: 'Updates' },
      { id: 'help' as const, label: 'Caawimaad' },
    ];
  }, [isAdmin]);

  const handleCheckUpdatesManually = useCallback(async () => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((reg) => reg.update()));
      } catch {
        // Ignore service worker check errors
      }
    }
    await invalidateAllTables();
    if (!hasPendingUpdate) {
      void notifyTspActivity(
        'Hubinta Updates-ka',
        `App-kaagu waa nooca ugu dambeeyey (${formatVersionBadge(appliedVersion)}).`,
        'success',
      );
    }
  }, [appliedVersion, hasPendingUpdate, invalidateAllTables]);

  return (
    <div className="space-y-5">
      {/* Top navigation tabs scoped by role */}
      <nav
        aria-label="Qaybaha dashboard-ka"
        className={`grid gap-1 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-card)] p-1.5 shadow-sm ${
          visibleTabs.length === 6 ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-5'
        }`}
      >
        {visibleTabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              style={active ? serviceTheme.accentButtonStyle : undefined}
              className={`relative flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-[11px] sm:text-xs font-semibold transition whitespace-nowrap ${
                active
                  ? 'text-white shadow-sm'
                  : 'text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)] hover:text-[var(--tsp-text)]'
              }`}
            >
              {tab.id === 'admin' && (
                <ShieldCheck
                  className={`h-5 w-5 ${
                    active ? 'text-white' : 'text-[#063CA4] dark:text-[#12C9F3]'
                  }`}
                />
              )}
              {tab.id === 'exchange' && <TabExchangeIcon active={active} />}
              {tab.id === 'send' && <TabSendMoneyIcon active={active} />}
              {tab.id === 'partners' && <TabPartnersIcon active={active} />}
              {tab.id === 'updates' && (
                <span className="relative inline-flex">
                  <ArrowUpCircle
                    className={`h-5 w-5 ${
                      active
                        ? 'text-white'
                        : hasPendingUpdate
                          ? 'text-amber-500'
                          : 'text-[#063CA4] dark:text-[#12C9F3]'
                    }`}
                  />
                  {hasPendingUpdate && (
                    <span className="absolute -top-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-[#E53935] ring-2 ring-white dark:ring-slate-900" />
                  )}
                </span>
              )}
              {tab.id === 'help' && (
                <span className="relative inline-flex">
                  <Headphones
                    className={`h-5 w-5 ${
                      active ? 'text-white' : 'text-[#063CA4] dark:text-[#12C9F3]'
                    }`}
                  />
                  {mySupportThread?.unread_by_user && (
                    <span className="absolute -top-0.5 -right-1 h-2.5 w-2.5 rounded-full bg-[#E53935] ring-2 ring-white dark:ring-slate-900" />
                  )}
                </span>
              )}
              {tab.id === 'currencies' && <TabCurrenciesIcon active={active} />}
              <span className="truncate max-w-full">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Auto-detected Update Notification Banner */}
      {hasPendingUpdate && activeTab !== 'updates' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <ArrowUpCircle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0">
              <div className="font-extrabold text-[var(--tsp-text)]">
                App-ka Update Garee ({formatVersionBadge(latestRelease.version)})
              </div>
              <div className="text-[var(--tsp-text-muted)] truncate">
                {latestRelease.title}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('updates')}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#063CA4] px-3.5 text-xs font-bold text-white hover:opacity-95 whitespace-nowrap"
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            <span>Update Garee</span>
          </button>
        </div>
      )}

      {/* Offline / Queue banner */}
      {(!isOnline || pendingQueueCount > 0 || anyCacheNotice || syncError) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5 text-[var(--tsp-text)]">
            <WifiOff className="h-4 w-4 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
            <span>
              {syncError ||
                anyCacheNotice ||
                'Xogtaada qaar ayaa sugaysa in la kaydiyo marka internet-ku diyaar noqdo.'}
            </span>
          </div>
          {isOnline && pendingQueueCount > 0 && (
            <button
              type="button"
              onClick={() => void runQueueSync()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#063CA4] px-3 font-semibold text-white whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Kaydi Hadda ({pendingQueueCount})
            </button>
          )}
        </div>
      )}

      {/* ADMIN TAB */}
      {activeTab === 'admin' && isAdmin && user && (
        isSomtel || isSoltelco ? (
          <SomtelAdminPanel
            user={user}
            service={isSoltelco ? 'soltelco' : 'somtel'}
            somtelChangers={globalChangers}
            somtelCurrencies={globalCurrencies}
            somtelExchangeAmounts={globalExchangeAmounts}
            somtelSendAmounts={globalSendAmounts}
            onBack={() => openService('telesom', 'admin')}
            onRefresh={invalidateAllTables}
          />
        ) : (
          <AdminPanel
            user={user}
            globalChangers={globalChangers}
            globalCurrencies={globalCurrencies}
            globalExchangeAmounts={globalExchangeAmounts}
            globalSendAmounts={globalSendAmounts}
            broadcasts={broadcasts}
            systemConfig={systemConfig}
            appUpdates={appUpdates}
            latestRelease={latestRelease}
            onOpenSomtelAdmin={() => openService('somtel', 'admin')}
            onOpenSoltelcoAdmin={() => openService('soltelco', 'admin')}
          />
        )
      )}

      {/* TAB 1: EXCHANGE */}
      {activeTab === 'exchange' && (
        <section className={`tsp-card mx-auto w-full p-5 sm:p-7 ${serviceTheme.cardBorderClass}`}>
          <div className="mb-6 flex flex-col items-center text-center">
            <ServiceBrandBadge service={activeService} size="xl" />
            <span className={`mt-2.5 text-xs font-extrabold tracking-widest ${serviceTheme.accentDarkClass}`}>
              {serviceLabel}
            </span>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight">Money Exchange</h1>
            <p className="mt-1.5 max-w-xs text-sm text-[var(--tsp-text-muted)]">
              Select the money changer, currency and registered amount.
            </p>
          </div>

          <form onSubmit={(e) => void handleExchangeSubmit(e)} className="space-y-4">
            <div>
              <label htmlFor="ex-changer" className="mb-1.5 block text-sm font-bold">
                Money Changer
              </label>
              <select
                id="ex-changer"
                value={selectedChangerDocId}
                onChange={(e) => {
                  setSelectedChangerDocId(e.target.value);
                  setExchangeUssd(null);
                  setExchangeError(null);
                }}
                className="tsp-select"
              >
                <option value="">
                  {changersQuery.isLoading && globalChangersQuery.isLoading
                    ? 'Loading Money Changers...'
                    : 'Select Money Changer'}
                </option>
                {moneyChangers.map((mc) => (
                  <option key={mc.id} value={mc.id}>
                    {mc.name} ({mc.changer_id})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ex-currency" className="mb-1.5 block text-sm font-bold">
                Currency
              </label>
              <select
                id="ex-currency"
                value={selectedExchangeCurrency}
                onChange={(e) => {
                  setSelectedExchangeCurrency(e.target.value);
                  setExchangeUssd(null);
                  setExchangeError(null);
                }}
                className="tsp-select"
              >
                <option value="">
                  {globalCurrenciesQuery.isLoading && currenciesQuery.isLoading
                    ? 'Loading Currencies...'
                    : 'Select Currency'}
                </option>
                {currencies.map((cur) => (
                  <option key={cur.id} value={cur.id}>
                    {cur.code} — {cur.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ex-amount" className="mb-1.5 block text-sm font-bold">
                Amount
              </label>
              <select
                id="ex-amount"
                value={selectedExchangeAmountId}
                onChange={(e) => {
                  setSelectedExchangeAmountId(e.target.value);
                  if (e.target.value) {
                    setExchangeCustomAmount('');
                  }
                  setExchangeUssd(null);
                  setExchangeError(null);
                }}
                className="tsp-select tabular-nums"
              >
                <option value="">
                  {globalExchangeAmountsQuery.isLoading && exchangeAmountsQuery.isLoading
                    ? 'Loading Amounts...'
                    : 'Select Registered Amount'}
                </option>
                {exchangeAmounts.map((amt) => (
                  <option key={amt.id} value={amt.id}>
                    {formatPlainNumber(amt.amount)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ex-custom-amount" className="mb-1.5 block text-sm font-bold">
                Ama Gacanta Ku Geli Lacagta (Custom Amount)
              </label>
              <input
                id="ex-custom-amount"
                type="text"
                inputMode="numeric"
                value={exchangeCustomAmount}
                onChange={(e) => {
                  const digits = stripToDigits(e.target.value);
                  setExchangeCustomAmount(digits);
                  if (digits) {
                    setSelectedExchangeAmountId('');
                  }
                  setExchangeUssd(null);
                  setExchangeError(null);
                }}
                placeholder="Tusaale: 100"
                className="tsp-input tabular-nums"
              />
            </div>

            <div>
              <div className="mb-1.5 block text-sm font-bold">SIM Card</div>
              <button
                type="button"
                onClick={() => {
                  setSimPickerTarget('exchange');
                  setSimPickerOpen(true);
                  void refreshSims();
                }}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 text-sm font-medium hover:bg-[var(--tsp-surface-subtle)]"
              >
                <span className="flex items-center gap-2 truncate">
                  <Smartphone className="h-4 w-4 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
                  <span className="truncate">
                    {simsLoading
                      ? 'SIM-yada waa la akhrinayaa...'
                      : selectedSimLabel ||
                        (androidNative
                          ? 'Dooro SIM-ka sarifka lagu samaynayo'
                          : 'Dooro SIM-ka (Android APK)')}
                  </span>
                </span>
                <span className="text-xs font-semibold text-[#063CA4] dark:text-[#12C9F3] whitespace-nowrap">
                  {androidNative ? 'Beddel' : 'SIM'}
                </span>
              </button>
            </div>

            {exchangeError && (
              <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
                {exchangeError}
              </div>
            )}

            <button
              type="submit"
              style={serviceTheme.accentButtonStyle}
              className="tsp-btn-primary mt-2 w-full px-5 text-sm uppercase"
            >
              EXCHANGE
            </button>
          </form>

          {exchangeUssd && (
            <div className="mt-5 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-4">
              {isAdmin && (
                <>
                  <div className="text-xs text-[var(--tsp-text-muted)]">Generated USSD Code</div>
                  <div className="mt-1 mb-3 font-mono text-lg font-bold tabular-nums break-all">
                    {exchangeUssd}
                  </div>
                </>
              )}
              <button
                type="button"
                onClick={() => void handleRetryExchangeUssd()}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#12A150] px-4 text-sm font-semibold text-white hover:opacity-95"
              >
                <PhoneCall className="h-4 w-4" />
                CALL USSD
              </button>
            </div>
          )}
        </section>
      )}

      {/* TAB 2: SEND MONEY */}
      {activeTab === 'send' && (
        <section className={`tsp-card mx-auto w-full p-5 sm:p-7 ${serviceTheme.cardBorderClass}`}>
          {/* Action buttons on Send Money card: Settings restricted to Admin */}
          <div
            className={`mb-6 grid gap-2 ${
              isAdmin ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
            }`}
          >
            {isAdmin && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-2.5 text-xs font-semibold hover:opacity-90 whitespace-nowrap"
              >
                <Settings className="h-4 w-4 shrink-0" />
                <span>Settings</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSmsChecking()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-2.5 text-xs font-semibold hover:opacity-90 whitespace-nowrap"
            >
              <PhoneCall className="h-4 w-4 shrink-0" />
              <span>SMS Checking</span>
            </button>
            <button
              type="button"
              onClick={() => setBalanceOpen(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-2.5 text-xs font-semibold hover:opacity-90 whitespace-nowrap"
            >
              <Wallet className="h-4 w-4 shrink-0" />
              <span>Hadhaaga Eeg</span>
            </button>
            <button
              type="button"
              onClick={() => setSmsInboxOpen(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-2.5 text-xs font-semibold hover:opacity-90 whitespace-nowrap"
            >
              <MessageSquare className="h-4 w-4 shrink-0" />
              <span>SMS-ka</span>
            </button>
          </div>

          <div className="mb-6 flex flex-col items-center text-center">
            <ServiceBrandBadge service={activeService} size="xl" />
            <span className={`mt-2.5 text-xs font-extrabold tracking-widest ${serviceTheme.accentDarkClass}`}>
              {serviceLabel}
            </span>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight">Send Money</h1>
            <p className="mt-1.5 max-w-xs text-sm text-[var(--tsp-text-muted)]">
              Select currency, enter phone number, then select or enter the amount.
            </p>
          </div>

          <form onSubmit={(e) => void handleSendSubmit(e)} className="space-y-4">
            <div>
              <label htmlFor="send-currency" className="mb-1.5 block text-sm font-bold">
                Currency
              </label>
              <select
                id="send-currency"
                value={sendCurrency}
                onChange={(e) => {
                  const next = e.target.value === 'SLSH' ? 'SLSH' : 'USD';
                  setSendCurrency(next);
                  setSendAmountId('');
                  setSendCustomAmount('');
                  setSendUssd(null);
                  setSendError(null);
                }}
                className="tsp-select"
              >
                <option value="USD">USD</option>
                <option value="SLSH">SLSH</option>
              </select>
            </div>

            <div ref={phoneContainerRef} className="relative">
              <label htmlFor="send-phone" className="mb-1.5 block text-sm font-bold">
                Phone Number
              </label>
              <input
                id="send-phone"
                type="tel"
                inputMode="tel"
                value={sendPhone}
                onFocus={() => setPhoneHistoryOpen(true)}
                onChange={(e) => {
                  setSendPhone(stripPhoneForUssd(e.target.value));
                  setSendUssd(null);
                  setSendError(null);
                  setPhoneHistoryOpen(true);
                }}
                placeholder="0631234567"
                className="tsp-input tabular-nums"
              />

              {phoneHistoryOpen && filteredPhoneHistory.length > 0 && (
                <div className="absolute right-0 left-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-card)] p-1.5 shadow-xl">
                  {filteredPhoneHistory.map((item) => (
                    <div
                      key={item}
                      className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 hover:bg-[var(--tsp-surface-subtle)]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSendPhone(item);
                          setSendUssd(null);
                          setPhoneHistoryOpen(false);
                        }}
                        className="flex-1 py-1 text-left font-mono text-sm tabular-nums"
                      >
                        {item}
                      </button>
                      <button
                        type="button"
                        aria-label={`Tirtir lambarka ${item}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = phoneHistory.filter((p) => p !== item);
                          setPhoneHistory(next);
                          savePhoneHistory(next, userId, activeService);
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--tsp-text-muted)] hover:text-[#E53935]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <label htmlFor="send-amount" className="block text-sm font-bold">
                Amount ({sendCurrency}) — Dooro ama Qor
              </label>
              <select
                id="send-amount"
                value={sendAmountId}
                onChange={(e) => {
                  setSendAmountId(e.target.value);
                  if (e.target.value) {
                    setSendCustomAmount('');
                  }
                  setSendUssd(null);
                  setSendError(null);
                }}
                className="tsp-select tabular-nums"
              >
                <option value="">
                  {globalSendAmountsQuery.isLoading && sendMoneyAmountsQuery.isLoading
                    ? 'Loading Amounts...'
                    : `Dooro ${sendCurrency} Amount`}
                </option>
                {filteredSendAmounts.map((row) => (
                  <option key={row.id} value={row.id}>
                    {formatCurrencyAmount(row.currency, row.amount)}
                  </option>
                ))}
              </select>

              <div>
                <label
                  htmlFor="send-custom-amount"
                  className="mb-1 block text-xs font-semibold text-[var(--tsp-text-muted)]"
                >
                  Ama gacanta ku geli qaddarka ({sendCurrency})
                </label>
                <input
                  id="send-custom-amount"
                  type="text"
                  inputMode="numeric"
                  value={sendCustomAmount}
                  onChange={(e) => {
                    const digits = stripToDigits(e.target.value);
                    setSendCustomAmount(digits);
                    if (digits) {
                      setSendAmountId('');
                    }
                    setSendUssd(null);
                    setSendError(null);
                  }}
                  placeholder={sendCurrency === 'USD' ? 'Tusaale: 15' : 'Tusaale: 25000'}
                  className="tsp-input tabular-nums"
                />
                {sendCustomAmount && Number(sendCustomAmount) > 0 && (
                  <div className="mt-1 text-xs font-semibold text-[#12A150] tabular-nums">
                    Qaddarka la dirayo: {formatCurrencyAmount(sendCurrency, Number(sendCustomAmount))}
                  </div>
                )}
              </div>
            </div>

            <div>
              <div className="mb-1.5 block text-sm font-bold">SIM Card</div>
              <button
                type="button"
                onClick={() => {
                  setSimPickerTarget('send');
                  setSimPickerOpen(true);
                  void refreshSims();
                }}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 text-sm font-medium hover:bg-[var(--tsp-surface-subtle)]"
              >
                <span className="flex items-center gap-2 truncate">
                  <Smartphone className="h-4 w-4 shrink-0 text-[#063CA4] dark:text-[#12C9F3]" />
                  <span className="truncate">
                    {simsLoading
                      ? 'SIM-yada waa la akhrinayaa...'
                      : selectedSimLabel ||
                        (androidNative
                          ? 'Dooro SIM-ka lacagta laga dirayo'
                          : 'Dooro SIM-ka (Android APK)')}
                  </span>
                </span>
                <span className="text-xs font-semibold text-[#063CA4] dark:text-[#12C9F3] whitespace-nowrap">
                  {androidNative ? 'Beddel' : 'SIM'}
                </span>
              </button>
            </div>

            {sendError && (
              <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
                {sendError}
              </div>
            )}

            <button
              type="submit"
              style={serviceTheme.accentButtonStyle}
              className="tsp-btn-primary mt-2 w-full px-5 text-sm uppercase"
            >
              SEND
            </button>
          </form>

          {sendUssd && (
            <div className="mt-5 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-4">
              {isAdmin && (
                <>
                  <div className="text-xs text-[var(--tsp-text-muted)]">Generated USSD Code</div>
                  <div className="mt-1 mb-3 font-mono text-lg font-bold tabular-nums break-all">
                    {sendUssd}
                  </div>
                </>
              )}
              <button
                type="button"
                onClick={() => void handleRetrySendUssd()}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#12A150] px-4 text-sm font-semibold text-white hover:opacity-95"
              >
                <PhoneCall className="h-4 w-4" />
                CALL USSD
              </button>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: PARTNERS (Users can add personal Money Changers & view Admin global changers; Admin adds Global + Exchange Amounts) */}
      {activeTab === 'partners' && (
        <section className="space-y-5">
          {manageError && (
            <div className="rounded-2xl border border-[#E53935]/40 bg-[#E53935]/10 px-4 py-3 text-sm text-[#E53935]">
              {manageError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="tsp-card p-5">
              <h2 className="mb-4 text-lg font-bold">Money Changers</h2>
              <form onSubmit={(e) => void handleAddMoneyChanger(e)} className="space-y-3.5">
                <div>
                  <label htmlFor="mc-id" className="mb-1 block text-sm font-semibold">
                    Money Changer ID
                  </label>
                  <input
                    id="mc-id"
                    type="text"
                    inputMode="numeric"
                    value={newChangerId}
                    onChange={(e) => setNewChangerId(stripToDigits(e.target.value))}
                    placeholder="Tusaale: 123456"
                    className="tsp-input tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="mc-name" className="mb-1 block text-sm font-semibold">
                    Money Changer Name
                  </label>
                  <input
                    id="mc-name"
                    type="text"
                    value={newChangerName}
                    onChange={(e) => setNewChangerName(e.target.value)}
                    placeholder="Magaca sarriflaha"
                    className="tsp-input"
                  />
                </div>
                <button
                  type="submit"
                  disabled={manageBusy !== null}
                  className="tsp-btn-primary w-full px-4 text-sm"
                >
                  {manageBusy === 'add_changer' ? 'Waa la kaydinayaa...' : 'ADD MONEY CHANGER'}
                </button>
              </form>
            </div>

            <div className="tsp-card p-5">
              <h2 className="mb-4 text-lg font-bold">Registered Money Changers</h2>
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {changersQuery.isLoading && globalChangersQuery.isLoading ? (
                  <p className="text-sm text-[var(--tsp-text-muted)]">Waa la soo akhrinayaa...</p>
                ) : moneyChangers.length === 0 ? (
                  <p className="text-sm text-[var(--tsp-text-muted)]">
                    Weli sarrifle lama diiwaangelin.
                  </p>
                ) : (
                  moneyChangers.map((mc) => {
                    const canDelete = isAdmin || mc.source !== 'global';
                    return (
                      <div
                        key={mc.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-sm">{mc.name}</div>
                          <div className="font-mono text-xs text-[var(--tsp-text-muted)] tabular-nums">
                            ID: {mc.changer_id}
                            {mc.source === 'global' ? ' · Admin' : ''}
                          </div>
                        </div>
                        {canDelete && (
                          <button
                            type="button"
                            disabled={manageBusy !== null}
                            onClick={() => void handleDeleteMoneyChanger(mc)}
                            aria-label={`Tirtir ${mc.name}`}
                            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {isAdmin && (
              <>
                <div className="tsp-card p-5">
                  <h2 className="mb-4 text-lg font-bold">Exchange Amounts</h2>
                  <form onSubmit={(e) => void handleAddExchangeAmount(e)} className="space-y-3.5">
                    <div>
                      <label htmlFor="ex-new-amount" className="mb-1 block text-sm font-semibold">
                        Amount
                      </label>
                      <input
                        id="ex-new-amount"
                        type="text"
                        inputMode="numeric"
                        value={newExchangeAmount}
                        onChange={(e) => setNewExchangeAmount(stripToDigits(e.target.value))}
                        placeholder="Tusaale: 100"
                        className="tsp-input tabular-nums"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={manageBusy !== null}
                      className="tsp-btn-primary w-full px-4 text-sm"
                    >
                      {manageBusy === 'add_ex_amount' ? 'Waa la kaydinayaa...' : 'ADD AMOUNT'}
                    </button>
                  </form>
                </div>

                <div className="tsp-card p-5">
                  <h2 className="mb-4 text-lg font-bold">Registered Amounts</h2>
                  <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                    {globalExchangeAmountsQuery.isLoading && exchangeAmountsQuery.isLoading ? (
                      <p className="text-sm text-[var(--tsp-text-muted)]">Waa la soo akhrinayaa...</p>
                    ) : exchangeAmounts.length === 0 ? (
                      <p className="text-sm text-[var(--tsp-text-muted)]">
                        Weli qaddar Exchange ah lama diiwaangelin.
                      </p>
                    ) : (
                      exchangeAmounts.map((amt) => (
                        <div
                          key={amt.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2.5"
                        >
                          <span className="font-semibold tabular-nums">
                            {formatPlainNumber(amt.amount)}
                          </span>
                          <button
                            type="button"
                            disabled={manageBusy !== null}
                            onClick={() => void handleDeleteExchangeAmount(amt)}
                            aria-label={`Tirtir ${amt.amount}`}
                            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* TAB 4: UPDATES */}
      {activeTab === 'updates' && (
        <UpdatesTab
          appliedVersion={appliedVersion}
          latestRelease={latestRelease}
          releases={releasesWithBaseline}
          hasPendingUpdate={hasPendingUpdate}
          onApplyUpdate={applyAppUpdate}
          onCheckUpdates={handleCheckUpdatesManually}
        />
      )}

      {/* TAB 5: HELP & SUPPORT CHAT */}
      {activeTab === 'help' && user && <HelpChatTab user={user} />}

      {/* TAB 6: CURRENCIES (Admin only) */}
      {activeTab === 'currencies' && isAdmin && (
        <section className="space-y-5">
          {manageError && (
            <div className="rounded-2xl border border-[#E53935]/40 bg-[#E53935]/10 px-4 py-3 text-sm text-[#E53935]">
              {manageError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="tsp-card p-5">
              <h2 className="mb-4 text-lg font-bold">Currencies</h2>
              <form onSubmit={(e) => void handleAddCurrency(e)} className="space-y-3.5">
                <div>
                  <label htmlFor="cur-code" className="mb-1 block text-sm font-semibold">
                    Currency Code
                  </label>
                  <input
                    id="cur-code"
                    type="text"
                    value={newCurrencyCode}
                    onChange={(e) =>
                      setNewCurrencyCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    }
                    placeholder="Tusaale: USD ama SLSH"
                    className="tsp-input font-mono uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="cur-name" className="mb-1 block text-sm font-semibold">
                    Currency Name
                  </label>
                  <input
                    id="cur-name"
                    type="text"
                    value={newCurrencyName}
                    onChange={(e) => setNewCurrencyName(e.target.value)}
                    placeholder="Tusaale: US Dollar"
                    className="tsp-input"
                  />
                </div>
                <button
                  type="submit"
                  disabled={manageBusy !== null}
                  className="tsp-btn-primary w-full px-4 text-sm"
                >
                  {manageBusy === 'add_currency' ? 'Waa la kaydinayaa...' : 'ADD CURRENCY'}
                </button>
              </form>
            </div>

            <div className="tsp-card p-5">
              <h2 className="mb-4 text-lg font-bold">Registered Currencies</h2>
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {globalCurrenciesQuery.isLoading && currenciesQuery.isLoading ? (
                  <p className="text-sm text-[var(--tsp-text-muted)]">Waa la soo akhrinayaa...</p>
                ) : currencies.length === 0 ? (
                  <p className="text-sm text-[var(--tsp-text-muted)]">
                    Weli lacag lama diiwaangelin.
                  </p>
                ) : (
                  currencies.map((cur) => (
                    <div
                      key={cur.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-sm font-bold">{cur.code}</div>
                        <div className="truncate text-xs text-[var(--tsp-text-muted)]">
                          {cur.name}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={manageBusy !== null}
                        onClick={() => void handleDeleteCurrency(cur)}
                        aria-label={`Tirtir ${cur.code}`}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Overlays / Modals */}
      <ChangerScanner
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        moneyChangers={moneyChangers}
        onSelectChanger={(changer) => {
          setSelectedChangerDocId(changer.id);
          setExchangeUssd(null);
          setExchangeError(null);
          setActiveTab('exchange');
        }}
      />

      {isAdmin && (
        <SettingsModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          serviceLabel={isSomtel ? 'SOMTEL' : isSoltelco ? 'SOLTELCO' : undefined}
          sendMoneyAmounts={sendMoneyAmounts}
          onAddAmount={handleAddSendMoneyAmount}
          onDeleteAmount={handleDeleteSendMoneyAmount}
        />
      )}

      <BalanceModal
        open={balanceOpen}
        onClose={() => setBalanceOpen(false)}
        service={activeService}
        isAdmin={isAdmin}
        sims={sims}
        selectedSimAccountId={selectedSimAccountId}
        simsLoading={simsLoading}
        simsError={simsError}
        onRefreshSims={refreshSims}
        onSelectSim={(sim) => {
          persistSelectedSimAccountId(sim.accountId);
        }}
      />

      <SmsInboxModal open={smsInboxOpen} onClose={() => setSmsInboxOpen(false)} />

      <SimPickerModal
        open={simPickerOpen}
        onClose={() => setSimPickerOpen(false)}
        sims={sims}
        selectedAccountId={selectedSimAccountId}
        loading={simsLoading}
        error={simsError}
        onRefresh={() => void refreshSims()}
        description={
          simPickerTarget === 'exchange'
            ? 'Dooro SIM-ka dhabta ah ee sarifka lagu samaynayo.'
            : 'Dooro SIM-ka dhabta ah ee lacagta laga dirayo.'
        }
        onSelect={(sim) => {
          persistSelectedSimAccountId(sim.accountId);
          if (simPickerTarget === 'exchange') {
            setExchangeUssd(null);
            setExchangeError(null);
          } else {
            setSendUssd(null);
            setSendError(null);
          }
          setSimPickerOpen(false);
        }}
      />
    </div>
  );
};
