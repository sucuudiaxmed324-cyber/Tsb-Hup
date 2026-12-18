export type DashboardTab = 'exchange' | 'send' | 'partners' | 'updates' | 'currencies' | 'admin';

export type SendMoneyCurrency = 'USD' | 'SLSH';

export type CatalogSource = 'global' | 'personal';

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
  registration_payment_amount?: number;
  registration_payment_tx_ref?: string;
  registration_paid_at?: string;
  is_blocked: boolean;
  blocked_reason?: string;
  device_model?: string;
  device_platform?: string;
  device_os?: string;
  app_version?: string;
  is_online: boolean;
  last_seen_at?: string;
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
