/**
 * Shape of the Postgres schema defined in supabase/schema.sql.
 *
 * Without this, supabase-js resolves every table name to `never` and each query
 * fails to typecheck. Keep it in sync when the SQL changes — or replace it with
 * generated output from `supabase gen types typescript`.
 */

import type { BillingCycle } from './cycles';

type SubStatus = 'active' | 'paused' | 'cancelled';

type ProfileRow = {
  id: string;
  name: string | null;
  is_pro: boolean;
  primary_currency: string;
  created_at: string;
};

type SubscriptionRow = {
  id: string;
  user_id: string;
  name: string;
  amount: number;
  currency: string;
  billing_cycle: BillingCycle;
  category: string;
  next_renewal: string;
  domain: string | null;
  brand_color: string | null;
  notes: string | null;
  status: SubStatus;
  reminder_days_before: number;
  snoozed_until: string | null;
  is_trial: boolean;
  trial_ends: string | null;
  /** The day of the month the merchant bills on. Null on the oldest rows. */
  anchor_day: number | null;
  /** The day of the last instalment. Null when it goes on until cancelled. */
  last_on: string | null;
  /** The name of a saved payment method; see src/payment-methods.ts. */
  payment_method: string | null;
  /** Set by a trigger when status leaves 'active', cleared when it returns. */
  ended_on: string | null;
  for_work: boolean;
  created_at: string;
};

type PriceChangeRow = {
  id: string;
  subscription_id: string;
  user_id: string;
  old_amount: number;
  new_amount: number;
  /** What old_amount was in. Null on rows written before the column existed. */
  old_currency: string | null;
  currency: string;
  /** What else was true before. Null on rows written before the columns existed. */
  old_method: string | null;
  old_status: string | null;
  /** Only when how often it is paid was changed. */
  old_cycle: string | null;
  old_renewal: string | null;
  changed_at: string;
};

/** One-off spending. See supabase/migrations/20260831_expenses.sql. */
type ExpenseRow = {
  id: string;
  user_id: string;
  merchant: string;
  amount: number;
  currency: string;
  spent_on: string;
  category: string;
  payment_method: string | null;
  for_work: boolean;
  /** Moves money but is not counted as spending. */
  excluded: boolean;
  /** The day a bank counted it, when later. Decides which card bill it is on. */
  posted_on: string | null;
  /** 'gmail' is only on rows that versions before 2.0 imported. */
  source: 'manual' | 'gmail';
  /** The payment number on a screenshot, so it cannot be added twice. */
  message_id: string | null;
  /** Set by versions before 2.0, on a charge for a subscription. */
  subscription_id: string | null;
  notes: string | null;
  created_at: string;
};

/** A monthly cap. Category '*' is the whole month. */
type BudgetTableRow = {
  id: string;
  user_id: string;
  category: string;
  amount: number;
  currency: string;
  includes_subscriptions: boolean;
  created_at: string;
  updated_at: string;
};

/** A way of paying, named by its owner. See migrations/20261229_redesign.sql. */
type PaymentMethodRow = {
  id: string;
  user_id: string;
  label: string;
  kind: 'cash' | 'upi' | 'card' | 'bank' | 'wallet' | 'savings' | 'invested' | 'held';
  /** How much its owner said was in it, or null if they never have. */
  balance: number | null;
  /** When they said so. Set by a trigger. */
  balance_at: string | null;
  /** On a card, the day of the month its bill is due. */
  due_day: number | null;
  /** The bank a UPI app or debit card pays from. */
  bank_id: string | null;
  /** On a card, the day its bill is made, its limit, and the last bill. */
  statement_day: number | null;
  credit_limit: number | null;
  billed: number | null;
  min_due: number | null;
  /** What was put into an investment. */
  cost: number | null;
  created_at: string;
};

/** Money moved from one place to another. See migrations/20261230_wallet.sql. */
type TransferRow = {
  id: string;
  user_id: string;
  from_method: string;
  to_method: string;
  amount: number;
  currency: string;
  moved_on: string;
  created_at: string;
};

/** Money given to someone, or taken from them. */
type LoanRow = {
  id: string;
  user_id: string;
  person: string;
  direction: 'lent' | 'borrowed';
  amount: number;
  currency: string;
  given_on: string;
  due_on: string | null;
  /** What it was for, such as a trip. */
  note: string | null;
  /** The day someone gave up on getting it back. */
  closed_on: string | null;
  payment_method: string | null;
  created_at: string;
};

