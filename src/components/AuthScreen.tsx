import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import {
  GoogleAuthProvider,
  getRedirectResult,
  signInWithCredential,
  signInWithPopup,
} from 'firebase/auth';
import { AlertCircle, Check, LoaderCircle, Search, X } from 'lucide-react';
import { auth } from '../firebase';
import { logSecurityEvent } from '../securityLogger';
import { ThemeToggle, type AppTheme } from './ThemeToggle';
import { motionVariants } from '../motion';
import CalCreditLogo from './CalCreditLogo';
import googleIconPng from '../assets/google-icon.png';
import { Department } from '../types';

interface AuthScreenProps {
  configurationError?: string;
  forceGoogleAccountSelection?: boolean;
  onContinueAsGuest: (department: Department) => void;
  theme: AppTheme;
  onToggleTheme: () => void;
}

type AuthMode = 'login' | 'signup' | 'reset';

export const GOOGLE_REDIRECT_PENDING_KEY = 'calcredit_google_redirect_pending';

export function friendlyAuthError(error: unknown, provider: 'email' | 'google' = 'email', mode?: AuthMode): string {
  // Log full technical details in development for diagnostics
  if (import.meta.env.DEV && error) {
    console.error(`[Firebase Auth Error] [provider=${provider}, mode=${mode || 'unknown'}]:`, error);
  }

  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : '';
  const message = typeof error === 'object' && error !== null && 'message' in error
    ? String(error.message)
    : '';

  // Developer configuration or backend restriction errors - abstract cleanly from students
  const isConfigOrClientRestriction =
    code === 'auth/api-key-not-valid' ||
    code === 'auth/invalid-api-key' ||
    code === 'auth/app-not-authorized' ||
    code === 'auth/operation-not-allowed' ||
    code === '10' ||
    code === '12500' ||
    message.includes('requests-from-this-android-client-application') ||
    message.toLowerCase().includes('developer_error') ||
    message.includes('default_web_client_id') ||
    message.includes('No ID token') ||
    message.includes('google-services') ||
    message.includes('GetCredentialException');

  if (isConfigOrClientRestriction) {
    return provider === 'google'
      ? 'Google sign-in is temporarily unavailable. Please try again in a few moments or continue as a guest.'
      : 'Authentication service is temporarily unavailable. Please try again in a few moments.';
  }

  switch (code) {
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/user-not-found':
      return 'The email or password is incorrect.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      return 'The email or password is incorrect.';
    case 'auth/email-already-in-use':
      return 'An account already exists for this email. Try logging in.';
    case 'auth/weak-password':
      return 'Choose a stronger password with at least 8 characters.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method. Log in with that method first.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in was cancelled. Please try again.';
    case 'auth/unauthorized-domain': {
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
      if (currentHost === 'localhost' || currentHost === '127.0.0.1') {
        return 'Authentication is temporarily unavailable on this address. Please try again in a few moments.';
      }
      return 'Sign-in is not permitted from this address. Please access via the official app domain or localhost.';
    }
    case 'auth/operation-not-supported-in-this-environment':
      return 'Google sign-in is not supported in this browser window. Please open the app in a standard browser.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'A network error occurred. Check your connection and try again.';
    default:
      // Strip any raw Firebase internal errors (e.g. "Firebase: Error (...)")
      if (message && !message.toLowerCase().includes('firebase') && !message.includes('auth/')) {
        return message;
      }
      return 'Authentication service is temporarily unavailable. Please try again in a few moments.';
  }
}

