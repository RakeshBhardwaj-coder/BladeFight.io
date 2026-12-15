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

async function bootstrap() {
  await loadExternalHostingFirebaseConfig();
  const { default: App } = await import('./App.jsx');
  createRoot(document.getElementById('root')!).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}

bootstrap();