type LoanPaymentRow = {
  id: string;
  user_id: string;
  loan_id: string;
  amount: number;
  paid_on: string;
  payment_method: string | null;
  created_at: string;
};

/** A salary, a gift, a refund. One row however often it repeats. */
type IncomeRow = {
  id: string;
  user_id: string;
  name: string;
  amount: number;
  currency: string;
  starts_on: string;
  /** The day of the month it comes, when a shorter month cut `starts_on` short. */
  anchor_day: number | null;
  repeats: 'once' | BillingCycle;
  ended_on: string | null;
  /** False for money that may not come. */
  sure: boolean;
  excluded: boolean;
  payment_method: string | null;
  created_at: string;
};

/** One change or deletion. Written by a trigger, never by us. */
type HistoryRow = {
  id: number;
  user_id: string;
  item: string;
  item_id: string;
  action: 'changed' | 'deleted';
  before: Record<string, unknown>;
  after: Record<string, unknown> | null;
  at: string;
  undone_at: string | null;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: Partial<ProfileRow> & { id: string };
        Update: Partial<Omit<ProfileRow, 'id'>>;
        Relationships: [];
      };
      subscriptions: {
        // Columns carrying a DEFAULT in schema.sql are optional on insert.
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          amount: number;
          currency?: string;
          billing_cycle: BillingCycle;
          category: string;
          next_renewal: string;
          domain?: string | null;
          brand_color?: string | null;
          notes?: string | null;
          status?: SubStatus;
          reminder_days_before?: number;
          snoozed_until?: string | null;
          is_trial?: boolean;
          trial_ends?: string | null;
          anchor_day?: number | null;
          last_on?: string | null;
          payment_method?: string | null;
          for_work?: boolean;
          created_at?: string;
        };
        Row: SubscriptionRow;
        Update: Partial<Omit<SubscriptionRow, 'id' | 'user_id'>>;
        Relationships: [];
      };
      expenses: {
        // Same rule as subscriptions: anything with a DEFAULT is optional.
        Insert: {
          id?: string;
          user_id: string;
          merchant: string;
          amount: number;
          currency?: string;
          spent_on: string;
          category?: string;
          payment_method?: string | null;
          for_work?: boolean;
          excluded?: boolean;
          posted_on?: string | null;
          message_id?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Row: ExpenseRow;
        Update: Partial<Omit<ExpenseRow, 'id' | 'user_id'>>;
        Relationships: [];
      };
      budgets: {
        Insert: {
          id?: string;
          user_id: string;
          category?: string;
          amount: number;
          currency?: string;
          includes_subscriptions?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Row: BudgetTableRow;
        Update: Partial<Omit<BudgetTableRow, 'id' | 'user_id'>>;
        Relationships: [];
      };
      payment_methods: {
        Row: PaymentMethodRow;
        Insert: Pick<PaymentMethodRow, 'user_id' | 'label' | 'kind'>;
        Update: Partial<Omit<PaymentMethodRow, 'id' | 'user_id' | 'label' | 'kind' | 'balance_at' | 'created_at'>>;
        Relationships: [];
      };
      transfers: {
        Row: TransferRow;
        Insert: Omit<TransferRow, 'created_at'>;
        Update: never;
        Relationships: [];
      };
      loans: {
        Row: LoanRow;
        Insert: Omit<LoanRow, 'created_at'>;
        Update: Partial<Omit<LoanRow, 'id' | 'user_id' | 'created_at'>>;
        Relationships: [];
      };
      loan_payments: {
        Row: LoanPaymentRow;
        Insert: Omit<LoanPaymentRow, 'created_at'>;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'loan_payments_loan_id_user_id_fkey';
            columns: ['loan_id', 'user_id'];
            isOneToOne: false;
            referencedRelation: 'loans';
            referencedColumns: ['id', 'user_id'];
          },
        ];
      };
      incomes: {
        Row: IncomeRow;
        Insert: Omit<IncomeRow, 'created_at' | 'anchor_day'> & { anchor_day?: number | null };
        Update: Partial<Omit<IncomeRow, 'id' | 'user_id' | 'created_at'>>;
        Relationships: [];
      };
      history: { Row: HistoryRow; Insert: never; Update: never; Relationships: [] };
      // Rows are written only by the trigger in schema.sql, so there is no
      // client-side insert or update shape to describe.
      price_changes: {
        Row: PriceChangeRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      delete_me: { Args: never; Returns: undefined };
      undo_change: { Args: { p_id: number }; Returns: undefined };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