export const GUEST_DEPARTMENT_OPTIONS = [
  {
    id: 'BME' as const,
    title: 'Biomedical Engineering',
  },
  {
    id: 'CIVIL' as const,
    title: 'Civil Engineering',
  },
  {
    id: 'CSE' as const,
    title: 'Computer Science and Engineering',
  },
  {
    id: 'EEE' as const,
    title: 'Electrical and Electronics Engineering',
  },
  {
    id: 'ECE' as const,
    title: 'Electronics and Communication Engineering',
  },
  {
    id: 'VLSI' as const,
    title: 'Electronics Engg. (VLSI Design and Tech)',
  },
  {
    id: 'GEO' as const,
    title: 'Geoinformatics',
  },
  {
    id: 'IE' as const,
    title: 'Industrial Engineering',
  },
  {
    id: 'IT' as const,
    title: 'Information Technology',
  },
  {
    id: 'MFG' as const,
    title: 'Manufacturing Engineering',
  },
  {
    id: 'MSE' as const,
    title: 'Materials Science and Engineering',
  },
  {
    id: 'MECH' as const,
    title: 'Mechanical Engineering',
  },
  {
    id: 'MINING' as const,
    title: 'Mining Engineering',
  },
  {
    id: 'PT' as const,
    title: 'Printing and Packaging Technology',
  },
] as const;

