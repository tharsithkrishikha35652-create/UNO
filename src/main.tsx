import React from 'react';
import {createRoot} from 'react-dom/client';
import { SplashScreen } from '@capacitor/splash-screen';
import App from './App.tsx';
import './index.css';

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[CalCredit] Unhandled render error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <main className="min-h-screen flex items-center justify-center bg-[#F7F1E1] text-[#1B1815] dark:bg-[#14110F] dark:text-[#F5EEDC] p-6">
          <section className="max-w-md w-full space-y-4">
            <p className="text-xs font-bold uppercase tracking-widest text-[#E23B22]">
              Something went wrong
            </p>
            <h1 className="text-2xl font-extrabold">Unable to open workspace</h1>
            <p className="text-sm opacity-75 break-words">{this.state.error.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-[#E23B22] px-5 py-3 text-sm font-bold text-white cursor-pointer"
            >
              Reload App
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

// If the launch animation has already played this session, dismiss native splash immediately.
// Otherwise, the native splash screen is dismissed smoothly once LaunchAnimation mounts into DOM.
try {
  if (typeof window !== 'undefined' && window.sessionStorage.getItem('calcredit_launch_played') === 'true') {
    SplashScreen.hide().catch(() => {});
  }
} catch {
  SplashScreen.hide().catch(() => {});
}

// Pre-initialize safe-area insets on mobile Android environments
if (typeof window !== 'undefined') {
  // Prevent context menu (long press callout) on non-editable elements in mobile/webview
  document.addEventListener('contextmenu', (e) => {
    const target = e.target as HTMLElement | null;
    if (target && target.closest('input, textarea, [contenteditable="true"]')) {
      return;
    }
    e.preventDefault();
  });
  try {
    const androidBridge = (window as unknown as {
      AndroidInsets?: {
        getTopInsetDp: () => number;
        getBottomInsetDp: () => number;
      };
    })?.AndroidInsets;

    if (androidBridge) {
      const top = androidBridge.getTopInsetDp();
      const bottom = androidBridge.getBottomInsetDp();
      if (top > 0) {
        document.documentElement.style.setProperty('--safe-area-inset-top', `${top}px`);
      }
      document.documentElement.style.setProperty('--safe-area-inset-bottom', `${bottom}px`);
    } else {
      const isNativeAndroid =
        (window as unknown as { Capacitor?: { getPlatform?: () => string } })?.Capacitor?.getPlatform?.() === 'android';

      if (isNativeAndroid) {
        const currentTop = document.documentElement.style.getPropertyValue('--safe-area-inset-top');
        if (!currentTop || currentTop === '0px' || currentTop.trim() === '') {
          // Default standard Android status bar height in dp (24px) until exact WindowInsets are reported by MainActivity
          document.documentElement.style.setProperty('--safe-area-inset-top', '24px');
        }
        const currentBottom = document.documentElement.style.getPropertyValue('--safe-area-inset-bottom');
        if (!currentBottom || currentBottom.trim() === '') {
          document.documentElement.style.setProperty('--safe-area-inset-bottom', '0px');
        }
      }
    }
  } catch {
    // Non-blocking fallback
  }
}

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>
);
