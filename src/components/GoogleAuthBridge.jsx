import { useCallback, useEffect, useRef, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { CheckCircle2, Loader2, ShieldCheck, X } from 'lucide-react';
import { auth, googleProvider } from '../firebase/config.js';
import { mapFirebaseAuthError } from '../firebase/playerSync.js';

function resolveAllowedOpenerOrigin(rawOrigin) {
  if (!rawOrigin || typeof rawOrigin !== 'string') return '';
  try {
    const parsed = new URL(rawOrigin);
    const host = parsed.hostname.toLowerCase();
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return '';
    if (
      isLocalHttp ||
      host.endsWith('.itch.zone') ||
      host.endsWith('.itch.io') ||
      host.endsWith('.hwcdn.net') ||
      host.endsWith('.web.app') ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.run.app')
    ) {
      return parsed.origin;
    }
    return '';
  } catch {
    return '';
  }
}

export default function GoogleAuthBridge() {
  const params = new URLSearchParams(window.location.search);
  const targetOrigin = resolveAllowedOpenerOrigin(params.get('origin') || '');
  const bridgeId = String(params.get('bridgeId') || '').slice(0, 80);

  const [status, setStatus] = useState('ready'); // 'ready' | 'signing_in' | 'done' | 'error'
  const [message, setMessage] = useState('Click below to sign in with your Google account.');
  const attemptedAutoRef = useRef(false);

  const sendResultToOpener = useCallback(
    (payload) => {
      if (!window.opener || !targetOrigin) return false;
      try {
        window.opener.postMessage({ bridgeId, ...payload }, targetOrigin);
        return true;
      } catch {
        return false;
      }
    },
    [bridgeId, targetOrigin]
  );

  const startGooglePopup = useCallback(async () => {
    if (!targetOrigin || !window.opener) {
      setStatus('error');
      setMessage('Could not connect back to the game window. Please close this tab and try again.');
      return;
    }

    setStatus('signing_in');
    setMessage('Opening Google Sign-In...');
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const idToken = cred?.idToken || '';
      const accessToken = cred?.accessToken || '';

      if (!idToken && !accessToken) {
        throw new Error('Google did not return a valid sign-in token.');
      }

      const sent = sendResultToOpener({
        type: 'BF_GOOGLE_AUTH_RESULT',
        ok: true,
        idToken,
        accessToken,
      });

      if (!sent) {
        throw new Error('Could not send sign-in result back to itch.io.');
      }

      setStatus('done');
      setMessage('Signed in! Returning to Blade Fight...');
      window.setTimeout(() => {
        window.close();
      }, 300);
    } catch (err) {
      const code = String(err?.code || '').toLowerCase();
      if (code.includes('popup-blocked')) {
        setStatus('ready');
        setMessage('Tap "Continue with Google" below to complete sign-in.');
        return;
      }
      const friendly = code.startsWith('auth/') ? mapFirebaseAuthError(err) : err?.message || 'Sign-in cancelled.';
      setStatus('error');
      setMessage(friendly);
      sendResultToOpener({
        type: 'BF_GOOGLE_AUTH_RESULT',
        ok: false,
        error: friendly,
      });
    }
  }, [sendResultToOpener, targetOrigin]);

  useEffect(() => {
    const loader = document.getElementById('bf-boot-loader');
    if (loader) {
      loader.classList.add('bf-boot-done');
    }
    if (attemptedAutoRef.current) return;
    attemptedAutoRef.current = true;
    void startGooglePopup();
  }, [startGooglePopup]);

  return (
    <div className="min-h-dvh w-full bg-[#0B0F17] text-[#FFFDF7] flex items-center justify-center p-4">
      <div className="cartoon-panel w-full max-w-sm rounded-3xl p-5 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-[#192844] border-2 border-[#38BDF8]/50 flex items-center justify-center">
          {status === 'done' ? (
            <CheckCircle2 className="w-7 h-7 text-[#34D399]" />
          ) : status === 'signing_in' ? (
            <Loader2 className="w-7 h-7 text-[#38BDF8] animate-spin" />
          ) : (
            <ShieldCheck className="w-7 h-7 text-[#FFD426]" />
          )}
        </div>

        <div className="space-y-1">
          <h1 className="font-display text-xl font-bold comic-stroke-sm">Blade Fight · Google Sign-In</h1>
          <p className="text-xs font-bold text-slate-300 leading-relaxed">{message}</p>
        </div>

        {status !== 'done' && (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={startGooglePopup}
              disabled={status === 'signing_in'}
              className="cartoon-btn-sm w-full py-3 px-4 rounded-2xl bg-[#FFFDF7] hover:bg-slate-100 text-[#101521] text-sm font-display font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
              </svg>
              <span>{status === 'signing_in' ? 'Connecting...' : 'Continue with Google'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.close()}
              className="w-full py-2 rounded-xl bg-[#1F2B44] hover:bg-[#293858] text-slate-300 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel &amp; Close</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
