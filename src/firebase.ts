import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import committedFirebaseConfig from '../firebase-applet-config.json';

// Environment override (used by the staging/unlive deployment to point at a
// separate Firebase project + database). When no VITE_FIREBASE_* variables
// are set — as in the live production build — the committed config below is
// used unchanged, so production behaviour is identical.
const env = import.meta.env;
const firebaseConfig = {
  ...committedFirebaseConfig,
  ...(env.VITE_FIREBASE_API_KEY ? { apiKey: env.VITE_FIREBASE_API_KEY } : {}),
  ...(env.VITE_FIREBASE_APP_ID ? { appId: env.VITE_FIREBASE_APP_ID } : {}),
  ...(env.VITE_FIREBASE_AUTH_DOMAIN ? { authDomain: env.VITE_FIREBASE_AUTH_DOMAIN } : {}),
  ...(env.VITE_FIREBASE_PROJECT_ID ? { projectId: env.VITE_FIREBASE_PROJECT_ID } : {}),
  ...(env.VITE_FIREBASE_STORAGE_BUCKET
    ? { storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET }
    : {}),
  ...(env.VITE_FIREBASE_MESSAGING_SENDER_ID
    ? { messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID }
    : {}),
  firestoreDatabaseId:
    env.VITE_FIRESTORE_DATABASE_ID || committedFirebaseConfig.firestoreDatabaseId,
};

const app = initializeApp(firebaseConfig);
/** Effective Firebase project id for this build (live vs staging). */
export const deploymentProjectId: string = firebaseConfig.projectId;
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isOfflineError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const code = (error as { code?: string })?.code ?? '';
  if (code === 'unavailable' || code === 'failed-precondition') return true;
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('network error') ||
    msg.includes('unavailable')
  );
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  'auth/popup-closed-by-user': 'Sign-in was cancelled before completing.',
  'auth/cancelled-popup-request': 'Another sign-in window is already open.',
  'auth/popup-blocked': 'Sign-in popup was blocked by your browser. Allow popups and try again.',
  'auth/network-request-failed': 'Network error while connecting to Google Sign-In. Check your internet and try again.',
  'auth/too-many-requests': 'Too many sign-in attempts. Please wait a moment and try again.',
  'auth/user-disabled': 'This Google account has been disabled. Contact your administrator.',
  'auth/unauthorized-domain': 'This web address is not authorized for Google Sign-In.',
  'auth/operation-not-supported-in-this-environment': 'Google Sign-In popup is not supported in this browser view.',
  'auth/account-exists-with-different-credential': 'This email uses a different sign-in method.',
  'auth/internal-error': 'Sign-in service encountered a temporary error. Please try again.',
};

function sanitizeTechnicalMessage(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (lower.includes('offline')) {
    return 'You appear to be offline. Check your internet connection and try again.';
  }
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'You do not have permission for this action.';
  }
  if (trimmed.includes('Firebase: Error (') || /\(auth\/[a-z-]+\)/i.test(trimmed)) {
    const codeMatch = trimmed.match(/\((auth\/[a-z0-9-]+)\)/i);
    if (codeMatch && AUTH_ERROR_MESSAGES[codeMatch[1]]) {
      return AUTH_ERROR_MESSAGES[codeMatch[1]];
    }
    const stripped = trimmed
      .replace(/^Firebase:\s*/i, '')
      .replace(/^Error\s*/i, '')
      .replace(/\s*\(auth\/[a-z0-9-]+\)\.?$/i, '')
      .trim();
    return stripped || fallback;
  }
  return trimmed;
}

export function formatFirebaseError(error: unknown, fallback = 'Operation failed. Please try again.'): string {
  if (isOfflineError(error)) {
    return 'You appear to be offline. Check your internet connection and try again.';
  }
  const code = (error as { code?: string })?.code ?? '';
  if (code && AUTH_ERROR_MESSAGES[code]) {
    return AUTH_ERROR_MESSAGES[code];
  }
  if (code === 'permission-denied') {
    return 'You do not have permission for this action or the window has closed.';
  }
  if (error instanceof Error && error.message) {
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed && typeof parsed.error === 'string' && parsed.error) {
        return sanitizeTechnicalMessage(parsed.error, fallback);
      }
    } catch {
      // plain error message
    }
    return sanitizeTechnicalMessage(error.message, fallback);
  }
  return fallback;
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'not-found' || code === 'permission-denied') return true;
    console.error('Firebase connection failed:', error);
    return false;
  }
}

void testConnection();
