import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { compareSemver, isValidSemverInput, normalizeSemver } from './app-version';
import { getClientDeviceTelemetry } from './device-info';
import type {
  AdminBroadcast,
  AdminUserRow,
  AppUpdateRelease,
  DirectMessage,
  SystemAppConfig,
} from './tsp-types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export const ADMIN_EMAIL = 'axamedadpifatax@gmail.com';
export const ADMIN_EMAILS = new Set(['axamedadpifatax@gmail.com', 'axmedapdifatax@gmail.com']);
export const ADMIN_PRIMARY_UID = 'NLodc9DaPdNllvY4ETU5SgAQgtk1';
export const REGISTRATION_PAYMENT_RECIPIENT = '51134045';
export const REGISTRATION_PAYMENT_AMOUNT = 4000;

export function isAdminEmail(email?: string | null): boolean {
  return ADMIN_EMAILS.has((email ?? '').trim().toLowerCase());
}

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
  role: 'user' | 'admin';
  is_admin: boolean;
  email_verified: boolean;
  registration_paid: boolean;
  registration_payer_name?: string;
  registration_payment_tx_ref?: string;
  registration_payment_sms?: string;
  is_blocked?: boolean;
  blocked_reason?: string;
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
    return 'Adeegga Email/Password lama darin. Fadlan hubi Firebase Authentication.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Google Sign-In lagama oggola APK-ga. Fadlan isticmaal Email iyo Password.';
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

