import type { Database } from './database.types';

export type RoleType = 'superadmin' | 'admin' | 'member';
export type AccountType = 'payroll' | 'savings' | 'cash' | 'investments';
export type AccountLiquidity = 'spendable' | 'reserve';

export const DEFAULT_LIQUIDITY_BY_TYPE: Record<AccountType, AccountLiquidity> = {
  payroll: 'spendable',
  cash: 'spendable',
  savings: 'reserve',
  investments: 'reserve',
};
export type TransactionType = 'income' | 'expense' | 'transfer';
export type { RecurringFrequency as TransactionFrequencyType } from '@/lib/recurring/frequencies';
import type { RecurringFrequency as TransactionFrequencyType } from '@/lib/recurring/frequencies';
export type BudgetType = 'monthly' | 'annually';
export type PlanType = 'premium' | 'free';
export type LoadingState = 'idle' | 'loading' | 'success' | 'error';
export type SortOrder = 'asc' | 'desc';
export type ViewMode = 'list' | 'grid' | 'chart';

/**
 * Common type for ISO date strings or Date objects
 */
export type DateString = string | Date;

/**
 * User context from server-side authentication
 * Contains authenticated user information from Clerk
 */
export interface UserContext {
  userId: string;
  email: string;
  role: RoleType;
  group_id: string;
}

/**
 * Category breakdown item for transaction analysis with NET calculations
 */
export interface CategoryBreakdownItem {
  category: string; // Category key
  spent: number; // Total expenses in this category
  received: number; // Total income in this category
  net: number; // Net position (spent - received, positive = net spending, negative = net income)
  percentage: number; // Percentage of total NET spending (for positive NETs only)
  count: number; // Number of transactions
}

export interface AppError {
  code: string;
  message: string;
  details?: string;
  timestamp: string;
}

export interface Plan {
  type: PlanType;
  name: string;
}

export interface Group {
  id: string;
  name: string;
  description: string;
  user_ids: string[];
  plan: Plan;
  is_active: boolean;
  created_at: DateString;
  updated_at: DateString;
}

/** User row: Drizzle allows null name/email; timestamps may be Date or ISO string; jsonb may infer as unknown. */
export type User = Omit<
  Database['public']['Tables']['users']['Row'],
  'name' | 'email' | 'created_at' | 'updated_at'
> & {
  name: string | null;
  email: string | null;
  created_at: DateString | null;
  updated_at: DateString | null;
};

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  liquidity?: AccountLiquidity | null;
  archived_at?: DateString | null;
  user_ids: string[];
  group_id: string;
  balance?: number; // Added for performance optimization
  balance_version?: string;
  created_at: DateString;
  updated_at: DateString;
}

export interface Transaction {
  id: string;
  description: string;
  amount: number;
  type: TransactionType;
  category: string;
  date: DateString;
  user_id: string | null; // Nullable to match database schema
  historical_user_name?: string | null;
  account_id: string;
  to_account_id?: string | null;
  frequency?: TransactionFrequencyType | null;
  recurring_series_id?: string | null; // Link to recurring series if this transaction is generated from one
  group_id?: string | null;
  member_transfer_recipient_id?: string | null;
  member_transfer_direction?: 'sent' | 'received';
  import_hash?: string | null;
  created_at: DateString;
  updated_at: DateString;
}

/**
 * RecurringTransactionSeries - Template for recurring transactions
 * This entity represents the configuration for recurring transactions,
 * while individual Transaction records represent the actual executed transactions.
 */
export interface RecurringTransactionSeries {
  id: string;
  description: string;
  amount: number;
  type: TransactionType;
  category: string;
  frequency: TransactionFrequencyType;
  user_ids: string[]; // Array of user IDs who can access this series
  account_id: string;
  recorded_dates?: string[]; // Date contabili delle esecuzioni registrate, derivate dal ledger.
  transaction_ids?: string[]; // elenco id transazioni generate

  // Pianificazione
  start_date: DateString;
  end_date?: DateString | null;
  due_day: number; // Giorno del mese per l'addebito (1-31)

