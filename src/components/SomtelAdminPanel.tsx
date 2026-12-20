import React, { useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowLeftRight,
  Coins,
  FileSpreadsheet,
  Loader2,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
  Users,
  Wallet,
} from 'lucide-react';
import {
  parseChangersExcelFile,
  type ExcelChangerParseResult,
} from '../lib/excel-changers';
import {
  batchInsertGlobalChangers,
  deleteGlobalRow,
  formatCurrencyAmount,
  formatPlainNumber,
  insertGlobalRow,
  stripToDigits,
} from '../lib/tsp-offline';
import { notifyTspActivity } from '../lib/tsp-notifications';
import type {
  CurrencyItem,
  ExchangeAmount,
  MoneyChanger,
  SendMoneyAmount,
  SendMoneyCurrency,
  TspTableName,
} from '../lib/tsp-types';

interface SomtelAdminPanelProps {
  user: User;
  service?: 'somtel' | 'soltelco';
  somtelChangers: MoneyChanger[];
  somtelCurrencies: CurrencyItem[];
  somtelExchangeAmounts: ExchangeAmount[];
  somtelSendAmounts: SendMoneyAmount[];
  onBack: () => void;
  onRefresh?: () => Promise<void>;
}

const SomtelFlameBadge: React.FC = () => (
  <svg viewBox="0 0 64 64" className="h-7 w-7 shrink-0" fill="none" aria-hidden="true">
    <path
      d="M36 8 C35 20, 17 24, 16 38 C16 42, 18 46, 20 48 C20 38, 32 32, 38 22 C41 17, 40 11, 36 8 Z"
      fill="#FFE000"
    />
    <path
      d="M45 20 C44 30, 26 36, 24 49 C23 53, 24 55, 25 57 C30 50, 44 44, 48 33 C50 28, 49 23, 45 20 Z"
      fill="#FFD000"
    />
  </svg>
);

const SoltelcoBoltBadge: React.FC = () => (
  <svg viewBox="0 0 64 64" className="h-6 w-6 shrink-0" fill="none" aria-hidden="true">
    <path
      d="M39 7 L19 35 H31 L25 57 L47 28 H34 L39 7 Z"
      fill="#FFFFFF"
      stroke="#FFFFFF"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  </svg>
);

