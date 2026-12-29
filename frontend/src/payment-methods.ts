/**
 * The places someone keeps and pays from, as they named them: "Cash", "GPay",
 * "HDFC card". What is in each one is worked out in wallet.ts.
 *
 * Payments store the name itself. Deleting a method later leaves past payments
 * exactly as they were.
 */

export const METHOD_KINDS = [
  { id: 'cash', label: 'Cash', icon: 'cash' },
  { id: 'upi', label: 'UPI', icon: 'phone-portrait' },
  { id: 'card', label: 'Card', icon: 'card' },
  { id: 'bank', label: 'Bank', icon: 'business' },
  { id: 'wallet', label: 'Wallet', icon: 'wallet' },
  { id: 'savings', label: 'Savings', icon: 'leaf' },
  { id: 'invested', label: 'Investment', icon: 'trending-up' },
  { id: 'held', label: 'Not mine', icon: 'people' },
] as const;

export type MethodKind = (typeof METHOD_KINDS)[number]['id'];

export type PaymentMethod = {
  id: string;
  label: string;
  kind: MethodKind;
  /**
   * What its owner said was in it, and when. Null until they do. On a credit
   * card it is what they owe.
   */
  balance: number | null;
  balance_at: string | null;
  /** The day of the month a card's bill is due. */
  due_day: number | null;
  /** The bank a UPI app or debit card pays from, or where held money sits. */
  bank_id: string | null;
  /** The day of the month a card's bill is made. */
  statement_day: number | null;
  credit_limit: number | null;
  /** How much of `balance` was on the last bill, and the least it accepts. */
  billed: number | null;
  min_due: number | null;
  /** What was put into an investment. Its value today is the balance. */
  cost: number | null;
};

/** What can be changed about one after it was added. */
export type MethodPatch = Partial<Omit<PaymentMethod, 'id' | 'label' | 'kind' | 'balance_at'>>;

/** One nobody has said anything about yet. */
export const newMethod = (label: string, kind: MethodKind): PaymentMethod => ({
  id: label, label, kind, balance: null, balance_at: null, due_day: null, bank_id: null,
  statement_day: null, credit_limit: null, billed: null, min_due: null, cost: null,
});

/** What everyone starts with. */
export const STARTER_METHODS: readonly Pick<PaymentMethod, 'label' | 'kind'>[] = [
  { label: 'Cash', kind: 'cash' },
  { label: 'Bank', kind: 'bank' },
  { label: 'UPI', kind: 'upi' },
];

/** The names most people in India would type, so they can tap instead. */
export const COMMON_BANKS = ['SBI', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak', 'PNB', 'Bank of Baroda', 'Canara Bank'] as const;
export const COMMON_CARDS = ['HDFC card', 'SBI card', 'ICICI card', 'Axis card', 'Amex', 'Kotak card'] as const;

export const NO_METHOD = 'Not noted';

const OLD_KINDS: Record<string, string> = {
  card: 'Card',
  upi: 'UPI',
  netbanking: 'Net banking',
  wallet: 'Wallet',
  appstore: 'Apple',
  playstore: 'Google Play',
  paypal: 'PayPal',
};

/**
 * A stored method as people should see it.
 *
 * Earlier versions packed subscriptions as `upi|Google Pay||1`. Those rows are
 * still there, so the brand is read out of them, or the kind when there is none.
 */
export function methodLabel(stored: string | null | undefined): string {
  const text = stored?.trim();
  if (!text) return NO_METHOD;
  if (!text.includes('|')) return text;
  const [kind, brand] = text.split('|');
  return brand || OLD_KINDS[kind] || NO_METHOD;
}

/** An icon for a name, using the saved method when there is one. */
export function methodIcon(
  label: string,
  methods: readonly PaymentMethod[],
): (typeof METHOD_KINDS)[number]['icon'] | 'help-circle' {
  const saved = methods.find((m) => m.label === label);
  const kind = saved?.kind ?? guessKind(label);
  return METHOD_KINDS.find((k) => k.id === kind)?.icon ?? 'help-circle';
}

/** The likely kind of a typed name, to save a tap when adding one. */
export function guessKind(label: string): MethodKind | null {
  if (/cash/i.test(label)) return 'cash';
  if (/upi|g\s?pay|google pay|phonepe|bhim|paytm/i.test(label)) return 'upi';
  if (/card|visa|master|rupay|amex/i.test(label)) return 'card';
  if (/bank|neft|imps|\bsbi\b|\bpnb\b/i.test(label)) return 'bank';
  if (/wallet|paypal/i.test(label)) return 'wallet';
  return null;
}