function toIsoTimestamp(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  if (value && typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return '';
}

function makeDocId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Preflight check so users are warned BEFORE paying 4000 SLSH if Email/Password
 * provider isn't available. Does not create any user.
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

let pendingSignupDisplayName: string | null = null;

export async function ensureUserProfileDoc(
  user: User,
  fallbackName?: string,
): Promise<UserProfileData> {
  const path = `users/${user.uid}`;
  const adminMatch = user.uid === ADMIN_PRIMARY_UID || isAdminEmail(user.email);
  const canBootstrapAdmin =
    user.uid === ADMIN_PRIMARY_UID || (isAdminEmail(user.email) && user.emailVerified);
  const resolvedName = (
    fallbackName ||
    pendingSignupDisplayName ||
    user.displayName ||
    (adminMatch ? 'TSP Admin' : user.email?.split('@')[0]) ||
    'TSP User'
  )
    .trim()
    .slice(0, 100);
  const resolvedEmail = (user.email || 'user@tsp.local').trim().slice(0, 160);
  const telemetry = await getClientDeviceTelemetry();

  try {
    // Check /admins/{uid} first if present or bootstrap when verified Admin logs in
    let hasAdminDoc = false;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      hasAdminDoc = adminSnap.exists();
      if (!hasAdminDoc && canBootstrapAdmin) {
        await setDoc(doc(db, 'admins', user.uid), {
          uid: user.uid,
          email: resolvedEmail,
          name: resolvedName,
          role: 'admin',
          created_at: serverTimestamp(),
        });
        hasAdminDoc = true;
      }
    } catch {
      // Regular users are denied read/create on /admins/{uid}, which is expected
      hasAdminDoc = false;
    }

    const isVerifiedAdmin = hasAdminDoc || canBootstrapAdmin;
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        name: resolvedName,
        email: resolvedEmail,
        role: isVerifiedAdmin ? 'admin' : 'user',
        registration_paid: isVerifiedAdmin,
        device_model: telemetry.device_model,
        device_platform: telemetry.device_platform,
        device_os: telemetry.device_os,
        app_version: telemetry.app_version,
        is_online: true,
        last_seen_at: serverTimestamp(),
        created_at: serverTimestamp(),
      });
      return {
        uid: user.uid,
        name: resolvedName,
        email: resolvedEmail,
        role: isVerifiedAdmin || adminMatch ? 'admin' : 'user',
        is_admin: isVerifiedAdmin || adminMatch,
        email_verified: user.emailVerified,
        registration_paid: isVerifiedAdmin || adminMatch,
      };
    }

    const data = snap.data() as Record<string, unknown>;
    const effectiveAdmin = isVerifiedAdmin || data.role === 'admin' || adminMatch;
    if (isVerifiedAdmin && (!data.registration_paid || data.role !== 'admin')) {
      await updateDoc(ref, {
        role: 'admin',
        registration_paid: true,
        device_model: telemetry.device_model,
        device_platform: telemetry.device_platform,
        device_os: telemetry.device_os,
        app_version: telemetry.app_version,
        is_online: true,
        last_seen_at: serverTimestamp(),
      });
    }

    return {
      uid: user.uid,
      name: typeof data.name === 'string' && data.name.trim() ? data.name : resolvedName,
      email: typeof data.email === 'string' && data.email.trim() ? data.email : resolvedEmail,
      role: effectiveAdmin ? 'admin' : 'user',
      is_admin: effectiveAdmin,
      email_verified: user.emailVerified,
      registration_paid: effectiveAdmin
        ? true
        : data.registration_paid === undefined
          ? true
          : Boolean(data.registration_paid),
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
      is_blocked: effectiveAdmin ? false : Boolean(data.is_blocked),
      blocked_reason:
        typeof data.blocked_reason === 'string' ? data.blocked_reason : undefined,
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

function sanitizeRegistrationFee(fee?: number): number {
  if (typeof fee !== 'number' || !Number.isFinite(fee)) {
    return REGISTRATION_PAYMENT_AMOUNT;
  }
  const rounded = Math.round(fee);
  if (rounded < 1 || rounded > 10_000_000) {
    return REGISTRATION_PAYMENT_AMOUNT;
  }
  return rounded;
}

export async function markRegistrationPaid(
  uid: string,
  payerName: string,
  proof: RegistrationPaymentProof,
  feeAmount: number = REGISTRATION_PAYMENT_AMOUNT,
): Promise<void> {
  const path = `users/${uid}`;
  const cleanName = payerName.trim().slice(0, 100) || 'TSP User';
  const cleanSms = proof.smsBody.trim().slice(0, 600);
  const cleanTxRef = proof.txRef?.trim().slice(0, 64);
  const cleanFee = sanitizeRegistrationFee(feeAmount);
  try {
    await updateDoc(doc(db, 'users', uid), {
      registration_paid: true,
      registration_payer_name: cleanName,
      registration_payment_amount: cleanFee,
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
 * Called ONLY after the registration payment SMS has been verified.
 * Creates the Firebase Auth user and saves the paid profile + device info + SMS proof to Firestore.
 */
export async function completeSignupWithVerifiedPayment(
  draft: PendingSignupDraft,
  payerName: string,
  proof: RegistrationPaymentProof,
  feeAmount: number = REGISTRATION_PAYMENT_AMOUNT,
): Promise<{ user: User; profile: UserProfileData }> {
  const cleanName = (payerName || draft.name).trim().slice(0, 100) || 'TSP User';
  const cleanEmail = draft.email.trim().slice(0, 160);
  const cleanSms = proof.smsBody.trim().slice(0, 600);
  const cleanTxRef = proof.txRef?.trim().slice(0, 64);
  const cleanFee = sanitizeRegistrationFee(feeAmount);
  const telemetry = await getClientDeviceTelemetry();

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
        role: 'user',
        registration_paid: true,
        registration_payer_name: cleanName,
        registration_payment_amount: cleanFee,
        registration_payment_recipient: REGISTRATION_PAYMENT_RECIPIENT,
        registration_payment_sms: cleanSms,
        ...(cleanTxRef ? { registration_payment_tx_ref: cleanTxRef } : {}),
        registration_paid_at: serverTimestamp(),
        device_model: telemetry.device_model,
        device_platform: telemetry.device_platform,
        device_os: telemetry.device_os,
        app_version: telemetry.app_version,
        is_online: true,
        last_seen_at: serverTimestamp(),
        created_at: serverTimestamp(),
      });
    } else {
      const existingData = snap.data() as Record<string, unknown>;
      if (!existingData.registration_paid) {
        await markRegistrationPaid(user.uid, cleanName, proof, cleanFee);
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
      role: 'user',
      is_admin: false,
      email_verified: user.emailVerified,
      registration_paid: true,
      registration_payer_name: cleanName,
      registration_payment_sms: cleanSms,
      registration_payment_tx_ref: cleanTxRef,
    },
  };
}

export async function registerUnpaidUser(
  name: string,
  email: string,
  password: string,
): Promise<{ user: User; profile: UserProfileData }> {
  const cleanName = name.trim().slice(0, 100) || 'TSP User';
  const cleanEmail = email.trim().slice(0, 160);
  pendingSignupDisplayName = cleanName;
  try {
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    try {
      await updateProfile(cred.user, { displayName: cleanName });
    } catch {
      // Non-fatal if displayName update fails
    }
    const profile = await ensureUserProfileDoc(cred.user, cleanName);
    return { user: cred.user, profile };
  } finally {
    pendingSignupDisplayName = null;
  }
}

export async function reportDevicePresence(uid: string, isOnline: boolean): Promise<void> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return;
  try {
    const telemetry = await getClientDeviceTelemetry();
    await updateDoc(doc(db, 'users', uid), {
      device_model: telemetry.device_model,
      device_platform: telemetry.device_platform,
      device_os: telemetry.device_os,
      app_version: telemetry.app_version,
      is_online: isOnline,
      last_seen_at: serverTimestamp(),
    });
  } catch {
    // Presence heartbeat is best-effort and must never interrupt active transactions
  }
}

export function subscribeAllUsersForAdmin(
  onData: (rows: AdminUserRow[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const q = query(collection(db, 'users'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const rows: AdminUserRow[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          uid: String(data.uid ?? d.id),
          name: String(data.name ?? 'TSP User'),
          email: String(data.email ?? ''),
          role: data.role === 'admin' ? 'admin' : 'user',
          registration_paid:
            data.registration_paid === undefined ? true : Boolean(data.registration_paid),
          registration_payer_name:
            typeof data.registration_payer_name === 'string'
              ? data.registration_payer_name
              : undefined,
          registration_payment_amount:
            typeof data.registration_payment_amount === 'number'
              ? data.registration_payment_amount
              : undefined,
          registration_payment_tx_ref:
            typeof data.registration_payment_tx_ref === 'string'
              ? data.registration_payment_tx_ref
              : undefined,
          registration_paid_at: data.registration_paid_at
            ? toIsoTimestamp(data.registration_paid_at)
            : undefined,
          is_blocked: Boolean(data.is_blocked),
          blocked_reason:
            typeof data.blocked_reason === 'string' ? data.blocked_reason : undefined,
          device_model:
            typeof data.device_model === 'string' ? data.device_model : 'Unknown device',
          device_platform:
            typeof data.device_platform === 'string' ? data.device_platform : 'unknown',
          device_os: typeof data.device_os === 'string' ? data.device_os : '',
          app_version: typeof data.app_version === 'string' ? data.app_version : '',
          is_online: Boolean(data.is_online),
          last_seen_at: data.last_seen_at ? toIsoTimestamp(data.last_seen_at) : undefined,
          created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
        };
      });

      rows.sort((a, b) => (b.last_seen_at || b.created_at).localeCompare(a.last_seen_at || a.created_at));
      onData(rows);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(error, OperationType.LIST, 'users');
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
        return;
      }
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

export function subscribeOwnUserProfile(
  user: User,
  onProfile: (profile: Partial<UserProfileData>) => void,
): () => void {
  const adminMatch = user.uid === ADMIN_PRIMARY_UID || isAdminEmail(user.email);
  return onSnapshot(
    doc(db, 'users', user.uid),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      const effectiveAdmin = data.role === 'admin' || adminMatch;
      onProfile({
        role: effectiveAdmin ? 'admin' : 'user',
        is_admin: effectiveAdmin,
        registration_paid: effectiveAdmin
          ? true
          : data.registration_paid === undefined
            ? true
            : Boolean(data.registration_paid),
        is_blocked: effectiveAdmin ? false : Boolean(data.is_blocked),
        blocked_reason:
          typeof data.blocked_reason === 'string' ? data.blocked_reason : undefined,
      });
    },
    () => {
      // Ignore transient listener errors while offline
    },
  );
}

export async function adminSetUserBlocked(
  targetUid: string,
  blocked: boolean,
  reason?: string,
): Promise<void> {
  if (!targetUid || targetUid === auth.currentUser?.uid) {
    throw new Error('Ma xidhi kartid akoonkaaga Admin-ka.');
  }
  const path = `users/${targetUid}`;
  const cleanReason = (reason ?? '').trim().slice(0, 240);
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      is_blocked: blocked,
      ...(blocked && cleanReason ? { blocked_reason: cleanReason } : {}),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    throw error;
  }
}

export async function adminApproveUserPayment(
  targetUid: string,
  payerName?: string,
  feeAmount: number = REGISTRATION_PAYMENT_AMOUNT,
): Promise<void> {
  if (!targetUid) return;
  const path = `users/${targetUid}`;
  const cleanName = (payerName ?? '').trim().slice(0, 100) || 'Admin Approved';
  const cleanFee = sanitizeRegistrationFee(feeAmount);
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      registration_paid: true,
      registration_payer_name: cleanName,
      registration_payment_amount: cleanFee,
      registration_payment_recipient: REGISTRATION_PAYMENT_RECIPIENT,
      registration_payment_tx_ref: 'ADMIN_APPROVED',
      registration_paid_at: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    throw error;
  }
}

