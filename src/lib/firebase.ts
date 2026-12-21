import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  fetchSignInMethodsForEmail,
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
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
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
import { normalizeSemver } from './app-version';
import { getClientDeviceTelemetry, type ClientDeviceTelemetry } from './device-info';
import {
  base64ToBlobUrl,
  SUPPORT_VIDEO_CHUNK_CHAR_LEN,
  type PreparedSupportVideo,
} from './support-media';
import type {
  AdminBroadcast,
  AdminUserRow,
  AppUpdateRelease,
  DirectMessage,
  PaymentFailureAttempt,
  PaymentReviewStatus,
  RegistrationVerificationMethod,
  SupportMessage,
  SupportSenderRole,
  SupportThread,
  SystemAppConfig,
  TspService,
  UserDeviceEntry,
} from './tsp-types';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = firebaseConfig.firestoreDatabaseId
  ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
  : getFirestore(app);

export const PRIMARY_ADMIN_UID = 'NLodc9DaPdNllvY4ETU5SgAQgtk1';
export const ADMIN_EMAIL = 'axmedapdifatax@gmail.com';
export const ADMIN_EMAILS = ['axmedapdifatax@gmail.com', 'axamedadpifatax@gmail.com'] as const;

export const REGISTRATION_PAYMENT_RECIPIENT = '51134045';
export const REGISTRATION_PAYMENT_AMOUNT = 4000;
export const DEFAULT_MAINTENANCE_MESSAGE =
  'App-ka waxaa ku socda dayactir iyo hagaajin kooban. Fadlan dib u soo noqo wax yar kadib.';
export const DEFAULT_SERVICE_CLOSED_MESSAGE =
  'Adeeggan waa la soo wadaa. Waan ku shaqaynaynaa si dhakhso ah — fadlan dib u soo noqo dhowaan.';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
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

export function isPermissionDeniedError(error: unknown): boolean {
  if (!error) return false;
  const code = (error as { code?: unknown }).code;
  if (code === 'permission-denied') return true;
  const msg = error instanceof Error ? error.message : String(error);
  return /permission[-_\s]?denied|missing or insufficient permissions/i.test(msg);
}

export function isNetworkOrOfflineError(error: unknown): boolean {
  if (!error) return false;
  const code = (error as { code?: unknown }).code;
  if (code === 'unavailable' || code === 'network-request-failed' || code === 'deadline-exceeded') {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error);
  return /offline|network|failed to fetch|unavailable|connection|timeout/i.test(msg);
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function makeDocId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function toIsoTimestamp(value: unknown): string {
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

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (ADMIN_EMAILS as readonly string[]).includes(normalized);
}

function isPrimaryOrVerifiedAdminUser(user: User | null): boolean {
  if (!user) return false;
  if (user.uid === PRIMARY_ADMIN_UID) return true;
  return isAdminEmail(user.email) && user.emailVerified;
}

export interface PendingSignupDraft {
  name: string;
  email: string;
  password: string;
}

export interface RegistrationPaymentProof {
  smsBody: string;
  txRef?: string;
  payerPhone?: string;
  txDateText?: string;
  verificationMethod?: RegistrationVerificationMethod;
  screenshotDataUrl?: string;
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
  registration_payer_phone?: string;
  registration_payment_amount?: number;
  registration_payment_tx_ref?: string;
  registration_payment_date?: string;
  registration_payment_sms?: string;
  registration_verification_method?: RegistrationVerificationMethod;
  registration_payment_screenshot?: string;
  payment_review_status?: PaymentReviewStatus;
  payment_reviewed_at?: string;
  known_device_ids?: string[];
  is_blocked?: boolean;
  blocked_reason?: string;
}

function parseVerificationMethod(value: unknown): RegistrationVerificationMethod | undefined {
  if (
    value === 'sms' ||
    value === 'screenshot' ||
    value === 'sms_and_screenshot' ||
    value === 'admin_manual'
  ) {
    return value;
  }
  return undefined;
}

function parsePaymentReviewStatus(value: unknown): PaymentReviewStatus | undefined {
  if (value === 'pending' || value === 'verified' || value === 'rejected') {
    return value;
  }
  return undefined;
}

function normalizeScreenshotProofDataUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const base64Idx = trimmed.indexOf(';base64,');
  if (base64Idx === -1 || !trimmed.startsWith('data:image/')) {
    return undefined;
  }
  const header = trimmed.slice(0, base64Idx).toLowerCase().replace(/\s+/g, '');
  const payload = trimmed.slice(base64Idx + 8).replace(/\s+/g, '');
  const clean = `${header};base64,${payload}`;
  if (
    clean.length < 50 ||
    clean.length > 350_000 ||
    !/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(clean)
  ) {
    return undefined;
  }
  return clean;
}

function sanitizeSmsForRules(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 600);
}

function sanitizeTxRef(raw?: string): string | undefined {
  if (!raw) return undefined;
  const clean = raw.trim().replace(/[^A-Za-z0-9\-_]/g, '').slice(0, 64);
  return clean.length >= 1 ? clean : undefined;
}

function sanitizePayerPhone(raw?: string): string | undefined {
  if (!raw) return undefined;
  const clean = raw.trim().replace(/[^0-9+\s()-]/g, '').replace(/\s+/g, ' ').slice(0, 32);
  return clean.length >= 4 ? clean : undefined;
}

function sanitizePaymentDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  const clean = raw.trim().replace(/\s+/g, ' ').slice(0, 64);
  return clean.length >= 4 ? clean : undefined;
}

function parseKnownDeviceIds(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ids = raw
    .filter((item): item is string => typeof item === 'string' && item.length >= 4 && item.length <= 40)
    .slice(0, 10);
  return ids.length > 0 ? ids : undefined;
}

async function upsertUserDeviceDoc(uid: string, telemetry: ClientDeviceTelemetry): Promise<void> {
  if (!uid || !telemetry.device_id) return;
  try {
    await setDoc(doc(db, 'users', uid, 'devices', telemetry.device_id), {
      device_id: telemetry.device_id,
      device_model: telemetry.device_model,
      device_platform: telemetry.device_platform,
      device_os: telemetry.device_os,
      app_version: telemetry.app_version,
      last_seen_at: serverTimestamp(),
    });
  } catch {
    // Non-fatal device log update
  }
}

export function formatAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email-ka ama Password-ka waa khaldan yahay. Fadlan dib u hubi.';
    case 'auth/invalid-email':
      return 'Cinwaanka email-ku ma saxna.';
    case 'auth/email-already-in-use':
      return 'Email-kan horay ayaa akoon loogu sameeyey. Fadlan dooro Login.';
    case 'auth/weak-password':
      return 'Password-ku waa inuu ahaadaa ugu yaraan 6 xaraf ama tiro.';
    case 'auth/too-many-requests':
      return 'Isku-dayo badan ayaa dhacay. Fadlan sug wax yar kadibna mar kale isku day.';
    case 'auth/popup-closed-by-user':
      return 'Daaqaddii Google waa la xidhay ka hor inta aanad soo gelin.';
    case 'auth/network-request-failed':
      return 'Internet-ku waa maqan yahay ama lama gaari karo server-ka.';
    case 'auth/operation-not-allowed':
      return 'Adeegga gelitaanka ee Email/Password ma shaqaynayo hadda.';
    default: {
      if (isPermissionDeniedError(error)) {
        return 'Oggolaansho lama hayo si falkan loo fuliyo. Fadlan hubi xogtaada ama la xidhiidh Maamulka.';
      }
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.startsWith('{') && msg.includes('"operationType"')) {
        return 'Xogta lama kaydin karin sababo ammaan awgood. Fadlan hubi fariinta lacag-bixinta.';
      }
      return msg || 'Khalad aan la filayn ayaa dhacay.';
    }
  }
}

