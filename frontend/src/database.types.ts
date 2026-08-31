/**
 * Shape of the Postgres schema defined in supabase/schema.sql.
 *
 * Without this, supabase-js resolves every table name to `never` and each query
 * fails to typecheck. Keep it in sync when the SQL changes — or replace it with
 * generated output from `supabase gen types typescript`.
 */

export type BillingCycle = 'weekly' | 'monthly' | 'yearly';
export type SubStatus = 'active' | 'paused' | 'cancelled';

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
  /**
   * The day of the month the merchant bills on. Nullable because the column was
   * added after the first release and the migration is run by hand — the client
   * falls back to the day in `next_renewal` when it is absent. See
   * supabase/schema.sql.
   */
  anchor_day: number | null;
  /** Packed payment method; see src/gmail/payment-method.ts. */
  payment_method: string | null;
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
  changed_at: string;
};


export type ExpenseSource = 'manual' | 'gmail';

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
  source: ExpenseSource;
  /** The Gmail message this came from; null for anything typed by hand. */
  message_id: string | null;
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
          /** Optional: absent on databases where the migration has not run. */
          anchor_day?: number | null;
          payment_method?: string | null;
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
          source?: ExpenseSource;
          message_id?: string | null;
          subscription_id?: string | null;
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
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