export function subscribeAdminBroadcasts(
  onData: (rows: AdminBroadcast[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const q = query(
    collection(db, 'admin_broadcasts'),
    where('published_by_admin', '==', true),
    limit(25),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: AdminBroadcast[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          title: String(data.title ?? ''),
          body: String(data.body ?? ''),
          sender_uid: String(data.sender_uid ?? ''),
          sender_name: String(data.sender_name ?? 'Admin'),
          created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
        };
      });
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(rows);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(error, OperationType.LIST, 'admin_broadcasts');
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
        return;
      }
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

export async function sendAdminBroadcast(
  title: string,
  body: string,
  sender: { uid: string; name?: string },
): Promise<string> {
  const cleanTitle = title.trim().slice(0, 120);
  const cleanBody = body.trim().slice(0, 1000);
  const cleanSenderName = (sender.name || 'TSP Admin').trim().slice(0, 100);
  if (!cleanTitle || !cleanBody) {
    throw new Error('Fadlan qor cinwaanka (Title) iyo nuxurka fariinta labadaba.');
  }

  const broadcastId = makeDocId('bc');
  try {
    await setDoc(doc(db, 'admin_broadcasts', broadcastId), {
      title: cleanTitle,
      body: cleanBody,
      published_by_admin: true,
      sender_uid: sender.uid,
      sender_name: cleanSenderName,
      created_at: serverTimestamp(),
    });
    return broadcastId;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, `admin_broadcasts/${broadcastId}`);
    }
    throw error;
  }
}

