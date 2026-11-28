import { createRoot } from 'react-dom/client';
import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import App from './App.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import './index.css';
import { supabase } from './utils/supabaseClient';
import { isZunoNativeContainer } from './utils/authRedirect';

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);

async function handleNativeAuthUrl(rawUrl: string): Promise<void> {
  if (!supabase) return;
  try {
    const incoming = new URL(rawUrl);
    if (incoming.protocol !== 'zuno:' || incoming.hostname !== 'auth' || incoming.pathname !== '/callback') {
      return;
    }

    const query = new URLSearchParams(incoming.search);
    const hash = new URLSearchParams(incoming.hash.replace(/^#/, ''));
    const code = query.get('code');
    const accessToken = hash.get('access_token') || query.get('access_token');
    const refreshToken = hash.get('refresh_token') || query.get('refresh_token');

    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) throw error;
    } else if (accessToken && refreshToken) {
      const { error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (error) throw error;
    } else {
      const reason = query.get('error_description') || query.get('error');
      if (reason) throw new Error(reason);
      return;
    }

    if (query.get('type') === 'recovery' || hash.get('type') === 'recovery') {
      window.dispatchEvent(new Event('zuno:password-recovery'));
    }
  } catch (error) {
    console.error('ZUNO authentication callback failed:', error);
  }
}

// Capacitor Android callback; handles warm and cold application starts.
if (Capacitor.isNativePlatform()) {
  void NativeApp.addListener('appUrlOpen', ({ url }) => {
    void handleNativeAuthUrl(url);
  });
  void NativeApp.getLaunchUrl().then((launch) => {
    if (launch?.url) void handleNativeAuthUrl(launch.url);
  });
}

// Tauri desktop callback; a single-instance plugin forwards links from a second launch.
if (isZunoNativeContainer() && !Capacitor.isNativePlatform()) {
  void import('@tauri-apps/plugin-deep-link').then(async ({ getCurrent, onOpenUrl }) => {
    const launchUrls = await getCurrent();
    launchUrls?.forEach((url) => void handleNativeAuthUrl(url));
    await onOpenUrl((urls) => urls.forEach((url) => void handleNativeAuthUrl(url)));
  }).catch((error: unknown) => {
    console.error('ZUNO desktop deep-link listener failed:', error);
  });
}

// Browser PWA offline cache is only registered in browser builds.
if (!isZunoNativeContainer() && import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('./sw.js', window.location.href).pathname).catch((error) => {
      console.error('ZUNO service worker registration failed:', error);
    });
  });
}
