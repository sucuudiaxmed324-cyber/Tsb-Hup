export type DashboardTab = 'exchange' | 'send' | 'partners' | 'currencies';

export type SendMoneyCurrency = 'USD' | 'SLSH';

export interface MoneyChanger {
  id: string;
  changer_id: string;
  name: string;
  created_at: string;
}

export interface ExchangeAmount {
  id: string;
  amount: number;
  created_at: string;
}

export interface CurrencyItem {
  id: string;
  code: string;
  name: string;
  created_at: string;
}

export interface SendMoneyAmount {
  id: string;
  currency: SendMoneyCurrency;
  amount: number;
  created_at: string;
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