export async function deleteAdminBroadcast(broadcastId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'admin_broadcasts', broadcastId));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.DELETE, `admin_broadcasts/${broadcastId}`);
    }
    throw error;
  }
}

export async function sendDirectUserMessage(
  targetUid: string,
  targetEmail: string | undefined,
  title: string,
  body: string,
  sender: { uid: string; name?: string },
): Promise<string> {
  const cleanTarget = targetUid.trim();
  const cleanTitle = title.trim().slice(0, 120);
  const cleanBody = body.trim().slice(0, 1000);
  const cleanSenderName = (sender.name || 'TSP Admin').trim().slice(0, 100);
  const cleanEmail = (targetEmail || '').trim().slice(0, 160);
  if (!cleanTarget || !cleanTitle || !cleanBody) {
    throw new Error('Fadlan dooro user-ka, qorna cinwaanka iyo nuxurka fariinta.');
  }

  const msgId = makeDocId('dm');
  try {
    await setDoc(doc(db, 'user_direct_messages', msgId), {
      target_uid: cleanTarget,
      ...(cleanEmail.length >= 3 ? { target_email: cleanEmail } : {}),
      title: cleanTitle,
      body: cleanBody,
      sender_uid: sender.uid,
      sender_name: cleanSenderName,
      created_at: serverTimestamp(),
    });
    return msgId;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, `user_direct_messages/${msgId}`);
    }
    throw error;
  }
}

