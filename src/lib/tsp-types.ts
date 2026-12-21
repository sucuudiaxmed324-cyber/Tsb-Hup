export type DashboardTab =
  | 'exchange'
  | 'send'
  | 'partners'
  | 'updates'
  | 'help'
  | 'currencies'
  | 'admin';

export type SendMoneyCurrency = 'USD' | 'SLSH';

export type TspService = 'telesom' | 'somtel' | 'soltelco';

export type CatalogSource = 'global' | 'personal';

export type RegistrationVerificationMethod =
  | 'sms'
  | 'screenshot'
  | 'sms_and_screenshot'
  | 'admin_manual';

export type PaymentReviewStatus = 'pending' | 'verified' | 'rejected';

export interface MoneyChanger {
  id: string;
  changer_id: string;
  name: string;
  created_at: string;
  source?: CatalogSource;
}

export interface ExchangeAmount {
  id: string;
  amount: number;
  created_at: string;
  source?: CatalogSource;
}

export interface CurrencyItem {
  id: string;
  code: string;
  name: string;
  created_at: string;
  source?: CatalogSource;
}

export interface SendMoneyAmount {
  id: string;
  currency: SendMoneyCurrency;
  amount: number;
  created_at: string;
  source?: CatalogSource;
}

export type TspTableName =
  | 'money_changers'
  | 'exchange_amounts'
  | 'currencies'
  | 'send_money_amounts';

export interface QueuedOperation {
  opId: string;
  table: TspTableName;
  service?: TspService;
  kind: 'insert' | 'delete';
  rowId: string;
  row?: Record<string, unknown>;
  createdAt: string;
  lastError?: string;
}

export interface SimAccount {
  accountId: string;
  label: string;
  slotIndex?: number;
  carrierName?: string;
  subscriptionId?: number;
}

export interface SmsMessage {
  id: string;
  address: string;
  body: string;
  date: number;
  subId: number | null;
  contactName?: string;
}

export interface AdminBroadcast {
  id: string;
  title: string;
  body: string;
  sender_uid: string;
  sender_name: string;
  created_at: string;
}

export interface DirectMessage {
  id: string;
  target_uid: string;
  target_email?: string;
  title: string;
  body: string;
  sender_uid: string;
  sender_name: string;
  created_at: string;
}

export interface SystemAppConfig {
  maintenance_mode: boolean;
  maintenance_message: string;
  registration_fee_slsh: number;
  telesom_enabled: boolean;
  somtel_enabled: boolean;
  soltelco_enabled: boolean;
  service_closed_message: string;
  updated_by?: string;
  updated_at?: string;
}

export interface AdminUserRow {
  uid: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  registration_paid: boolean;
  registration_payer_name?: string;
  registration_payer_phone?: string;
  registration_payment_amount?: number;
  registration_payment_tx_ref?: string;
  registration_payment_date?: string;
  registration_payment_sms?: string;
  registration_verification_method?: RegistrationVerificationMethod;
  registration_payment_screenshot?: string;
  registration_paid_at?: string;
  payment_review_status?: PaymentReviewStatus;
  payment_reviewed_at?: string;
  is_blocked: boolean;
  blocked_reason?: string;
  device_model?: string;
  device_platform?: string;
  device_os?: string;
  app_version?: string;
  known_device_ids?: string[];
  is_online: boolean;
  last_seen_at?: string;
  created_at: string;
}

export interface UserDeviceEntry {
  device_id: string;
  device_model: string;
  device_platform: string;
  device_os: string;
  app_version: string;
  last_seen_at: string;
}

export interface PaymentFailureAttempt {
  id: string;
  uid: string;
  user_name: string;
  user_email: string;
  sender_phone?: string;
  expected_amount: number;
  failure_reason: string;
  extracted_text?: string;
  screenshot_data_url?: string;
  created_at: string;
}

export interface AppUpdateRelease {
  id: string;
  version: string;
  title: string;
  notes: string;
  download_url?: string;
  is_mandatory: boolean;
  created_by: string;
  created_at: string;
}

export type SupportSenderRole = 'user' | 'admin';
export type SupportMessageKind = 'text' | 'audio' | 'image' | 'video';

export interface SupportThread {
  id: string;
  user_uid: string;
  user_name: string;
  user_email: string;
  last_message: string;
  last_sender_role: SupportSenderRole;
  unread_by_admin: boolean;
  unread_by_user: boolean;
  updated_at: string;
  created_at: string;
}

export interface SupportMessage {
  id: string;
  sender_uid: string;
  sender_name: string;
  sender_role: SupportSenderRole;
  kind: SupportMessageKind;
  text?: string;
  audio_data?: string;
  audio_duration_sec?: number;
  image_data?: string;
  video_data?: string;
  video_mime?: string;
  video_size_bytes?: number;
  video_duration_sec?: number;
  video_chunk_count?: number;
  video_thumbnail?: string;
  created_at: string;
}
