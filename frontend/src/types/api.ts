export type TransactionType = "expense" | "income" | "transfer";
export type AccountType = "cash" | "bank" | "card" | "wallet";
export type AnalyticsPeriod = "week" | "month" | "year";

export interface User {
  id: string;
  username: string;
  fullname: string;
  email: string;
  mobile_number: string;
  is_verified: boolean;
  primary_currency: string;
  secondary_currency: string;
  last_login_at?: string | null;
  created_at: string;
}

export interface SignUpResponse {
  message: string;
  email: string;
  requires_verification: boolean;
  otp_expires_in_seconds: number;
}

export interface AuthResponse {
  message: string;
  user: User;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  icon: string;
  currency: string;
  initial_balance: string;
  initial_balance_primary?: string;
  current_balance: string;
  is_default: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  name: string;
  emoji: string;
  type: TransactionType;
  created_at: string;
}

export interface TransactionItem {
  id: string;
  type: TransactionType;
  account_id: string | null;
  account_name: string | null;
  account_icon: string | null;
  to_account_id: string | null;
  to_account_name: string | null;
  to_account_icon: string | null;
  category_id: string | null;
  category_name: string;
  category_emoji: string;
  base_amount: string;
  base_currency: string;
  converted_amount: string;
  secondary_currency: string;
  exchange_rate_used: string;
  display_amount: string;
  display_currency: string;
  display_secondary_amount: string;
  display_secondary_currency: string;
  note: string | null;
  transacted_at: string;
  created_at: string;
}

export interface TransactionDayGroup {
  date: string;
  label: string;
  expense_total_primary: string;
  income_total_primary: string;
  transactions: TransactionItem[];
}

export interface TransactionFeedResponse {
  primary_currency: string;
  secondary_currency: string;
  weekly_spent: string;
  weekly_spent_secondary: string;
  weekly_income: string;
  total_count: number;
  has_more: boolean;
  days: TransactionDayGroup[];
}

export interface CurrencyItem {
  code: string;
  name: string;
}

export interface ExchangeRateResponse {
  from_currency: string;
  to_currency: string;
  rate: string;
  rate_date: string;
  is_fallback: boolean;
}

export interface AnalyticsBucket {
  key: string;
  label: string;
  amount_primary: string;
  amount_secondary: string;
}

export interface CategoryBreakdownItem {
  category_id: string;
  name: string;
  emoji: string;
  entry_count: number;
  total_primary: string;
  total_secondary: string;
  percentage: number;
}

export interface AnalyticsResponse {
  period: AnalyticsPeriod;
  offset: number;
  period_label: string;
  can_go_next: boolean;
  active_year: number;
  active_month: number;
  type: TransactionType;
  primary_currency: string;
  secondary_currency: string;
  total_primary: string;
  total_secondary: string;
  previous_total_primary: string;
  trend_percent: number | null;
  average_primary: string;
  buckets: AnalyticsBucket[];
  categories: CategoryBreakdownItem[];
}