export function subscribeMyDirectMessages(
  uid: string,
  onData: (rows: DirectMessage[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const q = query(
    collection(db, 'user_direct_messages'),
    where('target_uid', '==', uid),
    limit(25),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: DirectMessage[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          target_uid: String(data.target_uid ?? uid),
          target_email: typeof data.target_email === 'string' ? data.target_email : undefined,
          title: String(data.title ?? ''),
          body: String(data.body ?? ''),
          sender_uid: String(data.sender_uid ?? ''),
          sender_name: String(data.sender_name ?? 'Admin'),
          created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
        };
      });
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(rows);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(error, OperationType.LIST, 'user_direct_messages');
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
        return;
      }
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

export function subscribeAllDirectMessagesForAdmin(
  onData: (rows: DirectMessage[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const q = query(collection(db, 'user_direct_messages'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const rows: DirectMessage[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          target_uid: String(data.target_uid ?? ''),
          target_email: typeof data.target_email === 'string' ? data.target_email : undefined,
          title: String(data.title ?? ''),
          body: String(data.body ?? ''),
          sender_uid: String(data.sender_uid ?? ''),
          sender_name: String(data.sender_name ?? 'Admin'),
          created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
        };
      });
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(rows);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(error, OperationType.LIST, 'user_direct_messages');
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
        return;
      }
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

export async function deleteDirectUserMessage(msgId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'user_direct_messages', msgId));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.DELETE, `user_direct_messages/${msgId}`);
    }
    throw error;
  }
}

export const DEFAULT_MAINTENANCE_MESSAGE =
  'App-ka waxaa ku socda dayactir iyo hagaajin kooban. Fadlan dib u soo noqo daqiiqado kadib.';

export function subscribeSystemConfig(
  onData: (cfg: SystemAppConfig) => void,
): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'system'),
    (snap) => {
      if (!snap.exists()) {
        onData({
          maintenance_mode: false,
          maintenance_message: DEFAULT_MAINTENANCE_MESSAGE,
          registration_fee_slsh: REGISTRATION_PAYMENT_AMOUNT,
        });
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      const rawFee = data.registration_fee_slsh;
      const resolvedFee =
        typeof rawFee === 'number' && Number.isFinite(rawFee) && rawFee >= 1 && rawFee <= 10_000_000
          ? Math.round(rawFee)
          : REGISTRATION_PAYMENT_AMOUNT;
      onData({
        maintenance_mode: Boolean(data.maintenance_mode),
        maintenance_message:
          typeof data.maintenance_message === 'string' && data.maintenance_message.trim()
            ? data.maintenance_message
            : DEFAULT_MAINTENANCE_MESSAGE,
        registration_fee_slsh: resolvedFee,
        updated_by: typeof data.updated_by === 'string' ? data.updated_by : undefined,
        updated_at: data.updated_at ? toIsoTimestamp(data.updated_at) : undefined,
      });
    },
    () => {
      // Do not crash on offline startup before config doc exists
      onData({
        maintenance_mode: false,
        maintenance_message: DEFAULT_MAINTENANCE_MESSAGE,
        registration_fee_slsh: REGISTRATION_PAYMENT_AMOUNT,
      });
    },
  );
}