export async function checkEmailPasswordEnabled(): Promise<{
  enabled: boolean;
  message?: string;
}> {
  try {
    await fetchSignInMethodsForEmail(auth, 'probe@tsp.local');
    return { enabled: true };
  } catch (error) {
    const code = (error as { code?: string })?.code ?? '';
    if (code === 'auth/operation-not-allowed') {
      return {
        enabled: false,
        message: 'Adeegga Email/Password weli lagama darin Firebase Console.',
      };
    }
    return { enabled: true };
  }
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function sendAdminPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function sendAdminVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

async function ensureAdminDocIfEligible(user: User): Promise<boolean> {
  if (!isPrimaryOrVerifiedAdminUser(user)) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      return adminSnap.exists();
    } catch {
      return false;
    }
  }

  try {
    const ref = doc(db, 'admins', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email: (user.email || ADMIN_EMAIL).trim().slice(0, 160),
        name: (user.displayName || 'TSP Admin').trim().slice(0, 100),
        role: 'admin',
        created_at: serverTimestamp(),
      });
    }
    return true;
  } catch {
    return user.uid === PRIMARY_ADMIN_UID || isAdminEmail(user.email);
  }
}

export async function ensureUserProfileDoc(
  user: User,
  preferredName?: string,
): Promise<UserProfileData> {
  const isAdminUser = await ensureAdminDocIfEligible(user);
  const userRef = doc(db, 'users', user.uid);
  const safeName =
    (preferredName || user.displayName || user.email?.split('@')[0] || 'TSP User')
      .trim()
      .slice(0, 100) || 'TSP User';
  const safeEmail = (user.email || 'user@tsp.local').trim().slice(0, 160);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const telemetry = await getClientDeviceTelemetry().catch(() => null);
      await setDoc(userRef, {
        uid: user.uid,
        name: safeName,
        email: safeEmail.length >= 3 ? safeEmail : 'user@tsp.local',
        role: isAdminUser ? 'admin' : 'user',
        registration_paid: isAdminUser,
        ...(telemetry
          ? {
              device_model: telemetry.device_model,
              device_platform: telemetry.device_platform,
              device_os: telemetry.device_os,
              app_version: telemetry.app_version,
              known_device_ids: [telemetry.device_id],
              is_online: true,
              last_seen_at: serverTimestamp(),
            }
          : {}),
        created_at: serverTimestamp(),
      });
      if (telemetry) {
        void upsertUserDeviceDoc(user.uid, telemetry);
      }

      return {
        uid: user.uid,
        name: safeName,
        email: safeEmail,
        role: isAdminUser ? 'admin' : 'user',
        is_admin: isAdminUser,
        email_verified: user.emailVerified,
        registration_paid: isAdminUser,
        known_device_ids: telemetry ? [telemetry.device_id] : undefined,
        is_blocked: false,
      };
    }

    const data = snap.data() as Record<string, unknown>;
    const role: 'user' | 'admin' =
      isAdminUser || data.role === 'admin' ? 'admin' : 'user';
    return {
      uid: user.uid,
      name: String(data.name ?? safeName),
      email: String(data.email ?? safeEmail),
      role,
      is_admin: isAdminUser || role === 'admin',
      email_verified: user.emailVerified,
      registration_paid: isAdminUser || Boolean(data.registration_paid),
      registration_payer_name:
        typeof data.registration_payer_name === 'string'
          ? data.registration_payer_name
          : undefined,
      registration_payer_phone:
        typeof data.registration_payer_phone === 'string'
          ? data.registration_payer_phone
          : undefined,
      registration_payment_amount:
        typeof data.registration_payment_amount === 'number'
          ? data.registration_payment_amount
          : undefined,
      registration_payment_tx_ref:
        typeof data.registration_payment_tx_ref === 'string'
          ? data.registration_payment_tx_ref
          : undefined,
      registration_payment_date:
        typeof data.registration_payment_date === 'string'
          ? data.registration_payment_date
          : undefined,
      registration_payment_sms:
        typeof data.registration_payment_sms === 'string'
          ? data.registration_payment_sms
          : undefined,
      registration_verification_method: parseVerificationMethod(
        data.registration_verification_method,
      ),
      registration_payment_screenshot:
        typeof data.registration_payment_screenshot === 'string'
          ? data.registration_payment_screenshot
          : undefined,
      payment_review_status: parsePaymentReviewStatus(data.payment_review_status),
      payment_reviewed_at: toIsoTimestamp(data.payment_reviewed_at) || undefined,
      known_device_ids: parseKnownDeviceIds(data.known_device_ids),
      is_blocked: Boolean(data.is_blocked),
      blocked_reason:
        typeof data.blocked_reason === 'string' ? data.blocked_reason : undefined,
    };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
    }
    throw error;
  }
}

export async function fetchUserProfile(user: User): Promise<UserProfileData> {
  return ensureUserProfileDoc(user);
}

export function subscribeOwnUserProfile(
  user: User,
  onPatch: (patch: Partial<UserProfileData>) => void,
): () => void {
  return onSnapshot(
    doc(db, 'users', user.uid),
    (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      const data = snap.data() as Record<string, unknown>;
      const role: 'user' | 'admin' = data.role === 'admin' ? 'admin' : 'user';
      onPatch({
        name: typeof data.name === 'string' ? data.name : undefined,
        email: typeof data.email === 'string' ? data.email : undefined,
        role,
        is_admin: role === 'admin' || isPrimaryOrVerifiedAdminUser(user),
        registration_paid: Boolean(data.registration_paid),
        registration_payer_name:
          typeof data.registration_payer_name === 'string'
            ? data.registration_payer_name
            : undefined,
        registration_payer_phone:
          typeof data.registration_payer_phone === 'string'
            ? data.registration_payer_phone
            : undefined,
        registration_payment_amount:
          typeof data.registration_payment_amount === 'number'
            ? data.registration_payment_amount
            : undefined,
        registration_payment_tx_ref:
          typeof data.registration_payment_tx_ref === 'string'
            ? data.registration_payment_tx_ref
            : undefined,
        registration_payment_date:
          typeof data.registration_payment_date === 'string'
            ? data.registration_payment_date
            : undefined,
        registration_payment_sms:
          typeof data.registration_payment_sms === 'string'
            ? data.registration_payment_sms
            : undefined,
        registration_verification_method: parseVerificationMethod(
          data.registration_verification_method,
        ),
        registration_payment_screenshot:
          typeof data.registration_payment_screenshot === 'string'
            ? data.registration_payment_screenshot
            : undefined,
        payment_review_status: parsePaymentReviewStatus(data.payment_review_status),
        payment_reviewed_at: toIsoTimestamp(data.payment_reviewed_at) || undefined,
        known_device_ids: parseKnownDeviceIds(data.known_device_ids),
        is_blocked: Boolean(data.is_blocked),
        blocked_reason:
          typeof data.blocked_reason === 'string' ? data.blocked_reason : undefined,
      });
    },
    () => {
      // Ignore transient listener errors while offline
    },
  );
}

export async function registerUnpaidUser(
  name: string,
  email: string,
  password: string,
): Promise<{ user: User; profile: UserProfileData }> {
  const cleanName = name.trim().slice(0, 100) || 'TSP User';
  const cleanEmail = email.trim();
  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  await updateProfile(cred.user, { displayName: cleanName }).catch(() => undefined);
  const profile = await ensureUserProfileDoc(cred.user, cleanName);
  return { user: cred.user, profile };
}

