import { createRoot } from 'react-dom/client';
import appletFirebaseConfig from '../firebase-applet-config.json';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import './index.css';

async function loadExternalHostingFirebaseConfig() {
  if (typeof window === 'undefined') return;
  try {
    const host = String(window.location?.hostname || '').toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1') return;
    if (/(^|\.)(run\.app|itch\.io|itch\.zone|hwcdn\.net)$/i.test(host)) return;

    const appletProjectId = String(appletFirebaseConfig?.projectId || '').toLowerCase();
    if (
      appletProjectId &&
      (host === `${appletProjectId}.web.app` || host === `${appletProjectId}.firebaseapp.com`)
    ) {
      return;
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? window.setTimeout(() => controller.abort(), 2200) : null;
    try {
      const res = await fetch('/__/firebase/init.json', {
        cache: 'no-store',
        signal: controller?.signal,
      });
      if (!res.ok) return;
      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) return;
      const cfg = await res.json();
      if (cfg && typeof cfg === 'object' && cfg.apiKey && cfg.projectId) {
        (window as Window & { __FIREBASE_HOSTING_CONFIG__?: Record<string, unknown> }).__FIREBASE_HOSTING_CONFIG__ = cfg;
      }
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    }
  } catch {
    // Fall back to bundled firebase-applet-config.json
  }
}

async function importAppWithRetry() {
  try {
    return await import('./App.jsx');
  } catch (firstErr) {
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    try {
      return await import('./App.jsx');
    } catch {
      throw firstErr;
    }
  }
}

async function bootstrap() {
  await loadExternalHostingFirebaseConfig();
  const rootEl = document.getElementById('root')!;
  const root = createRoot(rootEl);

  const searchParams = new URLSearchParams(window.location.search);
  if (searchParams.get('authBridge') === 'google') {
    const { default: GoogleAuthBridge } = await import('./components/GoogleAuthBridge.jsx');
    root.render(
      <ErrorBoundary>
        <GoogleAuthBridge />
      </ErrorBoundary>
    );
    return;
  }

  try {
    const { default: App } = await importAppWithRetry();
    root.render(
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    );
  } catch (err) {
    const loader = document.getElementById('bf-boot-loader');
    if (loader) {
      loader.classList.add('bf-boot-done');
    }
    const msg = err instanceof Error ? err.message : 'Failed to load game modules.';
    root.render(
      <div className="min-h-dvh w-full bg-[#0B0F17] text-[#FFFDF7] flex items-center justify-center p-4">
        <div className="cartoon-panel max-w-md w-full rounded-3xl p-6 text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-[#FFD426]">Connection Interrupted</h1>
          <p className="text-xs font-bold text-slate-300 break-words">{msg}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="cartoon-btn arcade-play-btn px-6 py-2.5 rounded-2xl cursor-pointer"
          >
            <span className="relative z-10 arcade-play-text text-sm">Reload Game</span>
          </button>
        </div>
      </div>
    );
  }
}

bootstrap();