export async function setMaintenanceMode(
  enabled: boolean,
  message: string,
  adminUid: string,
  registrationFeeSlsh: number = REGISTRATION_PAYMENT_AMOUNT,
): Promise<void> {
  const cleanMessage = message.trim().slice(0, 500) || DEFAULT_MAINTENANCE_MESSAGE;
  const cleanFee = sanitizeRegistrationFee(registrationFeeSlsh);
  try {
    await setDoc(doc(db, 'app_config', 'system'), {
      config_key: 'system',
      maintenance_mode: enabled,
      maintenance_message: cleanMessage,
      registration_fee_slsh: cleanFee,
      updated_by: adminUid,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, 'app_config/system');
    }
    throw error;
  }
}

export async function setRegistrationFeeSlsh(
  feeSlsh: number,
  currentConfig: SystemAppConfig,
  adminUid: string,
): Promise<number> {
  const rounded = Math.round(feeSlsh);
  if (!Number.isFinite(feeSlsh) || rounded < 1 || rounded > 10_000_000) {
    throw new Error('Fadlan geli qaddar lacag ah oo u dhexeeya 1 ilaa 10,000,000 SLSH.');
  }
  const cleanMessage =
    (currentConfig.maintenance_message || '').trim().slice(0, 500) ||
    DEFAULT_MAINTENANCE_MESSAGE;
  try {
    await setDoc(doc(db, 'app_config', 'system'), {
      config_key: 'system',
      maintenance_mode: Boolean(currentConfig.maintenance_mode),
      maintenance_message: cleanMessage,
      registration_fee_slsh: rounded,
      updated_by: adminUid,
      updated_at: serverTimestamp(),
    });
    return rounded;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, 'app_config/system');
    }
    throw error;
  }
}

export function subscribeAppUpdates(
  onData: (rows: AppUpdateRelease[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const q = query(
    collection(db, 'app_updates'),
    where('published_by_admin', '==', true),
    limit(30),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: AppUpdateRelease[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          version: normalizeSemver(typeof data.version === 'string' ? data.version : '1.0.0'),
          title: String(data.title ?? ''),
          notes: String(data.notes ?? ''),
          download_url:
            typeof data.download_url === 'string' && data.download_url.trim()
              ? data.download_url.trim()
              : undefined,
          is_mandatory: Boolean(data.is_mandatory),
          created_by: String(data.created_by ?? ''),
          created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
        };
      });

      rows.sort((a, b) => {
        const verCmp = compareSemver(b.version, a.version);
        if (verCmp !== 0) return verCmp;
        return b.created_at.localeCompare(a.created_at);
      });
      onData(rows);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(error, OperationType.LIST, 'app_updates');
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
        return;
      }
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

function validateAppUpdatePayload(input: {
  version: string;
  title: string;
  notes: string;
  download_url?: string;
  is_mandatory: boolean;
}) {
  const rawVersion = input.version.trim().replace(/^v/i, '');
  if (!isValidSemverInput(rawVersion)) {
    throw new Error('Fadlan geli number-ka nooca oo sax ah (tusaale: 2.5.0).');
  }
  const cleanVersion = normalizeSemver(rawVersion);
  const cleanTitle = input.title.trim().slice(0, 120);
  const cleanNotes = input.notes.trim().slice(0, 1500);
  if (!cleanTitle || !cleanNotes) {
    throw new Error('Fadlan qor cinwaanka update-ka iyo faahfaahinta waxyaabaha cusub.');
  }

  const rawUrl = (input.download_url || '').trim().slice(0, 500);
  if (rawUrl && (!/^https?:\/\/.+/i.test(rawUrl) || rawUrl.length < 8)) {
    throw new Error('Link-ga soo dejinta APK waa inuu ku bilaabmaa https:// ama http://');
  }

  return {
    version: cleanVersion,
    title: cleanTitle,
    notes: cleanNotes,
    download_url: rawUrl || undefined,
    is_mandatory: Boolean(input.is_mandatory),
  };
}

export async function publishAppUpdate(
  input: {
    version: string;
    title: string;
    notes: string;
    download_url?: string;
    is_mandatory: boolean;
  },
  adminUid: string,
): Promise<string> {
  const clean = validateAppUpdatePayload(input);
  const updateId = makeDocId('upd');
  try {
    await setDoc(doc(db, 'app_updates', updateId), {
      version: clean.version,
      title: clean.title,
      notes: clean.notes,
      ...(clean.download_url ? { download_url: clean.download_url } : {}),
      is_mandatory: clean.is_mandatory,
      published_by_admin: true,
      created_by: adminUid,
      created_at: serverTimestamp(),
    });
    return updateId;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, `app_updates/${updateId}`);
    }
    throw error;
  }
}

