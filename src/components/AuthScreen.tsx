import React, { useState } from 'react';
import { Eye, EyeOff, Loader2, LogIn, UserPlus } from 'lucide-react';
import {
  checkEmailPasswordEnabled,
  formatAuthError,
  isAdminEmail,
  registerUnpaidUser,
  signInWithEmail,
  signInWithGoogle,
  type PendingSignupDraft,
} from '../lib/firebase';
import { isAndroidNative } from '../lib/ussd-native';
import { TspLogo } from './TspLogo';

export const LoadingSplashScreen: React.FC = () => {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--tsp-bg)] px-6 text-center text-[var(--tsp-text)]">
      <div className="flex flex-col items-center">
        <div className="relative">
          <TspLogo size="xl" />
        </div>
        <h1 className="mt-5 text-2xl font-extrabold tracking-tight">TSP</h1>
        <p className="mt-1 text-sm text-[var(--tsp-text-muted)]">Exchange System</p>

        <div className="mt-7 flex items-center gap-2.5 text-sm font-semibold text-[#063CA4] dark:text-[#12C9F3]">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Waa la furayaa...</span>
        </div>
      </div>
    </div>
  );
};

interface AuthScreenProps {
  initialDraft?: PendingSignupDraft | null;
  onStartSignupPayment: (draft: PendingSignupDraft) => void;
  onAdminSignedIn?: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialDraft,
  onStartSignupPayment,
  onAdminSignedIn,
}) => {
  const androidNative = isAndroidNative();
  const [mode, setMode] = useState<'login' | 'signup'>(initialDraft ? 'signup' : 'login');
  const [name, setName] = useState(initialDraft?.name ?? '');
  const [email, setEmail] = useState(initialDraft?.email ?? '');
  const [password, setPassword] = useState(initialDraft?.password ?? '');
  const [confirmPassword, setConfirmPassword] = useState(initialDraft?.password ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const switchMode = (nextMode: 'login' | 'signup') => {
    setMode(nextMode);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMsg('Fadlan geli Email iyo Password.');
      return;
    }

    if (mode === 'signup') {
      if (!name.trim()) {
        setErrorMsg('Fadlan geli magacaaga oo buuxa.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setErrorMsg('Fadlan geli cinwaan email ah oo sax ah.');
        return;
      }
      if (password.length < 6) {
        setErrorMsg('Password-ku waa inuu ahaadaa ugu yaraan 6 xaraf/tiro.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Labada password isma laha.');
        return;
      }

      setBusy(true);
      try {
        const check = await checkEmailPasswordEnabled();
        if (!check.enabled) {
          setErrorMsg(check.message || 'Adeegga Email/Password lama darin.');
          return;
        }
        await registerUnpaidUser(name.trim(), cleanEmail, password);
      } catch (err) {
        setErrorMsg(formatAuthError(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    try {
      await signInWithEmail(cleanEmail, password);
      if (isAdminEmail(cleanEmail)) {
        onAdminSignedIn?.();
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (busy) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const signedInUser = await signInWithGoogle();
      if (isAdminEmail(signedInUser.email)) {
        onAdminSignedIn?.();
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-md flex-col justify-center py-4 sm:py-8">
      <section className="tsp-card w-full p-5 sm:p-7">
        <div className="mb-6 flex flex-col items-center text-center">
          <TspLogo size="xl" />
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">
            {mode === 'login' ? 'Soo Gal (Login)' : 'Samee Akoon Cusub'}
          </h1>
          <p className="mt-1.5 max-w-xs text-sm text-[var(--tsp-text-muted)]">
            {mode === 'login'
              ? 'Geli email-kaaga iyo password-ka si aad u furto TSP Exchange System.'
              : 'Buuxi xogta hoose si akoonkaagu u furmo, kadibna bixi khidmada diiwaangelinta.'}
          </p>
        </div>

        {/* Popup Google Sign-In only works on Web browsers, not Capacitor APK */}
        {!androidNative && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGoogleSignIn()}
              className="mb-4 flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] px-4 text-sm font-semibold text-[var(--tsp-text)] hover:bg-[var(--tsp-surface-subtle)] disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>Ku gal Google</span>
            </button>

            <div className="mb-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-[var(--tsp-border)]" />
              <span className="text-xs text-[var(--tsp-text-muted)]">ama isticmaal Email</span>
              <div className="h-px flex-1 bg-[var(--tsp-border)]" />
            </div>
          </>
        )}

        {/* Mode switch tabs */}
        <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] p-1">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-bold transition ${
              mode === 'login'
                ? 'tsp-tab-active'
                : 'text-[var(--tsp-text-muted)] hover:text-[var(--tsp-text)]'
            }`}
          >
            <LogIn className="h-4 w-4" />
            <span>Login</span>
          </button>
          <button
            type="button"
            onClick={() => switchMode('signup')}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-bold transition ${
              mode === 'signup'
                ? 'tsp-tab-active'
                : 'text-[var(--tsp-text-muted)] hover:text-[var(--tsp-text)]'
            }`}
          >
            <UserPlus className="h-4 w-4" />
            <span>Create Account</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="mb-1.5 block text-sm font-bold">
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Magacaaga oo buuxa"
                className="tsp-input"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1.5 block text-sm font-bold">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="tsp-input"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1.5 block text-sm font-bold">
              Password
            </label>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signup' ? 'Ugu yaraan 6 xaraf' : 'Geli password-kaaga'}
                className="tsp-input pr-12"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Qari password-ka' : 'Muuji password-ka'}
                className="absolute top-1/2 right-2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl text-[var(--tsp-text-muted)] hover:bg-[var(--tsp-surface-subtle)]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-confirm" className="mb-1.5 block text-sm font-bold">
                Confirm Password
              </label>
              <input
                id="auth-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ku celi password-ka"
                className="tsp-input"
              />
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3.5 py-2.5 text-sm text-[#E53935]">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="tsp-btn-primary flex w-full items-center justify-center gap-2 px-5 text-sm uppercase"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{mode === 'login' ? 'LOGIN' : 'CREATE ACCOUNT'}</span>
          </button>
        </form>

        <div className="mt-5 text-center text-xs text-[var(--tsp-text-muted)]">
          {mode === 'login' ? (
            <>
              Akoon ma lihid?{' '}
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className="font-bold text-[#063CA4] hover:underline dark:text-[#12C9F3]"
              >
                Samee akoon cusub
              </button>
            </>
          ) : (
            <>
              Akoon horay ma u lahayd?{' '}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-bold text-[#063CA4] hover:underline dark:text-[#12C9F3]"
              >
                Soo gal
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
};