export const AuthScreen: React.FC<AuthScreenProps> = ({
  configurationError,
  forceGoogleAccountSelection = false,
  onContinueAsGuest,
  theme,
  onToggleTheme,
}) => {
  const reduceMotion = useReducedMotion();
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleSlow, setGoogleSlow] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showGuestConfirmation, setShowGuestConfirmation] = useState(false);
  const [showGuestDeptModal, setShowGuestDeptModal] = useState(false);
  const [guestDeptChoice, setGuestDeptChoice] = useState<Department>('CSE');
  const [deptSearch, setDeptSearch] = useState('');

  useEffect(() => {
    if (!showGuestConfirmation && !showGuestDeptModal) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowGuestConfirmation(false);
        setShowGuestDeptModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showGuestConfirmation, showGuestDeptModal]);

  useEffect(() => {
    const authInstance = auth;
    if (!authInstance) return;
    let redirectPending = false;
    try {
      redirectPending =
        window.sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY) === 'true';
    } catch {
      // A regular sign-in can continue when session storage is unavailable.
    }

    void getRedirectResult(authInstance)
      .then((result) => {
        if (!redirectPending) return;
        if (result?.user || authInstance.currentUser) {
          setError('');
          setNotice('Google sign-in complete. Loading your account…');
        } else {
          console.warn('[Auth] Google redirect completed without user. Check authorized domains and provider settings.');
          setError('Google sign-in could not be completed. Please try again.');
        }
      })
      .catch((redirectError) => {
        const code = typeof redirectError === 'object' && redirectError !== null && 'code' in redirectError
          ? String(redirectError.code)
          : '';
        if (redirectPending || (code && code !== 'auth/null-user')) {
          setError(friendlyAuthError(redirectError, 'google'));
        }
      })
      .finally(() => {
        if (!redirectPending) return;
        try {
          window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
        } catch {
          // Ignore storage cleanup failures.
        }
      });
  }, []);

  const handleGoogleSignIn = async () => {
    if (!auth || configurationError || googleBusy) return;
    setGoogleBusy(true);
    setGoogleSlow(false);
    setError('');
    setNotice('');
    const slowTimer = window.setTimeout(() => setGoogleSlow(true), 5000);
    try {
      if (Capacitor.isNativePlatform()) {
        const result = await FirebaseAuthentication.signInWithGoogle();
        const idToken = result.credential?.idToken;
        if (!idToken) {
          throw new Error('No ID token received from native Google Sign-In.');
        }
        const credential = GoogleAuthProvider.credential(idToken, result.credential?.accessToken);
        await signInWithCredential(auth, credential);
        logSecurityEvent('AUTH_LOGIN_SUCCESS', 'info', { provider: 'google', platform: 'native' });
      } else {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await signInWithPopup(auth, provider);
        logSecurityEvent('AUTH_LOGIN_SUCCESS', 'info', { provider: 'google', platform: 'web_popup' });
      }
    } catch (authError) {
      const code = typeof authError === 'object' && authError !== null && 'code' in authError
        ? String(authError.code)
        : '';
      const message = typeof authError === 'object' && authError !== null && 'message' in authError
        ? String(authError.message)
        : '';
      const isCancellation =
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === '12501' ||
        message.toLowerCase().includes('cancel') ||
        message.toLowerCase().includes('12501');

      logSecurityEvent('AUTH_LOGIN_FAILURE', 'warn', {
        provider: 'google',
        code,
        platform: Capacitor.isNativePlatform() ? 'native' : 'web',
      });

      if (isCancellation) {
        setError(
          'Google sign-in ended before it completed. Try again and keep the sign-in window open.'
        );
      } else {
        setError(friendlyAuthError(authError, 'google'));
      }
    } finally {
      window.clearTimeout(slowTimer);
      setGoogleBusy(false);
      setGoogleSlow(false);
    }
  };

  return (
    <main className="min-h-screen bg-transparent text-slate-900 flex items-center justify-center px-4 py-10 pt-[calc(2.5rem+var(--safe-area-top))] pb-[calc(2.5rem+var(--safe-area-bottom))]">
      <motion.section
        className="w-full max-w-md bg-white border border-slate-300 shadow-xl rounded-2xl overflow-hidden"
        variants={reduceMotion ? undefined : motionVariants.dialog}
        initial={reduceMotion ? false : 'initial'}
        animate="animate"
      >
        <div className="bg-[#172554] text-white px-5 py-5 flex items-center justify-between gap-3 sm:px-6">
          <div className="flex min-w-0 flex-col gap-1.5">
            <CalCreditLogo markSize={36} wordHeight={22} theme="dark" />
            <h1 className="text-base font-black sm:text-lg">Academic Marks Calculator</h1>
          </div>
          <ThemeToggle
            theme={theme}
            onToggle={onToggleTheme}
            className="h-10 w-10 shrink-0 border-white/30 bg-white/10 text-white hover:bg-white/20"
          />
        </div>

        <div className="p-6 sm:p-8">
          <h2 className="text-xl font-black text-[#172554]">Log in</h2>
          <p className="text-sm text-slate-600 mt-1">
            Sign in with Google to securely access your saved courses and GPA.
          </p>

          {(configurationError || error) && (
            <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900" role="alert">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{configurationError || error}</span>
            </div>
          )}
          {notice && (
            <p className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-900" role="status">
              {notice}
            </p>
          )}

          {!configurationError && (
            <div className="mt-6">
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={googleBusy || !auth}
                className="w-full inline-flex items-center justify-center gap-3 rounded-xl border border-[#d97757] dark:border-[#e08564] bg-[#d97757] dark:bg-[#e08564] px-4 py-3 text-xs font-bold text-white shadow-xs hover:bg-[#b95f43] dark:hover:bg-[#cf6d4c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d97757] dark:focus-visible:outline-[#e08564] disabled:cursor-wait disabled:opacity-60 cursor-pointer transition-colors"
              >
                {googleBusy ? (
                  <LoaderCircle className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <img
                    src={googleIconPng}
                    alt=""
                    className="h-4 w-4 shrink-0 object-contain"
                    aria-hidden="true"
                  />
                )}
                {googleBusy ? 'Redirecting to Google…' : 'Continue with Google'}
              </button>
              {googleSlow && (
                <p className="mt-2 text-center text-xs text-slate-500" role="status">
                  Google is taking longer than usual. Keep this page open while sign-in continues.
                </p>
              )}
            </div>
          )}

          <div className={`${configurationError ? 'mt-6' : 'mt-4'} flex flex-col items-start gap-3 text-sm`}>
            <button
              type="button"
              onClick={() => setShowGuestConfirmation(true)}
              className="w-full rounded-xl border border-[#172554] bg-white px-4 py-3 text-xs font-bold text-[#172554] hover:bg-slate-50 cursor-pointer transition-colors"
            >
              Continue as guest
            </button>
          </div>
      </div>
      </motion.section>

      {/* Guest Mode Confirmation Modal */}
      <AnimatePresence>
      {showGuestConfirmation && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-confirmation-title"
          aria-describedby="guest-confirmation-description"
          onClick={() => setShowGuestConfirmation(false)}
          variants={reduceMotion ? undefined : motionVariants.backdrop}
          initial={reduceMotion ? { opacity: 1 } : 'initial'}
          animate="animate"
          exit="exit"
        >
          <motion.div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
            variants={reduceMotion ? undefined : motionVariants.dialog}
            initial={reduceMotion ? { opacity: 1 } : 'initial'}
            animate="animate"
            exit="exit"
          >
            <h2 id="guest-confirmation-title" className="text-lg font-black text-[#172554]">
              Continue as a guest?
            </h2>
            <p id="guest-confirmation-description" className="mt-3 text-sm leading-relaxed text-slate-600">
              Guest mode stores the marks you enter temporarily. <strong className="font-bold text-slate-900">They’ll be cleared when you close the app.</strong> For saved progress, <strong className="font-bold text-slate-900">sign in with Google</strong>.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                autoFocus
                onClick={() => setShowGuestConfirmation(false)}
                className="min-w-20 rounded-xl bg-[#172554] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1e3a8a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#172554] transition-colors cursor-pointer"
              >
                No
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowGuestConfirmation(false);
                  setShowGuestDeptModal(true);
                }}
                className="min-w-20 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#172554] transition-colors cursor-pointer"
              >
                Yes
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Guest Department Selection Modal */}
      <AnimatePresence>
      {showGuestDeptModal && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-dept-title"
          onClick={() => setShowGuestDeptModal(false)}
          variants={reduceMotion ? undefined : motionVariants.backdrop}
          initial={reduceMotion ? { opacity: 1 } : 'initial'}
          animate="animate"
          exit="exit"
        >
          <motion.div
            className="w-full max-w-md max-h-[88vh] flex flex-col rounded-2xl border border-slate-300 bg-white p-5 sm:p-6 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            variants={reduceMotion ? undefined : motionVariants.dialog}
            initial={reduceMotion ? { opacity: 1 } : 'initial'}
            animate="animate"
            exit="exit"
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 pb-3 sm:pb-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Guest Access</p>
                <h2 id="guest-dept-title" className="text-lg font-black text-[#172554]">
                  Select your Department
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowGuestDeptModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Quick Search Filter */}
            <div className="relative mt-3 shrink-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                placeholder="Search department…"
                value={deptSearch}
                onChange={(e) => setDeptSearch(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-8 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#172554] focus:outline-none transition-colors"
              />
              {deptSearch && (
                <button
                  type="button"
                  onClick={() => setDeptSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Scrollable Department List with Custom Scrollbar */}
            <div
              className="mt-3 flex-1 overflow-y-auto overscroll-contain pr-1.5 space-y-2 max-h-[46vh] sm:max-h-[50vh] custom-department-scrollbar"
              role="radiogroup"
              aria-labelledby="guest-dept-title"
            >
              {(() => {
                const searchLower = deptSearch.trim().toLowerCase();
                const filtered = GUEST_DEPARTMENT_OPTIONS.filter((opt) =>
                  !searchLower ||
                  opt.title.toLowerCase().includes(searchLower) ||
                  opt.id.toLowerCase().includes(searchLower)
                );
                if (filtered.length === 0) {
                  return (
                    <div className="py-8 text-center text-xs text-slate-500">
                      No departments matching &ldquo;{deptSearch}&rdquo;
                    </div>
                  );
                }
                return filtered.map((opt) => {
                  const isSelected = guestDeptChoice === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => setGuestDeptChoice(opt.id)}
                      className={`flex w-full items-start justify-between rounded-xl border p-3 text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#172554] bg-blue-50/70 shadow-xs'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="pr-2 min-w-0">
                        <span className="text-sm font-bold text-[#172554]">{opt.title}</span>
                      </div>
                      <div
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                          isSelected
                            ? 'border-[#172554] bg-[#172554] text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                        aria-hidden="true"
                      >
                        {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                      </div>
                    </button>
                  );
                });
              })()}
            </div>

            {/* Modal Footer */}
            <div className="mt-4 shrink-0 border-t border-slate-100 pt-3.5 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowGuestDeptModal(false)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowGuestDeptModal(false);
                  onContinueAsGuest(guestDeptChoice);
                }}
                className="rounded-xl bg-[#172554] px-5 py-2 text-xs font-bold text-white hover:bg-[#1e3a8a] transition-colors shadow-xs cursor-pointer"
              >
                Continue as Guest
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </main>
  );
};