function buildPaymentProofUpdateFields(
  payerName: string,
  proof: RegistrationPaymentProof,
  amountSlsh: number,
): Record<string, unknown> {
  const cleanName = payerName.trim().slice(0, 100) || 'TSP User';
  const cleanFee = Math.max(1, Math.round(amountSlsh || REGISTRATION_PAYMENT_AMOUNT));
  const cleanSms = sanitizeSmsForRules(proof.smsBody);
  const cleanTxRef = sanitizeTxRef(proof.txRef);
  const cleanPayerPhone = sanitizePayerPhone(proof.payerPhone);
  const cleanPaymentDate = sanitizePaymentDate(proof.txDateText);
  const cleanScreenshot = normalizeScreenshotProofDataUrl(proof.screenshotDataUrl);
  if (!cleanScreenshot) {
    throw new Error(
      'Fadlan soo geli sawirka fariinta lacag-bixinta (Screenshot) si toos loogu baadho.',
    );
  }
  const verificationMethod: RegistrationVerificationMethod =
    proof.verificationMethod === 'sms_and_screenshot' ? 'sms_and_screenshot' : 'screenshot';

  return {
    registration_paid: true,
    registration_payer_name: cleanName,
    ...(cleanPayerPhone ? { registration_payer_phone: cleanPayerPhone } : {}),
    registration_payment_amount: cleanFee,
    registration_payment_recipient: REGISTRATION_PAYMENT_RECIPIENT,
    registration_payment_sms: cleanSms,
    registration_verification_method: verificationMethod,
    registration_payment_screenshot: cleanScreenshot,
    payment_review_status: 'pending' as PaymentReviewStatus,
    ...(cleanTxRef ? { registration_payment_tx_ref: cleanTxRef } : {}),
    ...(cleanPaymentDate ? { registration_payment_date: cleanPaymentDate } : {}),
    registration_paid_at: serverTimestamp(),
  };
}

export async function markRegistrationPaid(
  uid: string,
  payerName: string,
  proof: RegistrationPaymentProof,
  amountSlsh: number = REGISTRATION_PAYMENT_AMOUNT,
): Promise<void> {
  const paymentFields = {
    ...buildPaymentProofUpdateFields(payerName, proof, amountSlsh),
    payment_reviewed_at: deleteField(),
  };
  try {
    await updateDoc(doc(db, 'users', uid), paymentFields);
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
    }
    throw error;
  }
}

export async function completeSignupWithVerifiedPayment(
  draft: PendingSignupDraft,
  payerName: string,
  proof: RegistrationPaymentProof,
  amountSlsh: number = REGISTRATION_PAYMENT_AMOUNT,
): Promise<{ user: User; profile: UserProfileData }> {
  const cleanName = (payerName || draft.name).trim().slice(0, 100) || 'TSP User';
  const cleanEmail = draft.email.trim();
  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, draft.password);
  await updateProfile(cred.user, { displayName: cleanName }).catch(() => undefined);

  const paymentFields = buildPaymentProofUpdateFields(cleanName, proof, amountSlsh);
  const telemetry = await getClientDeviceTelemetry().catch(() => null);

  try {
    await setDoc(doc(db, 'users', cred.user.uid), {
      uid: cred.user.uid,
      name: cleanName,
      email: cleanEmail.slice(0, 160),
      role: 'user',
      ...paymentFields,
      ...(telemetry
        ? {
            device_model: telemetry.device_model,
            device_platform: telemetry.device_platform,
            device_os: telemetry.device_os,
            app_version: telemetry.app_version,
            known_device_ids: [telemetry.device_id],
            is_online: true,
            last_seen_at: serverTimestamp(),
          }
        : {}),
      created_at: serverTimestamp(),
    });
    if (telemetry) {
      void upsertUserDeviceDoc(cred.user.uid, telemetry);
    }

    return {
      user: cred.user,
      profile: {
        uid: cred.user.uid,
        name: cleanName,
        email: cleanEmail,
        role: 'user',
        is_admin: false,
        email_verified: cred.user.emailVerified,
        registration_paid: true,
        registration_payer_name: cleanName,
        registration_payer_phone: paymentFields.registration_payer_phone as string | undefined,
        registration_payment_amount: paymentFields.registration_payment_amount as number,
        registration_payment_tx_ref: paymentFields.registration_payment_tx_ref as
          | string
          | undefined,
        registration_payment_date: paymentFields.registration_payment_date as
          | string
          | undefined,
        registration_payment_sms: paymentFields.registration_payment_sms as string,
        registration_verification_method:
          paymentFields.registration_verification_method as RegistrationVerificationMethod,
        registration_payment_screenshot: paymentFields.registration_payment_screenshot as
          | string
          | undefined,
        payment_review_status: 'pending',
        known_device_ids: telemetry ? [telemetry.device_id] : undefined,
        is_blocked: false,
      },
    };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, `users/${cred.user.uid}`);
    }
    throw error;
  }
}

export async function reportDevicePresence(uid: string, isOnline: boolean): Promise<void> {
  if (!uid) return;
  try {
    const telemetry = await getClientDeviceTelemetry();
    const userRef = doc(db, 'users', uid);
    const updatePayload: Record<string, unknown> = {
      device_model: telemetry.device_model,
      device_platform: telemetry.device_platform,
      device_os: telemetry.device_os,
      app_version: telemetry.app_version,
      is_online: isOnline,
      last_seen_at: serverTimestamp(),
    };
    try {
      await updateDoc(userRef, {
        ...updatePayload,
        known_device_ids: arrayUnion(telemetry.device_id),
      });
    } catch {
      // Fallback if known_device_ids already reached the max cap of 10 devices
      await updateDoc(userRef, updatePayload);
    }
    await upsertUserDeviceDoc(uid, telemetry);
  } catch {
    // Non-fatal telemetry update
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
          registration_paid: Boolean(data.registration_paid),
          registration_payer_name:
            typeof data.registration_payer_name === 'string'
              ? data.registration_payer_name
              : undefined,
          registration_payer_phone:
            typeof data.registration_payer_phone === 'string'
              ? data.registration_payer_phone
              : undefined,
          registration_payment_amount:
            typeof data.registration_payment_amount === 'number'
              ? data.registration_payment_amount
              : undefined,
          registration_payment_tx_ref:
            typeof data.registration_payment_tx_ref === 'string'
              ? data.registration_payment_tx_ref
              : undefined,
          registration_payment_date:
            typeof data.registration_payment_date === 'string'
              ? data.registration_payment_date
              : undefined,
          registration_payment_sms:
            typeof data.registration_payment_sms === 'string'
              ? data.registration_payment_sms
              : undefined,
          registration_verification_method: parseVerificationMethod(
            data.registration_verification_method,
          ),
          registration_payment_screenshot:
            typeof data.registration_payment_screenshot === 'string'
              ? data.registration_payment_screenshot
              : undefined,
          registration_paid_at: toIsoTimestamp(data.registration_paid_at) || undefined,
          payment_review_status: parsePaymentReviewStatus(data.payment_review_status),
          payment_reviewed_at: toIsoTimestamp(data.payment_reviewed_at) || undefined,
          is_blocked: Boolean(data.is_blocked),
          blocked_reason:
            typeof data.blocked_reason === 'string' ? data.blocked_reason : undefined,
          device_model:
            typeof data.device_model === 'string' ? data.device_model : undefined,
          device_platform:
            typeof data.device_platform === 'string' ? data.device_platform : undefined,
          device_os: typeof data.device_os === 'string' ? data.device_os : undefined,
          app_version:
            typeof data.app_version === 'string' ? data.app_version : undefined,
          known_device_ids: parseKnownDeviceIds(data.known_device_ids),
          is_online: Boolean(data.is_online),
          last_seen_at: toIsoTimestamp(data.last_seen_at) || undefined,
          created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
        };
      });
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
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

