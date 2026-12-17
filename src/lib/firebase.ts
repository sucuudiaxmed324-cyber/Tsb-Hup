import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export const REGISTRATION_PAYMENT_RECIPIENT = '51134045';
export const REGISTRATION_PAYMENT_AMOUNT = 4000;
const pendingSignupNames = new Map<string, string>();

export interface UserProfileData {
  uid: string;
  name: string;
  email: string;
  registration_paid: boolean;
  registration_payer_name?: string;
}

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
  path: string | null,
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

export function isPermissionDeniedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('permission-denied') ||
    msg.includes('PERMISSION_DENIED')
  );
}

export function isNetworkOrOfflineError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    (typeof navigator !== 'undefined' && !navigator.onLine) ||
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('failed to get document because the client is offline')
  );
}

export function formatAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err);

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Email-ka ama lambarka sirta ah (password) waa khalad.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Email-kan hore ayaa akoon loogu sameeyey. Fadlan soo gal (Login).';
  }
  if (code === 'auth/weak-password') {
    return 'Password-ku waa inuu ka koobnaadaa ugu yaraan 6 xaraf/tiro.';
  }
  if (code === 'auth/invalid-email') {
    return 'Fadlan geli cinwaan email ah oo sax ah.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password weli lagama shidin Firebase Console (Authentication → Sign-in method → Email/Password → Enable). Waxaad si toos ah ugu gali kartaa "Ku gal Google".';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Daaqadda Google Sign-In waa la xidhay ka hor intaan la dhammaystirin.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Browser-ku wuu xannibay daaqadda Google Sign-In. Fadlan oggolow popups ama isticmaal Email/Password.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Internet-ka ayaan jirin ama lama gaari karo adeegga gelitaanka.';
  }
  return msg || 'Khalad ayaa ka dhacay gelitaanka.';
}

export async function ensureUserProfileDoc(
  user: User,
  fallbackName?: string,
): Promise<UserProfileData> {
  const path = `users/${user.uid}`;
  const emailKey = (user.email || '').trim().toLowerCase();
  const pendingName = emailKey ? pendingSignupNames.get(emailKey) : undefined;
  const resolvedName = (
    fallbackName ||
    pendingName ||
    user.displayName ||
    user.email?.split('@')[0] ||
    'TSP User'
  )
    .trim()
    .slice(0, 100);
  const resolvedEmail = (user.email || 'user@tsp.local').trim().slice(0, 160);

  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        name: resolvedName,
        email: resolvedEmail,
        registration_paid: false,
        created_at: serverTimestamp(),
      });
      return {
        uid: user.uid,
        name: resolvedName,
        email: resolvedEmail,
        registration_paid: false,
      };
    }

    const data = snap.data() as Record<string, unknown>;
    let resolvedSavedName =
      typeof data.name === 'string' && data.name.trim() ? data.name : resolvedName;
    if (fallbackName && fallbackName.trim() && resolvedSavedName !== resolvedName) {
      await updateDoc(ref, { name: resolvedName });
      resolvedSavedName = resolvedName;
    }

    return {
      uid: user.uid,
      name: resolvedSavedName,
      email: typeof data.email === 'string' && data.email.trim() ? data.email : resolvedEmail,
      // Pre-existing legacy accounts without registration_paid field are treated as paid
      registration_paid:
        data.registration_paid === undefined ? true : Boolean(data.registration_paid),
      registration_payer_name:
        typeof data.registration_payer_name === 'string'
          ? data.registration_payer_name
          : undefined,
    };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
    throw error;
  }
}

export async function fetchUserProfile(user: User): Promise<UserProfileData> {
  return ensureUserProfileDoc(user);
}

export async function markRegistrationPaid(uid: string, payerName: string): Promise<void> {
  const path = `users/${uid}`;
  const cleanName = payerName.trim().slice(0, 100) || 'TSP User';
  try {
    await updateDoc(doc(db, 'users', uid), {
      registration_paid: true,
      registration_payer_name: cleanName,
      registration_payment_amount: REGISTRATION_PAYMENT_AMOUNT,
      registration_payment_recipient: REGISTRATION_PAYMENT_RECIPIENT,
      registration_paid_at: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    throw error;
  }
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  await ensureUserProfileDoc(cred.user);
  return cred.user;
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string,
): Promise<User> {
  const cleanName = name.trim();
  const cleanEmail = email.trim();
  if (cleanName && cleanEmail) {
    pendingSignupNames.set(cleanEmail.toLowerCase(), cleanName);
  }
  try {
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    if (cleanName) {
      await updateProfile(cred.user, { displayName: cleanName });
    }
    await ensureUserProfileDoc(cred.user, cleanName);
    return cred.user;
  } finally {
    if (cleanEmail) {
      pendingSignupNames.delete(cleanEmail.toLowerCase());
    }
  }
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  await ensureUserProfileDoc(cred.user);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