  // Stato e conteggio esecuzioni generate
  is_active: boolean;
  total_executions: number;

  created_at: DateString;
  updated_at: DateString;
}

export interface BudgetPeriod {
  id: string;
  user_id: string;
  group_id?: string | null;
  start_date: DateString;
  end_date: DateString | null;
  is_active: boolean;
  spendable_spent?: number | null;
  reserve_saved?: number | null;
  category_spending?: Record<string, number> | null;
  snapshot_at?: DateString | null;
  /** Closed-period envelopes. null = missing history; [] = none. Never live rows. */
  budgets_snapshot?: Budget[] | null;
  created_at: DateString;
  updated_at: DateString;
}

/** Resolved liquidity amounts for a budget period (live or snapshot). */
export interface PeriodLiquidityAmounts {
  spendableSpent: number;
  categorySpending: Record<string, number>;
}

export interface Budget {
  id: string;
  description: string;
  amount: number;
  /** Frozen cycle allocation, present only in historical snapshots. */
  period_allocated_amount?: number;
  type: BudgetType;
  icon: string | null;
  categories: string[];
  user_id: string;
  group_id: string;
  current_balance?: number | null;
  balance_updated_at?: string | Date | null;
  created_at: DateString;
  updated_at: DateString;
}

export interface Category {
  id: string;
  label: string;
  key: string;
  icon: string;
  color: string;
  group_id: string; // Added field matching DB
  created_at: DateString;
  updated_at: DateString;
}

export interface InvestmentHolding {
  id: string;
  user_id: string;
  name: string;
  symbol: string;
  quantity: number;
  purchase_price: number;
  current_price: number;
  purchase_date: string | Date;
  group_id: string;
  created_at: DateString;
  updated_at: DateString;
}

export interface EnhancedHolding extends InvestmentHolding {
  currentValue: number;
  gainLoss: number;
  gainLossPercent: number;
}

export interface PortfolioData {
  totalValue: number;
  gainLoss: number;
  gainLossPercent: number;
  holdings: EnhancedHolding[];
}

export interface FilterState {
  member: string;
  budget: string;
  category: string;
  dateRange: string;
  type: string;
  minAmount: string;
  maxAmount: string;
}

export const AccountTypeMap: Record<AccountType, string> = {
  payroll: 'Conto Corrente',
  savings: 'Conto Risparmio',
  cash: 'Contanti',
  investments: 'Investimenti',
};

/**
 * Budget progress data for a single budget
 */
export interface BudgetProgress {
  id: string;
  description: string;
  amount: number;
  spent: number;
  remaining: number;
  percentage: number;
  categories: string[];
  transactionCount: number;
}

/**
 * Complete budget summary for a user
 */
export interface UserBudgetSummary {
  user: User;
  budgets: BudgetProgress[];
  activePeriod: BudgetPeriod | undefined;
  periodStart: string | null;
  periodEnd: string | null;
  totalBudget: number;
  totalSpent: number;
  totalRemaining: number;
  overallPercentage: number;
}

/** Row shape: Drizzle returns Date timestamps; Supabase types use string — accept both. */
export type UserPreferences = Omit<
  Database['public']['Tables']['user_preferences']['Row'],
  'created_at' | 'updated_at'
> & {
  created_at: DateString;
  updated_at: DateString;
};
export type GroupInvitation = Database['public']['Tables']['group_invitations']['Row'];

export interface UserPreferencesUpdate {
  currency?: string;
  language?: string;
  timezone?: string;
  notifications_push?: boolean;
  notifications_email?: boolean;
  notifications_budget_alerts?: boolean;
}

// Market Data Types
export type {
  TimeSeriesEntry,
  MarketDataCacheRow,
  ParsedSeriesPoint,
  MarketQuote,
  MarketDataBatchResult,
} from './market-data.types';
export {
  normalizeDateKey,
  extractDateFromEntry,
  getLatestCloseFromSeries,
  buildSeriesIndex,
  getCloseForDate,
  normalizeSeriesValues,
} from './market-data.types';