export async function adminSetUserBlocked(
  targetUid: string,
  blocked: boolean,
  reason?: string,
): Promise<void> {
  const cleanReason = (reason || '').trim().slice(0, 240);
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      is_blocked: blocked,
      blocked_reason: blocked && cleanReason ? cleanReason : deleteField(),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
    }
    throw error;
  }
}

export async function adminApproveUserPayment(
  targetUid: string,
  payerName: string,
  amountSlsh: number = REGISTRATION_PAYMENT_AMOUNT,
): Promise<void> {
  const cleanName = payerName.trim().slice(0, 100) || 'TSP User';
  const cleanFee = Math.max(1, Math.round(amountSlsh || REGISTRATION_PAYMENT_AMOUNT));
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      registration_paid: true,
      registration_payer_name: cleanName,
      registration_payment_amount: cleanFee,
      registration_payment_recipient: REGISTRATION_PAYMENT_RECIPIENT,
      registration_payment_tx_ref: 'ADMIN_MANUAL',
      registration_verification_method: 'admin_manual',
      registration_paid_at: serverTimestamp(),
      payment_review_status: 'verified',
      payment_reviewed_at: serverTimestamp(),
      is_blocked: false,
      blocked_reason: deleteField(),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
    }
    throw error;
  }
}

export async function adminSetPaymentReviewStatus(
  targetUid: string,
  status: PaymentReviewStatus,
  rejectReason?: string,
): Promise<void> {
  try {
    if (status === 'verified') {
      await updateDoc(doc(db, 'users', targetUid), {
        payment_review_status: 'verified',
        payment_reviewed_at: serverTimestamp(),
      });
      return;
    }
    if (status === 'pending') {
      await updateDoc(doc(db, 'users', targetUid), {
        payment_review_status: 'pending',
        payment_reviewed_at: deleteField(),
      });
      return;
    }
    const cleanReason =
      (rejectReason || '').trim().slice(0, 240) ||
      'Sawirka lacag-bixinta lama aqbalin ama ma saxna.';
    await updateDoc(doc(db, 'users', targetUid), {
      payment_review_status: 'rejected',
      payment_reviewed_at: serverTimestamp(),
      is_blocked: true,
      blocked_reason: cleanReason,
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
    }
    throw error;
  }
}

// =========================================================================
// Broadcasts & Direct Messages
// =========================================================================

export function subscribeAdminBroadcasts(
  onData: (rows: AdminBroadcast[]) => void,
): () => void {
  const q = query(
    collection(db, 'admin_broadcasts'),
    where('published_by_admin', '==', true),
    limit(100),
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
          sender_name: String(data.sender_name ?? 'TSP Admin'),
          created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
        };
      });
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(rows);
    },
    () => {
      // Ignore transient errors while offline
    },
  );
}

export async function sendAdminBroadcast(
  title: string,
  body: string,
  sender: { uid: string; name: string },
): Promise<string> {
  const cleanTitle = title.trim().slice(0, 120);
  const cleanBody = body.trim().slice(0, 1000);
  if (!cleanTitle || !cleanBody) {
    throw new Error('Cinwaanka iyo fariinta waa khasab.');
  }
  const id = makeDocId('bc');
  try {
    await setDoc(doc(db, 'admin_broadcasts', id), {
      title: cleanTitle,
      body: cleanBody,
      published_by_admin: true,
      sender_uid: sender.uid,
      sender_name: sender.name.trim().slice(0, 100) || 'TSP Admin',
      created_at: serverTimestamp(),
    });
    return id;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, `admin_broadcasts/${id}`);
    }
    throw error;
  }
}

export async function deleteAdminBroadcast(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'admin_broadcasts', id));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.DELETE, `admin_broadcasts/${id}`);
    }
    throw error;
  }
}

function mapDirectMessageDoc(id: string, data: Record<string, unknown>): DirectMessage {
  return {
    id,
    target_uid: String(data.target_uid ?? ''),
    target_email: typeof data.target_email === 'string' ? data.target_email : undefined,
    title: String(data.title ?? ''),
    body: String(data.body ?? ''),
    sender_uid: String(data.sender_uid ?? ''),
    sender_name: String(data.sender_name ?? 'TSP Admin'),
    created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
  };
}

export function subscribeMyDirectMessages(
  uid: string,
  onData: (rows: DirectMessage[]) => void,
): () => void {
  const q = query(
    collection(db, 'user_direct_messages'),
    where('target_uid', '==', uid),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) =>
        mapDirectMessageDoc(d.id, d.data() as Record<string, unknown>),
      );
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(rows);
    },
    () => {
      // Ignore transient errors while offline
    },
  );
}

export function subscribeAllDirectMessagesForAdmin(
  onData: (rows: DirectMessage[]) => void,
): () => void {
  const q = query(collection(db, 'user_direct_messages'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) =>
        mapDirectMessageDoc(d.id, d.data() as Record<string, unknown>),
      );
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(rows);
    },
    () => {
      // Ignore transient errors
    },
  );
}

export async function sendDirectUserMessage(
  targetUid: string,
  targetEmail: string | undefined,
  title: string,
  body: string,
  sender: { uid: string; name: string },
): Promise<string> {
  const cleanTitle = title.trim().slice(0, 120);
  const cleanBody = body.trim().slice(0, 1000);
  const cleanEmail = targetEmail?.trim().slice(0, 160);
  if (!targetUid || !cleanTitle || !cleanBody) {
    throw new Error('Dooro user-ka, cinwaanka iyo fariinta.');
  }
  const id = makeDocId('dm');
  try {
    await setDoc(doc(db, 'user_direct_messages', id), {
      target_uid: targetUid,
      ...(cleanEmail && cleanEmail.length >= 3 ? { target_email: cleanEmail } : {}),
      title: cleanTitle,
      body: cleanBody,
      sender_uid: sender.uid,
      sender_name: sender.name.trim().slice(0, 100) || 'TSP Admin',
      created_at: serverTimestamp(),
    });
    return id;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, `user_direct_messages/${id}`);
    }
    throw error;
  }
}

export async function deleteDirectUserMessage(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'user_direct_messages', id));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.DELETE, `user_direct_messages/${id}`);
    }
    throw error;
  }
}

// =========================================================================
// System Config (Maintenance Mode & Registration Fee)
// =========================================================================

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
          telesom_enabled: true,
          somtel_enabled: true,
          soltelco_enabled: true,
          service_closed_message: DEFAULT_SERVICE_CLOSED_MESSAGE,
        });
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      const fee =
        typeof data.registration_fee_slsh === 'number' &&
        Number.isFinite(data.registration_fee_slsh) &&
        data.registration_fee_slsh >= 1
          ? Math.round(data.registration_fee_slsh)
          : REGISTRATION_PAYMENT_AMOUNT;
      onData({
        maintenance_mode: Boolean(data.maintenance_mode),
        maintenance_message:
          typeof data.maintenance_message === 'string' && data.maintenance_message.trim()
            ? data.maintenance_message
            : DEFAULT_MAINTENANCE_MESSAGE,
        registration_fee_slsh: fee,
        telesom_enabled: data.telesom_enabled !== false,
        somtel_enabled: data.somtel_enabled !== false,
        soltelco_enabled: data.soltelco_enabled !== false,
        service_closed_message:
          typeof data.service_closed_message === 'string' && data.service_closed_message.trim()
            ? data.service_closed_message
            : DEFAULT_SERVICE_CLOSED_MESSAGE,
        updated_by: typeof data.updated_by === 'string' ? data.updated_by : undefined,
        updated_at: toIsoTimestamp(data.updated_at) || undefined,
      });
    },
    () => {
      // Non-fatal offline listener
    },
  );
}