export async function updateAppUpdate(
  updateId: string,
  input: {
    version: string;
    title: string;
    notes: string;
    download_url?: string;
    is_mandatory: boolean;
  },
): Promise<void> {
  const clean = validateAppUpdatePayload(input);
  try {
    await updateDoc(doc(db, 'app_updates', updateId), {
      version: clean.version,
      title: clean.title,
      notes: clean.notes,
      download_url: clean.download_url ? clean.download_url : deleteField(),
      is_mandatory: clean.is_mandatory,
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, `app_updates/${updateId}`);
    }
    throw error;
  }
}

export async function deleteAppUpdate(updateId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'app_updates', updateId));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.DELETE, `app_updates/${updateId}`);
    }
    throw error;
  }
}

export async function sendUpdateReminderToOutdatedUsers(
  targets: Array<{ uid: string; email?: string }>,
  title: string,
  body: string,
  sender: { uid: string; name?: string },
): Promise<number> {
  const cleanTitle = title.trim().slice(0, 120);
  const cleanBody = body.trim().slice(0, 1000);
  const cleanSenderName = (sender.name || 'TSP Admin').trim().slice(0, 100);
  if (!cleanTitle || !cleanBody) {
    throw new Error('Fadlan qor cinwaanka iyo nuxurka fariinta update-ka.');
  }

  const validTargets = targets.filter((t) => Boolean(t.uid && t.uid.trim()));
  if (validTargets.length === 0) {
    return 0;
  }

  const CHUNK_SIZE = 100;
  let sentCount = 0;
  try {
    for (let i = 0; i < validTargets.length; i += CHUNK_SIZE) {
      const slice = validTargets.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const target of slice) {
        const msgId = makeDocId('upd_dm');
        const cleanEmail = (target.email || '').trim().slice(0, 160);
        batch.set(doc(db, 'user_direct_messages', msgId), {
          target_uid: target.uid.trim(),
          ...(cleanEmail.length >= 3 ? { target_email: cleanEmail } : {}),
          title: cleanTitle,
          body: cleanBody,
          sender_uid: sender.uid,
          sender_name: cleanSenderName,
          created_at: serverTimestamp(),
        });
      }
      await batch.commit();
      sentCount += slice.length;
    }
    return sentCount;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, 'user_direct_messages');
    }
    throw error;
  }
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cleanEmail = email.trim();
  const normalized = cleanEmail.toLowerCase();
  try {
    const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
    await ensureUserProfileDoc(cred.user);
    return cred.user;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const isCredentialMiss =
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found';
    if (isCredentialMiss && ADMIN_EMAILS.has(normalized) && normalized !== ADMIN_EMAIL) {
      const cred = await signInWithEmailAndPassword(auth, ADMIN_EMAIL, password);
      await ensureUserProfileDoc(cred.user);
      return cred.user;
    }
    throw err;
  }
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  await ensureUserProfileDoc(cred.user);
  return cred.user;
}

export async function sendAdminPasswordReset(email: string = ADMIN_EMAIL): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function sendAdminVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function signOutUser(): Promise<void> {
  const currentUid = auth.currentUser?.uid;
  if (currentUid) {
    await reportDevicePresence(currentUid, false);
  }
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