export const SomtelAdminPanel: React.FC<SomtelAdminPanelProps> = ({
  user,
  service = 'somtel',
  somtelChangers,
  somtelCurrencies,
  somtelExchangeAmounts,
  somtelSendAmounts,
  onBack,
  onRefresh,
}) => {
  const isSoltelco = service === 'soltelco';
  const label = isSoltelco ? 'SOLTELCO' : 'SOMTEL';
  const otherServicesNote = isSoltelco
    ? 'Boggan wuxuu si buuxda uga madax-bannaan yahay Telesom iyo Somtel — wax xog ah lama wadaago. Sarriflayaasha iyo lacagaha halkan lagu daro waxay ka soo muuqanayaan SOLTELCO oo keliya.'
    : 'Boggan wuxuu si buuxda uga madax-bannaan yahay Telesom — wax xog ah lama wadaago. Sarriflayaasha iyo lacagaha halkan lagu daro waxay ka soo muuqanayaan SOMTEL oo keliya.';
  const exchangeHint = isSoltelco
    ? 'SLSH: *577*ID*Amount# · USD: *477*ID*Amount#'
    : 'SLSH: *119*ID*Amount# · USD: *109*ID*Amount#';
  const sendUsdHint = isSoltelco ? '*660*Number*Amount#' : '*110*Number*Amount#';
  const sendSlshHint = '*770*Number*Amount#';
  const balanceUsdHint = isSoltelco ? '*666#' : '*111#';
  const balanceSlshHint = isSoltelco ? '*777#' : '*111#';
  const [changerIdInput, setChangerIdInput] = useState('');
  const [changerNameInput, setChangerNameInput] = useState('');
  const [changerSearch, setChangerSearch] = useState('');
  const [currencyCodeInput, setCurrencyCodeInput] = useState('');
  const [currencyNameInput, setCurrencyNameInput] = useState('');
  const [exchangeAmountInput, setExchangeAmountInput] = useState('');
  const [sendCurrencyInput, setSendCurrencyInput] = useState<SendMoneyCurrency>('USD');
  const [sendAmountInput, setSendAmountInput] = useState('');

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Excel import state for Somtel money changers
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const [excelParsing, setExcelParsing] = useState(false);
  const [excelPreview, setExcelPreview] = useState<ExcelChangerParseResult | null>(null);
  const [excelSkipExisting, setExcelSkipExisting] = useState(true);
  const [excelImporting, setExcelImporting] = useState(false);

  const filteredChangers = useMemo(() => {
    const q = changerSearch.trim().toLowerCase();
    if (!q) return somtelChangers;
    return somtelChangers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.changer_id.toLowerCase().includes(q),
    );
  }, [somtelChangers, changerSearch]);

  const existingChangerIdSet = useMemo(
    () => new Set(somtelChangers.map((c) => c.changer_id)),
    [somtelChangers],
  );

  const excelImportCount = useMemo(() => {
    if (!excelPreview) return 0;
    return excelSkipExisting ? excelPreview.newItemsCount : excelPreview.items.length;
  }, [excelPreview, excelSkipExisting]);

  const handleAddChanger = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyKey) return;
    setErrorMsg(null);
    const cleanId = stripToDigits(changerIdInput.trim());
    const cleanName = changerNameInput.trim();
    if (!cleanId || !cleanName) {
      setErrorMsg(`Fadlan geli ID-ga Sarriflaha iyo Magaca Sarriflaha ${label}.`);
      return;
    }

    setBusyKey('add_changer');
    try {
      await insertGlobalRow(
        'money_changers',
        { changer_id: cleanId, name: cleanName },
        user.uid,
        service,
      );
      setChangerIdInput('');
      setChangerNameInput('');
      await onRefresh?.();
      void notifyTspActivity(
        `${label} — Sarrifle Cusub`,
        `${cleanName} (${cleanId}) waa lagu daray adeegga ${label}.`,
        'success',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : `Kaydinta sarriflaha ${label} way fashilantay.`,
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setExcelPreview(null);
    setExcelParsing(true);
    try {
      const parsed = await parseChangersExcelFile(file, existingChangerIdSet);
      setExcelPreview(parsed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Akhrinta faylka Excel way fashilantay.');
    } finally {
      setExcelParsing(false);
    }
  };

  const handleConfirmExcelImport = async () => {
    if (!excelPreview || excelImporting) return;
    const toInsert = excelSkipExisting
      ? excelPreview.items.filter((i) => !i.alreadyExists)
      : excelPreview.items;
    if (toInsert.length === 0) {
      setErrorMsg('Ma jiro sarrifle cusub oo lagu daro.');
      return;
    }
    setErrorMsg(null);
    setExcelImporting(true);
    try {
      const res = await batchInsertGlobalChangers(
        toInsert.map((i) => ({ changer_id: i.changer_id, name: i.name })),
        user.uid,
        service,
      );
      setExcelPreview(null);
      await onRefresh?.();
      void notifyTspActivity(
        `${label} — Excel Import`,
        `${res.inserted} sarrifle ayaa si guul leh loogu daray ${label}.`,
        'success',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Soo gelinta Excel way fashilantay.');
    } finally {
      setExcelImporting(false);
    }
  };

  const handleAddExchangeAmount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyKey) return;
    setErrorMsg(null);
    const digits = stripToDigits(exchangeAmountInput.trim());
    const amount = Number(digits);
    if (!digits || !Number.isFinite(amount) || amount <= 0) {
      setErrorMsg(`Fadlan geli qaddar Sarif ${label} ah oo ka weyn 0.`);
      return;
    }
    setBusyKey('add_ex_amt');
    try {
      await insertGlobalRow('exchange_amounts', { amount }, user.uid, service);
      setExchangeAmountInput('');
      await onRefresh?.();
      void notifyTspActivity(
        `${label} — Qaddar Sarif`,
        `${formatPlainNumber(amount)} waa lagu daray adeegga ${label}.`,
        'success',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Kaydinta qaddarka way fashilantay.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddCurrency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyKey) return;
    setErrorMsg(null);
    const code = currencyCodeInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const name = currencyNameInput.trim();
    if (code.length < 2 || !name) {
      setErrorMsg('Fadlan geli Currency Code (ugu yaraan 2 xaraf) iyo Magaca Lacagta.');
      return;
    }
    setBusyKey('add_currency');
    try {
      await insertGlobalRow('currencies', { code, name }, user.uid, service);
      setCurrencyCodeInput('');
      setCurrencyNameInput('');
      await onRefresh?.();
      void notifyTspActivity(
        `${label} — Lacag Cusub`,
        `${code} — ${name} waa lagu daray ${label}.`,
        'success',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Kaydinta lacagta way fashilantay.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddSendAmount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyKey) return;
    setErrorMsg(null);
    const digits = stripToDigits(sendAmountInput.trim());
    const amount = Number(digits);
    if (!digits || !Number.isFinite(amount) || amount <= 0) {
      setErrorMsg(`Fadlan geli qaddar diris (${sendCurrencyInput}) oo ka weyn 0.`);
      return;
    }
    setBusyKey('add_send_amt');
    try {
      await insertGlobalRow(
        'send_money_amounts',
        { currency: sendCurrencyInput, amount },
        user.uid,
        service,
      );
      setSendAmountInput('');
      await onRefresh?.();
      void notifyTspActivity(
        `${label} — Lacag Diris`,
        `${formatCurrencyAmount(sendCurrencyInput, amount)} waa lagu daray ${label}.`,
        'success',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Kaydinta qaddarka dirista way fashilantay.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDelete = async (table: TspTableName, id: string, itemLabel: string) => {
    if (busyKey) return;
    setErrorMsg(null);
    setBusyKey(`del_${table}_${id}`);
    try {
      await deleteGlobalRow(table, id, service);
      await onRefresh?.();
      void notifyTspActivity(
        `${label} — Waa La Tirtiray`,
        `${itemLabel} waa laga saaray ${label}.`,
        'success',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Tirtirista xogta way fashilantay.');
    } finally {
      setBusyKey(null);
    }
  };

  const usdSendRows = somtelSendAmounts.filter((r) => r.currency === 'USD');
  const slshSendRows = somtelSendAmounts.filter((r) => r.currency === 'SLSH');

  return (
    <div className="space-y-5">
      {/* Dedicated Somtel Admin Header with Back to Dashboard Button */}
      <section className="tsp-card overflow-hidden">
        <div
          className="px-5 py-5 text-white"
          style={{
            background: isSoltelco
              ? 'radial-gradient(circle at 80% 15%, rgba(168, 38, 255, 0.85) 0%, rgba(45, 22, 165, 0.94) 52%, #02329E 100%)'
              : 'linear-gradient(135deg, #00219E 0%, #063CA4 60%, #0058D6 100%)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/30 bg-white/15 px-3.5 text-xs font-extrabold text-white backdrop-blur-sm transition hover:bg-white/25 active:scale-95"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Ku noqo Dashboard-ka</span>
            </button>

            <span
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                isSoltelco
                  ? 'border-fuchsia-300/50 bg-fuchsia-400/20 text-white'
                  : 'border-[#FFE000]/40 bg-[#FFE000]/15 text-[#FFE000]'
              }`}
            >
              {isSoltelco ? <SoltelcoBoltBadge /> : <SomtelFlameBadge />}
              <span>Xog Gaar Ah — {label}</span>
            </span>
          </div>

          <div className="mt-4">
            <h1 className="text-2xl font-extrabold tracking-tight">
              Maamulka Adeegga {label}
            </h1>
            <p className="mt-1 text-xs text-white/85">{otherServicesNote}</p>
          </div>
        </div>

        {/* Live KPI counts + USSD codes reference */}
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--tsp-text-muted)]">
                <Users className="h-3.5 w-3.5 text-[#063CA4] dark:text-[#12C9F3]" />
                <span>Sarriflayaal</span>
              </div>
              <div className="mt-1 text-2xl font-black tabular-nums">{somtelChangers.length}</div>
            </div>
            <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--tsp-text-muted)]">
                <ArrowLeftRight className="h-3.5 w-3.5 text-[#12A150]" />
                <span>Sarif Amounts</span>
              </div>
              <div className="mt-1 text-2xl font-black tabular-nums">{somtelExchangeAmounts.length}</div>
            </div>
            <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--tsp-text-muted)]">
                <Coins className="h-3.5 w-3.5 text-amber-500" />
                <span>Lacagaha</span>
              </div>
              <div className="mt-1 text-2xl font-black tabular-nums">{somtelCurrencies.length}</div>
            </div>
            <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--tsp-text-muted)]">
                <Send className="h-3.5 w-3.5 text-[#063CA4] dark:text-[#12C9F3]" />
                <span>Diris Amounts</span>
              </div>
              <div className="mt-1 text-2xl font-black tabular-nums">{somtelSendAmounts.length}</div>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] p-3.5">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold text-[var(--tsp-text-muted)] uppercase tracking-wide">
              <Wallet className="h-3.5 w-3.5" />
              <span>Koodhadhka USSD ee {label} (Admin oo keliya)</span>
            </div>
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-2.5 py-2">
                <div className="text-[var(--tsp-text-muted)]">Exchange (Sarif)</div>
                <div className="font-mono font-bold text-[#063CA4] dark:text-[#12C9F3]">
                  {exchangeHint}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-2.5 py-2">
                <div className="text-[var(--tsp-text-muted)]">
                  {isSoltelco ? 'Hadhaaga (USD / SLSH)' : 'Hadhaaga (USD & SLSH)'}
                </div>
                <div className="font-mono font-bold text-[#063CA4] dark:text-[#12C9F3]">
                  {isSoltelco ? `${balanceUsdHint} / ${balanceSlshHint}` : balanceUsdHint}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-2.5 py-2">
                <div className="text-[var(--tsp-text-muted)]">Send Money (USD)</div>
                <div className="font-mono font-bold text-[#063CA4] dark:text-[#12C9F3]">
                  {sendUsdHint}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-2.5 py-2">
                <div className="text-[var(--tsp-text-muted)]">Send Money (SLSH)</div>
                <div className="font-mono font-bold text-[#063CA4] dark:text-[#12C9F3]">
                  {sendSlshHint}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {errorMsg && (
        <div className="rounded-2xl border border-[#E53935]/40 bg-[#E53935]/10 px-4 py-3 text-sm text-[#E53935]">
          {errorMsg}
        </div>
      )}

      {/* 1. Service Money Changers (Manual + Excel Import) */}
      <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="tsp-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Sarriflayaasha {label}</h2>
              <p className="text-xs text-[var(--tsp-text-muted)]">
                Ku dar sarrifle cusub ama ka soo geli fayl Excel ah.
              </p>
            </div>
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => void handleExcelFileSelected(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={excelParsing || excelImporting}
              onClick={() => excelInputRef.current?.click()}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-[#12A150]/40 bg-[#12A150]/10 px-3 text-xs font-bold text-[#12A150] hover:bg-[#12A150]/20 disabled:opacity-50"
            >
              {excelParsing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5" />
              )}
              <span>Excel</span>
            </button>
          </div>

          {excelPreview && (
            <div className="rounded-xl border border-[#12A150]/40 bg-[#12A150]/10 p-3.5 text-xs space-y-2.5">
              <div className="font-bold text-[var(--tsp-text)]">
                Faylka: {excelPreview.sheetName} — {excelPreview.items.length} sarrifle ayaa la helay
                ({excelPreview.newItemsCount} cusub, {excelPreview.existingCount} hore u jiray).
              </div>
              <label className="flex items-center gap-2 font-medium text-[var(--tsp-text)]">
                <input
                  type="checkbox"
                  checked={excelSkipExisting}
                  onChange={(e) => setExcelSkipExisting(e.target.checked)}
                />
                <span>Ka bood kuwa hore ugu jiray SOMTEL</span>
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={excelImporting || excelImportCount === 0}
                  onClick={() => void handleConfirmExcelImport()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#12A150] px-3 font-bold text-white disabled:opacity-50"
                >
                  {excelImporting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>Soo Geli ({excelImportCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExcelPreview(null)}
                  className="inline-flex min-h-[38px] items-center rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 font-semibold"
                >
                  Iska Daay
                </button>
              </div>
            </div>
          )}

          <form onSubmit={(e) => void handleAddChanger(e)} className="space-y-3">
            <div>
              <label htmlFor="somtel-mc-id" className="mb-1 block text-sm font-semibold">
                Changer ID ({label})
              </label>
              <input
                id="somtel-mc-id"
                type="text"
                inputMode="numeric"
                value={changerIdInput}
                onChange={(e) => setChangerIdInput(stripToDigits(e.target.value))}
                placeholder="Tusaale: 12345"
                className="tsp-input tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="somtel-mc-name" className="mb-1 block text-sm font-semibold">
                Magaca Sarriflaha
              </label>
              <input
                id="somtel-mc-name"
                type="text"
                value={changerNameInput}
                onChange={(e) => setChangerNameInput(e.target.value)}
                placeholder={`Magaca sarriflaha ${label}`}
                className="tsp-input"
              />
            </div>
            <button
              type="submit"
              disabled={busyKey !== null}
              className="tsp-btn-primary inline-flex w-full items-center justify-center gap-2 px-4 text-sm"
            >
              <Plus className="h-4 w-4" />
              <span>
                {busyKey === 'add_changer' ? 'Waa la kaydinayaa...' : `Ku Dar Sarrifle ${label}`}
              </span>
            </button>
          </form>
        </div>

        <div className="tsp-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">
              Liiska Sarriflayaasha ({somtelChangers.length})
            </h2>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--tsp-text-muted)]" />
            <input
              type="text"
              value={changerSearch}
              onChange={(e) => setChangerSearch(e.target.value)}
              placeholder="Raadi magac ama ID..."
              className="tsp-input pl-9 text-sm"
            />
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {filteredChangers.length === 0 ? (
              <p className="py-4 text-center text-sm text-[var(--tsp-text-muted)]">
                Weli sarrifle {label} ah lama diiwaangelin.
              </p>
            ) : (
              filteredChangers.map((mc) => (
                <div
                  key={mc.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{mc.name}</div>
                    <div className="font-mono text-xs text-[var(--tsp-text-muted)] tabular-nums">
                      ID: {mc.changer_id}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleDelete('money_changers', mc.id, mc.name)}
                    aria-label={`Tirtir ${mc.name}`}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* 2. SOMTEL Exchange Amounts & Currencies */}
      <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="tsp-card p-5 space-y-4">
          <div>
            <h2 className="text-lg font-bold">Qaddarrada Sarifka (Exchange)</h2>
            <p className="text-xs text-[var(--tsp-text-muted)]">
              Lacagaha diyaarka u ah sarifka {label} ({exchangeHint}).
            </p>
          </div>
          <form onSubmit={(e) => void handleAddExchangeAmount(e)} className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={exchangeAmountInput}
              onChange={(e) => setExchangeAmountInput(stripToDigits(e.target.value))}
              placeholder="Tusaale: 100"
              className="tsp-input flex-1 tabular-nums"
            />
            <button
              type="submit"
              disabled={busyKey !== null}
              className="tsp-btn-primary px-4 text-sm whitespace-nowrap"
            >
              {busyKey === 'add_ex_amt' ? '...' : 'Ku Dar'}
            </button>
          </form>
          <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {somtelExchangeAmounts.length === 0 ? (
              <p className="text-sm text-[var(--tsp-text-muted)]">
                Weli qaddar sarif {label} ah lama darin.
              </p>
            ) : (
              somtelExchangeAmounts.map((amt) => (
                <div
                  key={amt.id}
                  className="flex items-center justify-between rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2"
                >
                  <span className="font-semibold tabular-nums">
                    {formatPlainNumber(amt.amount)}
                  </span>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() =>
                      void handleDelete(
                        'exchange_amounts',
                        amt.id,
                        formatPlainNumber(amt.amount),
                      )
                    }
                    aria-label={`Tirtir ${amt.amount}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="tsp-card p-5 space-y-4">
          <div>
            <h2 className="text-lg font-bold">Lacagaha {label} (Currencies)</h2>
            <p className="text-xs text-[var(--tsp-text-muted)]">
              Noocyada lacagaha ka soo muuqda qaybta Exchange ee {label}.
            </p>
          </div>
          <form onSubmit={(e) => void handleAddCurrency(e)} className="space-y-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                value={currencyCodeInput}
                onChange={(e) =>
                  setCurrencyCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                }
                placeholder="USD"
                className="tsp-input font-mono uppercase"
              />
              <input
                type="text"
                value={currencyNameInput}
                onChange={(e) => setCurrencyNameInput(e.target.value)}
                placeholder="US Dollar"
                className="tsp-input sm:col-span-2"
              />
            </div>
            <button
              type="submit"
              disabled={busyKey !== null}
              className="tsp-btn-primary w-full px-4 text-sm"
            >
              {busyKey === 'add_currency' ? 'Waa la kaydinayaa...' : `Ku Dar Lacag ${label}`}
            </button>
          </form>
          <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {somtelCurrencies.length === 0 ? (
              <p className="text-sm text-[var(--tsp-text-muted)]">
                Weli lacag {label} ah lama diiwaangelin.
              </p>
            ) : (
              somtelCurrencies.map((cur) => (
                <div
                  key={cur.id}
                  className="flex items-center justify-between rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-sm font-bold">{cur.code}</span>
                    <span className="ml-2 text-xs text-[var(--tsp-text-muted)]">{cur.name}</span>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleDelete('currencies', cur.id, cur.code)}
                    aria-label={`Tirtir ${cur.code}`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* 3. Service Send Money Amounts (USD & SLSH) */}
      <section className="tsp-card p-5 space-y-4">
        <div>
          <h2 className="text-lg font-bold">Qaddarrada Lacag Dirista {label} (Send Money)</h2>
          <p className="text-xs text-[var(--tsp-text-muted)]">
            USD waxaa lagu diraa <span className="font-mono font-bold">{sendUsdHint}</span> ·
            SLSH waxaa lagu diraa <span className="font-mono font-bold">{sendSlshHint}</span>.
          </p>
        </div>

        <form onSubmit={(e) => void handleAddSendAmount(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <select
            value={sendCurrencyInput}
            onChange={(e) => setSendCurrencyInput(e.target.value === 'SLSH' ? 'SLSH' : 'USD')}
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
            placeholder={sendCurrencyInput === 'USD' ? 'Tusaale: 10' : 'Tusaale: 20000'}
            className="tsp-input tabular-nums sm:col-span-2"
          />
          <button
            type="submit"
            disabled={busyKey !== null}
            className="tsp-btn-primary px-4 text-sm whitespace-nowrap"
          >
            {busyKey === 'add_send_amt' ? '...' : 'Ku Dar'}
          </button>
        </form>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <div className="text-sm font-bold">USD ({usdSendRows.length})</div>
            {usdSendRows.length === 0 ? (
              <p className="text-xs text-[var(--tsp-text-muted)]">Weli qaddar USD ah lama darin.</p>
            ) : (
              usdSendRows.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2"
                >
                  <span className="font-semibold tabular-nums">
                    {formatCurrencyAmount('USD', row.amount)}
                  </span>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() =>
                      void handleDelete(
                        'send_money_amounts',
                        row.id,
                        formatCurrencyAmount('USD', row.amount),
                      )
                    }
                    aria-label={`Tirtir ${row.amount} USD`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2">
            <div className="text-sm font-bold">SLSH ({slshSendRows.length})</div>
            {slshSendRows.length === 0 ? (
              <p className="text-xs text-[var(--tsp-text-muted)]">Weli qaddar SLSH ah lama darin.</p>
            ) : (
              slshSendRows.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-3.5 py-2"
                >
                  <span className="font-semibold tabular-nums">
                    {formatCurrencyAmount('SLSH', row.amount)}
                  </span>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() =>
                      void handleDelete(
                        'send_money_amounts',
                        row.id,
                        formatCurrencyAmount('SLSH', row.amount),
                      )
                    }
                    aria-label={`Tirtir ${row.amount} SLSH`}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