async function writeSystemConfigDoc(
  config: SystemAppConfig,
  adminUid: string,
): Promise<void> {
  const cleanMsg = config.maintenance_message.trim().slice(0, 500) || DEFAULT_MAINTENANCE_MESSAGE;
  const cleanFee = Math.min(10_000_000, Math.max(1, Math.round(config.registration_fee_slsh)));
  const cleanClosedMsg =
    config.service_closed_message.trim().slice(0, 500) || DEFAULT_SERVICE_CLOSED_MESSAGE;
  try {
    await setDoc(doc(db, 'app_config', 'system'), {
      config_key: 'system',
      maintenance_mode: Boolean(config.maintenance_mode),
      maintenance_message: cleanMsg,
      registration_fee_slsh: cleanFee,
      telesom_enabled: config.telesom_enabled !== false,
      somtel_enabled: config.somtel_enabled !== false,
      soltelco_enabled: config.soltelco_enabled !== false,
      service_closed_message: cleanClosedMsg,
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

export async function setMaintenanceMode(
  enabled: boolean,
  message: string,
  adminUid: string,
  registrationFeeSlsh: number = REGISTRATION_PAYMENT_AMOUNT,
  currentConfig?: Partial<SystemAppConfig>,
): Promise<void> {
  await writeSystemConfigDoc(
    {
      maintenance_mode: Boolean(enabled),
      maintenance_message: message,
      registration_fee_slsh: registrationFeeSlsh,
      telesom_enabled: currentConfig?.telesom_enabled !== false,
      somtel_enabled: currentConfig?.somtel_enabled !== false,
      soltelco_enabled: currentConfig?.soltelco_enabled !== false,
      service_closed_message:
        currentConfig?.service_closed_message || DEFAULT_SERVICE_CLOSED_MESSAGE,
    },
    adminUid,
  );
}

export async function setRegistrationFeeSlsh(
  nextFeeSlsh: number,
  currentConfig: SystemAppConfig,
  adminUid: string,
): Promise<void> {
  const cleanFee = Math.round(nextFeeSlsh);
  if (!Number.isFinite(cleanFee) || cleanFee < 1 || cleanFee > 10_000_000) {
    throw new Error('Lacagta diiwaangelintu waa inay u dhexaysaa 1 iyo 10,000,000 SLSH.');
  }
  await writeSystemConfigDoc(
    {
      ...currentConfig,
      registration_fee_slsh: cleanFee,
    },
    adminUid,
  );
}

export async function setServiceAvailability(
  service: TspService,
  enabled: boolean,
  currentConfig: SystemAppConfig,
  adminUid: string,
  closedMessageOverride?: string,
): Promise<void> {
  await writeSystemConfigDoc(
    {
      ...currentConfig,
      telesom_enabled: service === 'telesom' ? Boolean(enabled) : currentConfig.telesom_enabled !== false,
      somtel_enabled: service === 'somtel' ? Boolean(enabled) : currentConfig.somtel_enabled !== false,
      soltelco_enabled: service === 'soltelco' ? Boolean(enabled) : currentConfig.soltelco_enabled !== false,
      service_closed_message:
        closedMessageOverride !== undefined
          ? closedMessageOverride
          : currentConfig.service_closed_message,
    },
    adminUid,
  );
}

export async function saveServiceClosedMessage(
  message: string,
  currentConfig: SystemAppConfig,
  adminUid: string,
): Promise<void> {
  await writeSystemConfigDoc(
    {
      ...currentConfig,
      service_closed_message: message,
    },
    adminUid,
  );
}

// =========================================================================
// App Updates & Outdated User Reminders
// =========================================================================

export function subscribeAppUpdates(
  onData: (rows: AppUpdateRelease[]) => void,
): () => void {
  const q = query(
    collection(db, 'app_updates'),
    where('published_by_admin', '==', true),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows: AppUpdateRelease[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          version: normalizeSemver(String(data.version ?? '1.0.0')),
          title: String(data.title ?? ''),
          notes: String(data.notes ?? ''),
          download_url:
            typeof data.download_url === 'string' && data.download_url.trim()
              ? data.download_url
              : undefined,
          is_mandatory: Boolean(data.is_mandatory),
          created_by: String(data.created_by ?? ''),
          created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
        };
      });
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(rows);
    },
    () => {
      // Non-fatal offline listener
    },
  );
}

export interface AppUpdateInput {
  version: string;
  title: string;
  notes: string;
  download_url?: string;
  is_mandatory: boolean;
}

function sanitizeAppUpdateInput(input: AppUpdateInput) {
  const cleanVersion = input.version.trim().replace(/^v/i, '');
  if (!/^[0-9]+\.[0-9]+(\.[0-9]+)?$/.test(cleanVersion)) {
    throw new Error('Version-ku waa inuu la mid yahay tusaale: 2.5.0');
  }
  const cleanTitle = input.title.trim().slice(0, 120);
  const cleanNotes = input.notes.trim().slice(0, 1500);
  if (!cleanTitle || !cleanNotes) {
    throw new Error('Cinwaanka iyo faahfaahinta update-ka waa khasab.');
  }
  const cleanUrl = input.download_url?.trim().slice(0, 500);
  if (cleanUrl && !/^https?:\/\/.+/i.test(cleanUrl)) {
    throw new Error('Link-ga soo-dejintu waa inuu ku bilaabmaa https:// ama http://');
  }
  return {
    version: cleanVersion,
    title: cleanTitle,
    notes: cleanNotes,
    download_url: cleanUrl && cleanUrl.length >= 8 ? cleanUrl : undefined,
    is_mandatory: Boolean(input.is_mandatory),
  };
}

export async function publishAppUpdate(
  input: AppUpdateInput,
  adminUid: string,
): Promise<string> {
  const clean = sanitizeAppUpdateInput(input);
  const id = makeDocId('upd');
  try {
    await setDoc(doc(db, 'app_updates', id), {
      version: clean.version,
      title: clean.title,
      notes: clean.notes,
      ...(clean.download_url ? { download_url: clean.download_url } : {}),
      is_mandatory: clean.is_mandatory,
      published_by_admin: true,
      created_by: adminUid,
      created_at: serverTimestamp(),
    });
    return id;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, `app_updates/${id}`);
    }
    throw error;
  }
}

export async function updateAppUpdate(
  id: string,
  input: AppUpdateInput,
): Promise<void> {
  const clean = sanitizeAppUpdateInput(input);
  try {
    await updateDoc(doc(db, 'app_updates', id), {
      version: clean.version,
      title: clean.title,
      notes: clean.notes,
      download_url: clean.download_url ? clean.download_url : deleteField(),
      is_mandatory: clean.is_mandatory,
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, `app_updates/${id}`);
    }
    throw error;
  }
}

export async function deleteAppUpdate(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'app_updates', id));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.DELETE, `app_updates/${id}`);
    }
    throw error;
  }
}

