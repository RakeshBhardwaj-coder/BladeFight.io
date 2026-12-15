import { getApps, initializeApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported, logEvent } from 'firebase/analytics';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import appletFirebaseConfig from '../../firebase-applet-config.json';

function resolveFirebaseConfig() {
  const hostingCfg =
    typeof window !== 'undefined' && window.__FIREBASE_HOSTING_CONFIG__ && typeof window.__FIREBASE_HOSTING_CONFIG__ === 'object'
      ? window.__FIREBASE_HOSTING_CONFIG__
      : null;

  const envApiKey = String(import.meta.env?.VITE_FIREBASE_API_KEY || '').trim();
  const envProjectId = String(import.meta.env?.VITE_FIREBASE_PROJECT_ID || '').trim();
  const envDbId = String(import.meta.env?.VITE_FIREBASE_DATABASE_ID || '').trim();

  if (envApiKey && envProjectId) {
    return {
      apiKey: envApiKey,
      authDomain: String(import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN || `${envProjectId}.firebaseapp.com`).trim(),
      projectId: envProjectId,
      storageBucket: String(import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET || `${envProjectId}.firebasestorage.app`).trim(),
      messagingSenderId: String(import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
      appId: String(import.meta.env?.VITE_FIREBASE_APP_ID || '').trim(),
      measurementId: String(import.meta.env?.VITE_FIREBASE_MEASUREMENT_ID || '').trim(),
      firestoreDatabaseId: envDbId || (envProjectId === appletFirebaseConfig.projectId ? appletFirebaseConfig.firestoreDatabaseId : ''),
    };
  }

  if (hostingCfg && hostingCfg.apiKey && hostingCfg.projectId) {
    const sameAsAppletProject = String(hostingCfg.projectId) === String(appletFirebaseConfig.projectId);
    return {
      ...hostingCfg,
      authDomain: hostingCfg.authDomain || `${hostingCfg.projectId}.firebaseapp.com`,
      firestoreDatabaseId:
        envDbId ||
        String(hostingCfg.firestoreDatabaseId || '') ||
        (sameAsAppletProject ? appletFirebaseConfig.firestoreDatabaseId : ''),
    };
  }

  return appletFirebaseConfig;
}

export const firebaseConfig = resolveFirebaseConfig();

export const firebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const db = firebaseConfig.firestoreDatabaseId
  ? getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId)
  : getFirestore(firebaseApp);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let analyticsInstance = null;
let analyticsInitPromise = null;

export function initFirebaseAnalytics() {
  if (analyticsInitPromise) return analyticsInitPromise;
  if (typeof window === 'undefined' || !firebaseConfig.measurementId) {
    return Promise.resolve(null);
  }
  analyticsInitPromise = isAnalyticsSupported()
    .then((supported) => {
      if (!supported) return null;
      analyticsInstance = getAnalytics(firebaseApp);
      return analyticsInstance;
    })
    .catch(() => null);
  return analyticsInitPromise;
}

initFirebaseAnalytics();

export async function trackGameEvent(eventName, params = {}) {
  try {
    const analytics = analyticsInstance || (await initFirebaseAnalytics());
    if (analytics) {
      logEvent(analytics, eventName, params);
    }
  } catch {
    // Ignore analytics errors if blocked by browser extensions
  }
}

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

export function buildFirestoreErrorInfo(error, operationType, path) {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId || null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

export function handleFirestoreError(error, operationType, path) {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  const json = JSON.stringify(errInfo);
  console.error('Firestore Error: ', json);
  throw new Error(json);
}

export function isPermissionDeniedError(err) {
  const msg = String(err?.code || err?.message || '').toLowerCase();
  return msg.includes('permission-denied') || msg.includes('missing or insufficient permissions');
}

export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return { ok: false, offline: true, error: msg };
    }
    return { ok: false, offline: false, error: msg };
  }
}

testConnection();
