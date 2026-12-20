import React, { useState } from 'react';
import {
  ArrowRight,
  Clock,
  Lock,
  LogOut,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import type { TspService } from '../lib/tsp-types';
import { SERVICE_THEMES, ServiceBrandBadge } from './ServiceBrandBadge';

interface TspHubScreenProps {
  userName?: string;
  userEmail?: string;
  isAdmin?: boolean;
  darkMode: boolean;
  serviceStatus?: Record<TspService, boolean>;
  serviceClosedMessage?: string;
  onToggleDarkMode: () => void;
  onOpenTelesom: () => void;
  onOpenSomtel: () => void;
  onOpenSoltelco: () => void;
  onOpenCaawimo: () => void;
  onOpenAdmin?: () => void;
  onSignOut: () => Promise<void> | void;
}

const TelesomMark: React.FC = () => (
  <svg
    viewBox="0 0 110 80"
    className="h-14 w-[76px] shrink-0 sm:h-16 sm:w-[88px]"
    fill="none"
    aria-hidden="true"
  >
    {/* Yellow triangle */}
    <path d="M56 12 L88 68 L22 68 Z" fill="#FFD600" />
    {/* Inner blue triangle accent */}
    <path d="M54 20 L69 49 L35 49 Z" fill="#063CA4" />
    {/* Outer blue orbital swoosh */}
    <path
      d="M12 52 C8 28, 38 6, 74 12 C96 16, 102 36, 86 52 C70 68, 30 74, 12 52 Z"
      stroke="#007BFF"
      strokeWidth="7"
      strokeLinecap="round"
    />
    {/* Crisp yellow inner ring */}
    <path
      d="M28 58 C24 38, 48 18, 76 22 C94 24, 96 42, 82 54"
      stroke="#FFD600"
      strokeWidth="5"
      strokeLinecap="round"
    />
    {/* Bright yellow sun/circle */}
    <circle cx="48" cy="44" r="15" fill="#FFE000" />
  </svg>
);

const SomtelFlameMark: React.FC = () => (
  <svg viewBox="0 0 64 64" className="h-12 w-12 sm:h-14 sm:w-14" fill="none" aria-hidden="true">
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

const SoltelcoBoltMark: React.FC = () => (
  <svg viewBox="0 0 64 64" className="h-12 w-12 sm:h-14 sm:w-14" fill="none" aria-hidden="true">
    <path
      d="M39 7 L19 35 H31 L25 57 L47 28 H34 L39 7 Z"
      fill="#FFFFFF"
      stroke="#FFFFFF"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <circle cx="44" cy="11" r="1.8" fill="#FFFFFF" opacity="0.85" />
    <circle cx="48" cy="16" r="1.4" fill="#FFFFFF" opacity="0.7" />
    <circle cx="41" cy="15" r="1.3" fill="#FFFFFF" opacity="0.75" />
  </svg>
);

const CaawimoFolderClockMark: React.FC = () => (
  <svg
    viewBox="0 0 80 64"
    className="h-12 w-14 shrink-0 sm:h-14 sm:w-16"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M10 16 C10 12.686 12.686 10 16 10 H30 L36 17 H60 C63.314 17 66 19.686 66 23 V31 C61.8 27.6 56.5 26 51 26 C38.3 26 28 36.3 28 49 C28 50.8 28.2 52.5 28.6 54 H16 C12.686 54 10 51.314 10 48 V16 Z"
      fill="#FFFFFF"
    />
    <circle cx="52" cy="44" r="14" stroke="#FFFFFF" strokeWidth="4.5" fill="none" />
    <path
      d="M52 36 V44 L58 47.5"
      stroke="#FFFFFF"
      strokeWidth="4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const TspHubScreen: React.FC<TspHubScreenProps> = ({
  userName,
  userEmail,
  isAdmin,
  darkMode,
  serviceStatus = { telesom: true, somtel: true, soltelco: true },
  serviceClosedMessage = 'Adeeggan waa la soo wadaa. Waan ku shaqaynaynaa si dhakhso ah — fadlan dib u soo noqo dhowaan.',
  onToggleDarkMode,
  onOpenTelesom,
  onOpenSomtel,
  onOpenSoltelco,
  onOpenCaawimo,
  onOpenAdmin,
  onSignOut,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [closedModalService, setClosedModalService] = useState<TspService | null>(null);

  const handleSelectService = (service: TspService, openFn: () => void) => {
    const enabled = serviceStatus[service] !== false;
    if (!enabled && !isAdmin) {
      setClosedModalService(service);
      return;
    }
    openFn();
  };

  const telesomOpen = serviceStatus.telesom !== false;
  const somtelOpen = serviceStatus.somtel !== false;
  const soltelcoOpen = serviceStatus.soltelco !== false;

  return (
    <div
      className="relative flex min-h-dvh w-full flex-col overflow-hidden text-white"
      style={{
        background:
          'radial-gradient(circle at 82% 8%, rgba(28, 125, 255, 0.55) 0%, transparent 45%), radial-gradient(circle at 12% 90%, rgba(0, 118, 255, 0.45) 0%, transparent 50%), linear-gradient(155deg, #00219E 0%, #0038D6 45%, #0046EC 72%, #0028A8 100%)',
      }}
    >
      {/* Subtle diagonal light sweep matching mockup */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 h-80 w-[130%] -rotate-12 bg-gradient-to-b from-white/10 to-transparent blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 -left-24 h-72 w-[130%] -rotate-12 bg-gradient-to-t from-cyan-400/15 to-transparent blur-3xl"
      />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-end px-5 pt-5 pb-1">
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Settings"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white backdrop-blur-sm transition hover:bg-white/20 active:scale-95"
        >
          <Settings className="h-6 w-6" />
        </button>
      </div>

      {/* Main Centered Hub */}
      <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-5 pb-10">
        {/* TSP Logo & Brand */}
        <div className="mb-7 flex flex-col items-center text-center">
          <div
            className="flex h-28 w-28 items-center justify-center rounded-[28px] shadow-[0_16px_40px_rgba(0,14,75,0.45)] sm:h-32 sm:w-32"
            style={{
              background: 'linear-gradient(145deg, #0077FF 0%, #0066F5 55%, #00A8FF 100%)',
            }}
          >
            <span className="text-[42px] font-black tracking-tight text-white select-none sm:text-[48px]">
              TSP
            </span>
          </div>
          <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-white sm:text-[42px]">
            TSP HUp
          </h1>
          <p className="mt-0.5 text-lg font-semibold text-white/95">by TSP</p>
        </div>

        {/* 4 Service Cards */}
        <div className="w-full space-y-4">
          {/* 1. TELESOM — Opens all existing app services */}
          <button
            type="button"
            onClick={() => handleSelectService('telesom', onOpenTelesom)}
            className={`group relative flex w-full items-center gap-3.5 rounded-[22px] border-[3px] px-4 py-4 text-left shadow-[0_12px_28px_rgba(0,10,55,0.35)] backdrop-blur-sm transition duration-150 active:scale-[0.98] sm:px-5 ${
              !telesomOpen && !isAdmin
                ? 'border-white/60 bg-[#02329E]/60 opacity-85 hover:opacity-100'
                : 'border-white bg-[#02329E]/85 hover:bg-[#053DB8]/95'
            }`}
          >
            <TelesomMark />
            <div className="h-14 w-[2.5px] shrink-0 rounded-full bg-white/85" aria-hidden="true" />
            <div className="min-w-0 flex-1 pl-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-2xl font-black tracking-wide text-white sm:text-[27px]">
                  TELESOM
                </span>
                {!telesomOpen && isAdmin && (
                  <span className="text-[11px] font-extrabold text-[#FFE000]">· OFF</span>
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-base font-semibold text-white/90">
                {!telesomOpen && !isAdmin ? (
                  <>
                    <Lock className="h-4 w-4 text-[#FFE000]" />
                    <span className="text-[#FFE000]">Waa la soo wadaa</span>
                  </>
                ) : (
                  <>
                    <span>Apps</span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </>
                )}
              </div>
            </div>
          </button>

          {/* 2 & 3. SOMTEL and SOLTELCO */}
          <div className="grid grid-cols-2 gap-3.5">
            {/* SOMTEL — Opens isolated Somtel service */}
            <button
              type="button"
              onClick={() => handleSelectService('somtel', onOpenSomtel)}
              className={`group relative flex flex-col items-start rounded-[22px] border-[3px] px-4 pt-4 pb-3.5 text-left shadow-[0_12px_28px_rgba(0,10,55,0.32)] backdrop-blur-sm transition duration-150 active:scale-[0.98] ${
                !somtelOpen && !isAdmin
                  ? 'border-white/60 bg-[#02329E]/60 opacity-85 hover:opacity-100'
                  : 'border-white bg-[#02329E]/85 hover:bg-[#053DB8]/95'
              }`}
            >
              {!somtelOpen && isAdmin && (
                <span className="absolute top-2.5 right-3 text-[10px] font-extrabold text-[#FFE000]">
                  OFF
                </span>
              )}
              <div className="mb-1.5 flex w-full justify-center">
                <SomtelFlameMark />
              </div>
              <div className="w-full text-center text-[22px] font-black tracking-wide text-white sm:text-2xl">
                SOMTEL
              </div>
              <div className="mt-1 flex min-h-[34px] w-full items-center justify-center gap-1 text-xs font-semibold leading-tight text-white/95">
                {!somtelOpen && !isAdmin ? (
                  <>
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#FFE000]" />
                    <span className="text-[#FFE000]">Waa la soo wadaa</span>
                  </>
                ) : (
                  <>
                    <span>Apps</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </div>
              <div className="mt-2 h-[3px] w-full rounded-full bg-[#FFE000]" />
            </button>

            {/* SOLTELCO — Opens isolated Soltelco service */}
            <button
              type="button"
              onClick={() => handleSelectService('soltelco', onOpenSoltelco)}
              className={`group relative flex flex-col items-start overflow-hidden rounded-[22px] border-[3px] px-4 pt-4 pb-3.5 text-left shadow-[0_12px_28px_rgba(0,10,55,0.32)] backdrop-blur-sm transition duration-150 active:scale-[0.98] ${
                !soltelcoOpen && !isAdmin
                  ? 'border-white/60 opacity-85 hover:opacity-100'
                  : 'border-white hover:brightness-110'
              }`}
              style={{
                background:
                  'radial-gradient(circle at 50% 24%, rgba(168, 38, 255, 0.85) 0%, rgba(45, 22, 165, 0.92) 55%, #02329E 100%)',
              }}
            >
              {!soltelcoOpen && isAdmin && (
                <span className="absolute top-2.5 right-3 text-[10px] font-extrabold text-[#FFE000]">
                  OFF
                </span>
              )}
              <div className="mb-1.5 flex w-full justify-center">
                <SoltelcoBoltMark />
              </div>
              <div className="w-full text-center text-[20px] font-black tracking-wide text-white sm:text-[22px]">
                SOLTELCO
              </div>
              <div className="mt-1 flex min-h-[34px] w-full items-center justify-center gap-1 text-xs font-semibold leading-tight text-white/95">
                {!soltelcoOpen && !isAdmin ? (
                  <>
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#FFE000]" />
                    <span className="text-[#FFE000]">Waa la soo wadaa</span>
                  </>
                ) : (
                  <>
                    <span>Apps</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </div>
              <div className="mt-2 h-[3px] w-full rounded-full bg-fuchsia-300" />
            </button>
          </div>

          {/* 4. CAAWIMO — Opens Help & Support Chat directly */}
          <button
            type="button"
            onClick={onOpenCaawimo}
            className="group flex w-full flex-col rounded-[22px] border-[3px] border-white bg-[#02329E]/85 px-5 pt-4 pb-3.5 text-left shadow-[0_12px_28px_rgba(0,10,55,0.35)] backdrop-blur-sm transition duration-150 hover:bg-[#053DB8]/95 active:scale-[0.98]"
          >
            <div className="flex w-full items-center justify-center gap-4">
              <CaawimoFolderClockMark />
              <div className="min-w-0">
                <span className="block text-[28px] leading-tight font-black tracking-wide text-white sm:text-[32px]">
                  CAAWIMO
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-white/90 sm:text-sm">
                  <span>Caawimaad &amp; La-xidhiidh</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                </span>
              </div>
            </div>
            <div className="mt-3 h-[3px] w-full rounded-full bg-white/90" />
          </button>
        </div>
      </div>

      {/* Hub Settings Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Settings"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border-2 border-white/30 bg-[#05237A] p-5 text-white shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-extrabold">Settings — TSP HUp</h2>
                {(userName || userEmail) && (
                  <p className="truncate text-xs text-white/75">
                    {userName || ''}
                    {userName && userEmail ? ' · ' : ''}
                    {userEmail || ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Xidh"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/10 hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              {isAdmin && onOpenAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    onOpenAdmin();
                  }}
                  className="flex min-h-[48px] w-full items-center justify-between rounded-2xl border border-white/25 bg-white/10 px-4 text-sm font-bold hover:bg-white/20"
                >
                  <span className="flex items-center gap-2.5">
                    <ShieldCheck className="h-5 w-5 text-[#FFE000]" />
                    <span>Maamulka (Admin Panel)</span>
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onToggleDarkMode}
                className="flex min-h-[48px] w-full items-center justify-between rounded-2xl border border-white/25 bg-white/10 px-4 text-sm font-bold hover:bg-white/20"
              >
                <span className="flex items-center gap-2.5">
                  {darkMode ? (
                    <Sun className="h-5 w-5 text-[#12C9F3]" />
                  ) : (
                    <Moon className="h-5 w-5 text-white" />
                  )}
                  <span>{darkMode ? 'Light Mode (Iftiin)' : 'Dark Mode (Mugdi)'}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  void onSignOut();
                }}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#E53935] px-4 text-sm font-bold text-white hover:bg-[#d32f2f]"
              >
                <LogOut className="h-4 w-4" />
                <span>Ka Bax Akoonka (Sign Out)</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Closed / Coming Soon Service Modal */}
      {closedModalService && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="closed-service-title"
          onClick={() => setClosedModalService(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border-2 border-white/30 bg-[#05237A] p-6 text-center text-white shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center">
              <ServiceBrandBadge service={closedModalService} size="xl" />
            </div>
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#FFE000]">
                <Clock className="h-3.5 w-3.5" />
                <span>Adeeggan Waa Xidhan Yahay</span>
              </div>
              <h2 id="closed-service-title" className="text-xl font-black tracking-tight">
                {SERVICE_THEMES[closedModalService].label} — Waa La Soo Wadaa
              </h2>
              <p className="text-sm leading-relaxed text-white/90 whitespace-pre-wrap break-words">
                {serviceClosedMessage}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setClosedModalService(null)}
              className="flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-white px-5 text-sm font-extrabold uppercase text-[#02329E] shadow-lg transition hover:bg-white/95 active:scale-[0.98]"
            >
              Waa Yahay
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