export async function sendUpdateReminderToOutdatedUsers(
  targets: Array<{ uid: string; email?: string }>,
  title: string,
  body: string,
  sender: { uid: string; name: string },
): Promise<number> {
  const cleanTitle = title.trim().slice(0, 120) || 'App-ka Update Garee';
  const cleanBody = body.trim().slice(0, 1000);
  if (!cleanBody) {
    throw new Error('Fadlan qor fariinta xasuusinta update-ka.');
  }
  const seen = new Set<string>();
  const uniqueTargets = targets.filter((t) => {
    const uid = (t.uid || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid) || seen.has(uid)) return false;
    seen.add(uid);
    return true;
  });
  if (uniqueTargets.length === 0) return 0;

  const CHUNK_SIZE = 200;
  let sent = 0;
  try {
    for (let i = 0; i < uniqueTargets.length; i += CHUNK_SIZE) {
      const chunk = uniqueTargets.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const target of chunk) {
        const msgId = makeDocId('upd_dm');
        const cleanUid = target.uid.trim();
        const cleanEmail = target.email?.trim().slice(0, 160);
        batch.set(doc(db, 'user_direct_messages', msgId), {
          target_uid: cleanUid,
          ...(cleanEmail && cleanEmail.length >= 3 ? { target_email: cleanEmail } : {}),
          title: cleanTitle,
          body: cleanBody,
          sender_uid: sender.uid,
          sender_name: sender.name.trim().slice(0, 100) || 'TSP Admin',
          created_at: serverTimestamp(),
        });
      }
      await batch.commit();
      sent += chunk.length;
    }
    return sent;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.CREATE, 'user_direct_messages');
    }
    throw error;
  }
}

// =========================================================================
// Help & Complaint Support Chat (Text + Voice Notes)
// =========================================================================

function sanitizeAudioDataUrl(raw: string): string {
  const trimmed = raw.trim();
  const base64Idx = trimmed.indexOf(';base64,');
  if (base64Idx === -1 || !trimmed.startsWith('data:audio/')) {
    throw new Error('Codka la duubay qaabkiisu ma saxna.');
  }
  const headerPrefix = trimmed.slice(0, base64Idx).replace(/\s+/g, '');
  const base64Payload = trimmed.slice(base64Idx + 8).replace(/\s+/g, '');
  const clean = `${headerPrefix};base64,${base64Payload}`;
  if (
    clean.length < 20 ||
    clean.length > 650_000 ||
    !/^data:audio\/[a-zA-Z0-9.+\-]+(?:;[a-zA-Z0-9=+\-.]+)*;base64,[A-Za-z0-9+/=]+$/.test(clean)
  ) {
    throw new Error(
      'Codku aad buu u dheer yahay ama lama kaydin karo. Fadlan ka soo gaabi 50 ilbiriqsi.',
    );
  }
  return clean;
}

function mapSupportThreadDoc(id: string, data: Record<string, unknown>): SupportThread {
  return {
    id,
    user_uid: String(data.user_uid ?? id),
    user_name: String(data.user_name ?? 'TSP User'),
    user_email: String(data.user_email ?? ''),
    last_message: String(data.last_message ?? ''),
    last_sender_role: data.last_sender_role === 'admin' ? 'admin' : 'user',
    unread_by_admin: Boolean(data.unread_by_admin),
    unread_by_user: Boolean(data.unread_by_user),
    updated_at: toIsoTimestamp(data.updated_at) || new Date().toISOString(),
    created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
  };
}

