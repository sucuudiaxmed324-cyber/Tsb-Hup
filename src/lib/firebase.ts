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

export interface PendingSignupDraft {
  name: string;
  email: string;
  password: string;
}

export interface RegistrationPaymentProof {
  smsBody: string;
  txRef?: string;
}

export interface UserProfileData {
  uid: string;
  name: string;
  email: string;
  registration_paid: boolean;
  registration_payer_name?: string;
  registration_payment_tx_ref?: string;
  registration_payment_sms?: string;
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
  if (code === 'auth/operation-not-allowed' || msg.includes('PASSWORD_LOGIN_DISABLED')) {
    return 'Adeegga Email/Password weli lagama shidin Firebase Console (Authentication → Sign-in method → Email/Password → Enable → Save). Tani waa hal badhan oo mar keliya laga daarayo Firebase si qof walba isku diiwaangeliyo (maaha in email-ka gacanta lagu geliyo).';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Google Sign-In lagama oggola domain-kan/APK-ga. Fadlan isticmaal Email iyo Password.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Isku dayo badan ayaa la sameeyey. Fadlan sug daqiiqad kadib mar kale isku day.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Daaqadda Google Sign-In waa la xidhay ka hor intaan la dhammaystirin.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Browser-ku wuu xannibay daaqadda Google Sign-In. Fadlan isticmaal Email iyo Password.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Internet-ka ayaan jirin ama lama gaari karo adeegga gelitaanka.';
  }
  return msg || 'Khalad ayaa ka dhacay gelitaanka.';
}

/**
 * Preflight check so users are warned BEFORE paying 4000 SLSH if Email/Password
 * provider hasn't been enabled yet in Firebase Console. Does not create any user.
 */
export async function checkEmailPasswordEnabled(): Promise<{ enabled: boolean; message?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      enabled: false,
      message: 'Internet-ka ayaa maqan. Fadlan hubi khadka internet-ka ka hor diiwaangelinta.',
    };
  }
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'provider-preflight@tsp.invalid',
          password: 'PreflightCheckOnly_123',
          returnSecureToken: false,
        }),
      },
    );
    const data = (await res.json()) as { error?: { message?: string } };
    const errMsg = data?.error?.message || '';
    if (errMsg.includes('PASSWORD_LOGIN_DISABLED') || errMsg.includes('OPERATION_NOT_ALLOWED')) {
      return {
        enabled: false,
        message: formatAuthError({ code: 'auth/operation-not-allowed', message: errMsg }),
      };
    }
    return { enabled: true };
  } catch {
    return { enabled: true };
  }
}

export async function ensureUserProfileDoc(
  user: User,
  fallbackName?: string,
): Promise<UserProfileData> {
  const path = `users/${user.uid}`;
  const resolvedName = (
    fallbackName ||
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
    return {
      uid: user.uid,
      name: typeof data.name === 'string' && data.name.trim() ? data.name : resolvedName,
      email: typeof data.email === 'string' && data.email.trim() ? data.email : resolvedEmail,
      // Pre-existing legacy accounts without registration_paid field are treated as paid
      registration_paid:
        data.registration_paid === undefined ? true : Boolean(data.registration_paid),
      registration_payer_name:
        typeof data.registration_payer_name === 'string'
          ? data.registration_payer_name
          : undefined,
      registration_payment_tx_ref:
        typeof data.registration_payment_tx_ref === 'string'
          ? data.registration_payment_tx_ref
          : undefined,
      registration_payment_sms:
        typeof data.registration_payment_sms === 'string'
          ? data.registration_payment_sms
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

export async function markRegistrationPaid(
  uid: string,
  payerName: string,
  proof: RegistrationPaymentProof,
): Promise<void> {
  const path = `users/${uid}`;
  const cleanName = payerName.trim().slice(0, 100) || 'TSP User';
  const cleanSms = proof.smsBody.trim().slice(0, 600);
  const cleanTxRef = proof.txRef?.trim().slice(0, 64);
  try {
    await updateDoc(doc(db, 'users', uid), {
      registration_paid: true,
      registration_payer_name: cleanName,
      registration_payment_amount: REGISTRATION_PAYMENT_AMOUNT,
      registration_payment_recipient: REGISTRATION_PAYMENT_RECIPIENT,
      registration_payment_sms: cleanSms,
      ...(cleanTxRef ? { registration_payment_tx_ref: cleanTxRef } : {}),
      registration_paid_at: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    throw error;
  }
}

/**
 * Called ONLY after the 4000 SLSH Cabdifaatax Axmed Cismaan (511...) payment SMS has been verified.
 * Creates the Firebase Auth user and saves the paid profile + SMS proof to Firestore atomically.
 */
export async function completeSignupWithVerifiedPayment(
  draft: PendingSignupDraft,
  payerName: string,
  proof: RegistrationPaymentProof,
): Promise<{ user: User; profile: UserProfileData }> {
  const cleanName = (payerName || draft.name).trim().slice(0, 100) || 'TSP User';
  const cleanEmail = draft.email.trim().slice(0, 160);
  const cleanSms = proof.smsBody.trim().slice(0, 600);
  const cleanTxRef = proof.txRef?.trim().slice(0, 64);

  let user: User;
  try {
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, draft.password);
    user = cred.user;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/email-already-in-use') {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, draft.password);
      user = cred.user;
    } else {
      throw err;
    }
  }

  try {
    if (cleanName && user.displayName !== cleanName) {
      await updateProfile(user, { displayName: cleanName });
    }
  } catch {
    // Non-fatal if displayName update fails
  }

  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        name: cleanName,
        email: cleanEmail,
        registration_paid: true,
        registration_payer_name: cleanName,
        registration_payment_amount: REGISTRATION_PAYMENT_AMOUNT,
        registration_payment_recipient: REGISTRATION_PAYMENT_RECIPIENT,
        registration_payment_sms: cleanSms,
        ...(cleanTxRef ? { registration_payment_tx_ref: cleanTxRef } : {}),
        registration_paid_at: serverTimestamp(),
        created_at: serverTimestamp(),
      });
    } else {
      const existingData = snap.data() as Record<string, unknown>;
      if (!existingData.registration_paid) {
        await markRegistrationPaid(user.uid, cleanName, proof);
      }
    }
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
    throw error;
  }

  return {
    user,
    profile: {
      uid: user.uid,
      name: cleanName,
      email: cleanEmail,
      registration_paid: true,
      registration_payer_name: cleanName,
      registration_payment_sms: cleanSms,
      registration_payment_tx_ref: cleanTxRef,
    },
  };
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  await ensureUserProfileDoc(cred.user);
  return cred.user;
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