export function subscribeMySupportThread(
  uid: string,
  onData: (thread: SupportThread | null) => void,
): () => void {
  return onSnapshot(
    doc(db, 'support_threads', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapSupportThreadDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    () => {
      // Ignore transient listener errors while offline
    },
  );
}

export function subscribeAllSupportThreadsForAdmin(
  onData: (threads: SupportThread[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const q = query(collection(db, 'support_threads'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const threads = snap.docs.map((d) =>
        mapSupportThreadDoc(d.id, d.data() as Record<string, unknown>),
      );
      threads.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      onData(threads);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(error, OperationType.LIST, 'support_threads');
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
        return;
      }
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

export function subscribeSupportMessages(
  threadUid: string,
  onData: (messages: SupportMessage[]) => void,
  onError?: (err: Error) => void,
): () => void {
  if (!threadUid) {
    onData([]);
    return () => undefined;
  }
  const q = query(collection(db, 'support_threads', threadUid, 'messages'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows: SupportMessage[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const rawKind = data.kind;
        const kind: SupportMessage['kind'] =
          rawKind === 'audio' || rawKind === 'image' || rawKind === 'video' ? rawKind : 'text';
        return {
          id: d.id,
          sender_uid: String(data.sender_uid ?? ''),
          sender_name: String(data.sender_name ?? 'User'),
          sender_role: data.sender_role === 'admin' ? 'admin' : 'user',
          kind,
          text: typeof data.text === 'string' ? data.text : undefined,
          audio_data: typeof data.audio_data === 'string' ? data.audio_data : undefined,
          audio_duration_sec:
            typeof data.audio_duration_sec === 'number' ? data.audio_duration_sec : undefined,
          image_data: typeof data.image_data === 'string' ? data.image_data : undefined,
          video_data: typeof data.video_data === 'string' ? data.video_data : undefined,
          video_mime: typeof data.video_mime === 'string' ? data.video_mime : undefined,
          video_size_bytes:
            typeof data.video_size_bytes === 'number' ? data.video_size_bytes : undefined,
          video_duration_sec:
            typeof data.video_duration_sec === 'number' ? data.video_duration_sec : undefined,
          video_chunk_count:
            typeof data.video_chunk_count === 'number' ? data.video_chunk_count : undefined,
          video_thumbnail:
            typeof data.video_thumbnail === 'string' ? data.video_thumbnail : undefined,
          created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
        };
      });
      rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
      onData(rows);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(
            error,
            OperationType.LIST,
            `support_threads/${threadUid}/messages`,
          );
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
        return;
      }
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

async function sendSupportMessageInternal(params: {
  threadUid: string;
  threadUserName: string;
  threadUserEmail: string;
  senderUid: string;
  senderName: string;
  senderRole: SupportSenderRole;
  kind: 'text' | 'audio';
  text?: string;
  audioDataUrl?: string;
  audioDurationSec?: number;
}): Promise<string> {
  const cleanThreadUid = params.threadUid.trim();
  const cleanThreadUserName = params.threadUserName.trim().slice(0, 100) || 'TSP User';
  const cleanThreadUserEmail = params.threadUserEmail.trim().slice(0, 160) || 'user@tsp.local';
  const cleanSenderName = params.senderName.trim().slice(0, 100) || 'TSP User';
  const msgId = makeDocId('sup');
  const threadRef = doc(db, 'support_threads', cleanThreadUid);
  const msgRef = doc(db, 'support_threads', cleanThreadUid, 'messages', msgId);

  let lastPreview = '';
  let cleanText = '';
  let cleanAudio = '';
  let cleanDuration: number | undefined;

  if (params.kind === 'text') {
    cleanText = (params.text || '').trim().slice(0, 2000);
    if (!cleanText) {
      throw new Error('Fadlan qor fariintaada ka hor intaadan dirin.');
    }
    lastPreview = cleanText.slice(0, 280);
  } else {
    cleanAudio = sanitizeAudioDataUrl(params.audioDataUrl || '');
    if (typeof params.audioDurationSec === 'number' && Number.isFinite(params.audioDurationSec)) {
      cleanDuration = Math.min(180, Math.max(1, Math.round(params.audioDurationSec)));
    }
    lastPreview = cleanDuration
      ? `Fariin cod ah (${cleanDuration} ilbiriqsi)`
      : 'Fariin cod ah';
  }

  try {
    const existingSnap = await getDoc(threadRef);
    const batch = writeBatch(db);
    if (!existingSnap.exists()) {
      batch.set(threadRef, {
        user_uid: cleanThreadUid,
        user_name: cleanThreadUserName,
        user_email: cleanThreadUserEmail.length >= 3 ? cleanThreadUserEmail : 'user@tsp.local',
        last_message: lastPreview,
        last_sender_role: params.senderRole,
        unread_by_admin: params.senderRole === 'user',
        unread_by_user: params.senderRole === 'admin',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } else {
      batch.update(threadRef, {
        user_name: cleanThreadUserName,
        user_email: cleanThreadUserEmail.length >= 3 ? cleanThreadUserEmail : 'user@tsp.local',
        last_message: lastPreview,
        last_sender_role: params.senderRole,
        unread_by_admin: params.senderRole === 'user',
        unread_by_user: params.senderRole === 'admin',
        updated_at: serverTimestamp(),
      });
    }

    batch.set(msgRef, {
      sender_uid: params.senderUid,
      sender_name: cleanSenderName,
      sender_role: params.senderRole,
      kind: params.kind,
      ...(params.kind === 'text'
        ? { text: cleanText }
        : {
            audio_data: cleanAudio,
            ...(cleanDuration ? { audio_duration_sec: cleanDuration } : {}),
          }),
      created_at: serverTimestamp(),
    });

    await batch.commit();
    return msgId;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, `support_threads/${cleanThreadUid}`);
    }
    throw error;
  }
}

export async function sendSupportTextMessage(params: {
  threadUid: string;
  threadUserName: string;
  threadUserEmail: string;
  senderUid: string;
  senderName: string;
  senderRole: SupportSenderRole;
  text: string;
}): Promise<string> {
  return sendSupportMessageInternal({ ...params, kind: 'text' });
}

export async function sendSupportAudioMessage(params: {
  threadUid: string;
  threadUserName: string;
  threadUserEmail: string;
  senderUid: string;
  senderName: string;
  senderRole: SupportSenderRole;
  audioDataUrl: string;
  audioDurationSec?: number;
}): Promise<string> {
  return sendSupportMessageInternal({ ...params, kind: 'audio' });
}

export async function sendSupportImageMessage(params: {
  threadUid: string;
  threadUserName: string;
  threadUserEmail: string;
  senderUid: string;
  senderName: string;
  senderRole: SupportSenderRole;
  imageDataUrl: string;
  caption?: string;
}): Promise<string> {
  const cleanThreadUid = params.threadUid.trim();
  const cleanThreadUserName = params.threadUserName.trim().slice(0, 100) || 'TSP User';
  const cleanThreadUserEmail = params.threadUserEmail.trim().slice(0, 160) || 'user@tsp.local';
  const cleanSenderName = params.senderName.trim().slice(0, 100) || 'TSP User';
  const cleanImage = params.imageDataUrl.trim();
  if (
    cleanImage.length < 50 ||
    cleanImage.length > 460_000 ||
    !/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(cleanImage.slice(0, 30))
  ) {
    throw new Error('Sawirka qaabkiisu ma saxna ama aad buu u weyn yahay.');
  }
  const cleanCaption = (params.caption || '').trim().slice(0, 500);
  const lastPreview = cleanCaption ? `Sawir: ${cleanCaption}`.slice(0, 280) : 'Sawir la soo diray';
  const msgId = makeDocId('sup_img');
  const threadRef = doc(db, 'support_threads', cleanThreadUid);
  const msgRef = doc(db, 'support_threads', cleanThreadUid, 'messages', msgId);

  try {
    const existingSnap = await getDoc(threadRef);
    const batch = writeBatch(db);
    if (!existingSnap.exists()) {
      batch.set(threadRef, {
        user_uid: cleanThreadUid,
        user_name: cleanThreadUserName,
        user_email: cleanThreadUserEmail.length >= 3 ? cleanThreadUserEmail : 'user@tsp.local',
        last_message: lastPreview,
        last_sender_role: params.senderRole,
        unread_by_admin: params.senderRole === 'user',
        unread_by_user: params.senderRole === 'admin',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } else {
      batch.update(threadRef, {
        user_name: cleanThreadUserName,
        user_email: cleanThreadUserEmail.length >= 3 ? cleanThreadUserEmail : 'user@tsp.local',
        last_message: lastPreview,
        last_sender_role: params.senderRole,
        unread_by_admin: params.senderRole === 'user',
        unread_by_user: params.senderRole === 'admin',
        updated_at: serverTimestamp(),
      });
    }
    batch.set(msgRef, {
      sender_uid: params.senderUid,
      sender_name: cleanSenderName,
      sender_role: params.senderRole,
      kind: 'image',
      image_data: cleanImage,
      ...(cleanCaption ? { text: cleanCaption } : {}),
      created_at: serverTimestamp(),
    });
    await batch.commit();
    return msgId;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, `support_threads/${cleanThreadUid}`);
    }
    throw error;
  }
}

export async function sendSupportVideoMessage(params: {
  threadUid: string;
  threadUserName: string;
  threadUserEmail: string;
  senderUid: string;
  senderName: string;
  senderRole: SupportSenderRole;
  video: PreparedSupportVideo;
  caption?: string;
  onProgress?: (percent: number) => void;
}): Promise<string> {
  const cleanThreadUid = params.threadUid.trim();
  const cleanThreadUserName = params.threadUserName.trim().slice(0, 100) || 'TSP User';
  const cleanThreadUserEmail = params.threadUserEmail.trim().slice(0, 160) || 'user@tsp.local';
  const cleanSenderName = params.senderName.trim().slice(0, 100) || 'TSP User';
  const cleanCaption = (params.caption || '').trim().slice(0, 500);
  const { video } = params;
  const lastPreview = cleanCaption
    ? `Muuqaal: ${cleanCaption}`.slice(0, 280)
    : video.durationSec
      ? `Muuqaal (${video.durationSec} ilbiriqsi)`
      : 'Muuqaal (Video)';
  const msgId = makeDocId('sup_vid');
  const threadRef = doc(db, 'support_threads', cleanThreadUid);
  const msgRef = doc(db, 'support_threads', cleanThreadUid, 'messages', msgId);

  const safeThumb =
    video.thumbnailDataUrl &&
    video.thumbnailDataUrl.length >= 50 &&
    video.thumbnailDataUrl.length <= 130_000 &&
    /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(video.thumbnailDataUrl.slice(0, 30))
      ? video.thumbnailDataUrl
      : undefined;

  try {
    const existingSnap = await getDoc(threadRef);
    const threadBase = {
      user_name: cleanThreadUserName,
      user_email: cleanThreadUserEmail.length >= 3 ? cleanThreadUserEmail : 'user@tsp.local',
      last_message: lastPreview,
      last_sender_role: params.senderRole,
      unread_by_admin: params.senderRole === 'user',
      unread_by_user: params.senderRole === 'admin',
      updated_at: serverTimestamp(),
    };

    if (video.isInline) {
      params.onProgress?.(40);
      const batch = writeBatch(db);
      if (!existingSnap.exists()) {
        batch.set(threadRef, {
          user_uid: cleanThreadUid,
          ...threadBase,
          created_at: serverTimestamp(),
        });
      } else {
        batch.update(threadRef, threadBase);
      }
      batch.set(msgRef, {
        sender_uid: params.senderUid,
        sender_name: cleanSenderName,
        sender_role: params.senderRole,
        kind: 'video',
        video_data: video.dataUrl,
        video_mime: video.mimeType,
        video_size_bytes: video.sizeBytes,
        ...(video.durationSec ? { video_duration_sec: video.durationSec } : {}),
        ...(safeThumb ? { video_thumbnail: safeThumb } : {}),
        ...(cleanCaption ? { text: cleanCaption } : {}),
        created_at: serverTimestamp(),
      });
      await batch.commit();
      params.onProgress?.(100);
      return msgId;
    }

    // Ensure thread exists before uploading chunks (Firestore rule verifies parent thread)
    if (!existingSnap.exists()) {
      await setDoc(threadRef, {
        user_uid: cleanThreadUid,
        ...threadBase,
        created_at: serverTimestamp(),
      });
    }

    const chunks: string[] = [];
    for (let offset = 0; offset < video.base64Payload.length; offset += SUPPORT_VIDEO_CHUNK_CHAR_LEN) {
      chunks.push(video.base64Payload.slice(offset, offset + SUPPORT_VIDEO_CHUNK_CHAR_LEN));
    }
    if (chunks.length === 0 || chunks.length > 30) {
      throw new Error('Muuqaalku aad buu u weyn yahay. Fadlan soo dir muuqaal ka yar 8 MB.');
    }

    params.onProgress?.(8);
    const BATCH_CHUNK_COUNT = 2;
    for (let i = 0; i < chunks.length; i += BATCH_CHUNK_COUNT) {
      const batch = writeBatch(db);
      const end = Math.min(i + BATCH_CHUNK_COUNT, chunks.length);
      for (let idx = i; idx < end; idx += 1) {
        const chunkDocRef = doc(
          db,
          'support_threads',
          cleanThreadUid,
          'messages',
          msgId,
          'chunks',
          `c_${idx}`,
        );
        batch.set(chunkDocRef, {
          index: idx,
          data: chunks[idx],
          sender_uid: params.senderUid,
          created_at: serverTimestamp(),
        });
      }
      await batch.commit();
      const pct = Math.min(92, Math.round(8 + (end / chunks.length) * 84));
      params.onProgress?.(pct);
    }

    const finalBatch = writeBatch(db);
    finalBatch.set(msgRef, {
      sender_uid: params.senderUid,
      sender_name: cleanSenderName,
      sender_role: params.senderRole,
      kind: 'video',
      video_chunk_count: chunks.length,
      video_mime: video.mimeType,
      video_size_bytes: video.sizeBytes,
      ...(video.durationSec ? { video_duration_sec: video.durationSec } : {}),
      ...(safeThumb ? { video_thumbnail: safeThumb } : {}),
      ...(cleanCaption ? { text: cleanCaption } : {}),
      created_at: serverTimestamp(),
    });
    finalBatch.update(threadRef, threadBase);
    await finalBatch.commit();
    params.onProgress?.(100);
    return msgId;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, `support_threads/${cleanThreadUid}`);
    }
    throw error;
  }
}

export async function fetchSupportVideoBlobUrl(
  threadUid: string,
  message: SupportMessage,
): Promise<string> {
  const mime = message.video_mime || 'video/mp4';
  if (message.video_data) {
    const idx = message.video_data.indexOf(';base64,');
    if (idx !== -1) {
      return base64ToBlobUrl(message.video_data.slice(idx + 8), mime);
    }
    return message.video_data;
  }

  const snap = await getDocs(
    query(
      collection(db, 'support_threads', threadUid, 'messages', message.id, 'chunks'),
      limit(32),
    ),
  );
  if (snap.empty) {
    throw new Error('Muuqaalka lama heli karin ama waa la tirtiray.');
  }
  const ordered = snap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        index: typeof data.index === 'number' ? data.index : 0,
        data: typeof data.data === 'string' ? data.data : '',
      };
    })
    .sort((a, b) => a.index - b.index);

  const joined = ordered.map((c) => c.data).join('');
  if (!joined) {
    throw new Error('Xogta muuqaalku way maqan tahay.');
  }
  return base64ToBlobUrl(joined, mime);
}

export async function markSupportThreadRead(
  threadUid: string,
  readerRole: SupportSenderRole,
): Promise<void> {
  if (!threadUid) return;
  try {
    const ref = doc(db, 'support_threads', threadUid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data() as Record<string, unknown>;
    const field = readerRole === 'admin' ? 'unread_by_admin' : 'unread_by_user';
    if (data[field] !== true) return;
    await updateDoc(ref, {
      [field]: false,
      updated_at: serverTimestamp(),
    });
  } catch {
    // Non-fatal if doc doesn't exist yet or offline
  }
}

// =========================================================================
// Payment Failure Attempts & Multi-Device Inspection (Admin)
// =========================================================================

export async function recordPaymentFailureAttempt(input: {
  uid: string;
  userName: string;
  userEmail: string;
  senderPhone?: string;
  expectedAmount: number;
  failureReason: string;
  extractedText?: string;
  screenshotDataUrl?: string;
}): Promise<void> {
  if (!input.uid) return;
  const cleanName = input.userName.trim().slice(0, 100) || 'TSP User';
  const cleanEmail = input.userEmail.trim().slice(0, 160);
  const safeEmail = cleanEmail.length >= 3 ? cleanEmail : 'user@tsp.local';
  const cleanPhone = sanitizePayerPhone(input.senderPhone);
  const cleanAmount = Math.max(1, Math.min(10_000_000, Math.round(input.expectedAmount || REGISTRATION_PAYMENT_AMOUNT)));
  const cleanReason =
    input.failureReason.trim().slice(0, 400) ||
    'Sawirka la soo geliyey ma waafaqsana shuruudaha lacag-bixinta.';
  const cleanText = input.extractedText?.trim().replace(/\s+/g, ' ').slice(0, 600);
  const cleanShot = normalizeScreenshotProofDataUrl(input.screenshotDataUrl);

  const attemptId = makeDocId('pf');
  try {
    await setDoc(doc(db, 'payment_failures', attemptId), {
      uid: input.uid,
      user_name: cleanName,
      user_email: safeEmail,
      ...(cleanPhone ? { sender_phone: cleanPhone } : {}),
      expected_amount: cleanAmount,
      failure_reason: cleanReason,
      ...(cleanText && cleanText.length >= 1 ? { extracted_text: cleanText } : {}),
      ...(cleanShot ? { screenshot_data_url: cleanShot } : {}),
      created_at: serverTimestamp(),
    });
  } catch {
    // Non-fatal logging so the user still sees the clear failure message immediately
  }
}

export function subscribePaymentFailuresForAdmin(
  onData: (rows: PaymentFailureAttempt[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const q = query(collection(db, 'payment_failures'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows: PaymentFailureAttempt[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          uid: String(data.uid ?? ''),
          user_name: String(data.user_name ?? 'TSP User'),
          user_email: String(data.user_email ?? ''),
          sender_phone:
            typeof data.sender_phone === 'string' ? data.sender_phone : undefined,
          expected_amount:
            typeof data.expected_amount === 'number'
              ? data.expected_amount
              : REGISTRATION_PAYMENT_AMOUNT,
          failure_reason: String(data.failure_reason ?? ''),
          extracted_text:
            typeof data.extracted_text === 'string' ? data.extracted_text : undefined,
          screenshot_data_url:
            typeof data.screenshot_data_url === 'string'
              ? data.screenshot_data_url
              : undefined,
          created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
        };
      });
      rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
      onData(rows);
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

export async function deletePaymentFailureAttempt(attemptId: string): Promise<void> {
  if (!attemptId) return;
  try {
    await deleteDoc(doc(db, 'payment_failures', attemptId));
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.DELETE, `payment_failures/${attemptId}`);
    }
    throw error;
  }
}

export async function fetchUserDevicesForAdmin(uid: string): Promise<UserDeviceEntry[]> {
  if (!uid) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'devices'), limit(20)),
    );
    const rows: UserDeviceEntry[] = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        device_id: String(data.device_id ?? d.id),
        device_model: String(data.device_model ?? 'Unknown Device'),
        device_platform: String(data.device_platform ?? 'unknown'),
        device_os: String(data.device_os ?? ''),
        app_version: String(data.app_version ?? ''),
        last_seen_at: toIsoTimestamp(data.last_seen_at) || '',
      };
    });
    rows.sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at));
    return rows;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.LIST, `users/${uid}/devices`);
    }
    return [];
  }
}

