/**
 * Spending grouped by the thing that paid for it.
 *
 * This is the view the credit-card question actually needs. "Where does my
 * money go" has a category answer and a *card* answer, and for anyone running
 * three cards and a UPI app the second is the one they cannot get anywhere
 * else: each issuer shows its own statement and none of them show the others.
 *
 * Subscriptions and one-off spending are counted together here on purpose.
 * They are separate tables because they are different kinds of fact, but a card
 * does not care about that distinction — ₹1,299 left the account either way.
 *
 * Pure. No imports.
 */

export type CardSpend = {
  /** "HDFC Visa ·4417", "Google Pay", or "Not recorded". */
  label: string;
  total: number;
  /** How many charges made it up, for "12 charges · ₹18,400". */
  count: number;
  /** Split, because "most of this card is subscriptions" is worth seeing. */
  fromSubscriptions: number;
  fromExpenses: number;
  /** Largest single merchant on this card, which is usually the surprise. */
  topMerchant: { name: string; amount: number } | null;
};

/** Where an unlabelled charge lands. Named rather than dropped: the money is real. */
export const UNKNOWN_CARD = 'Not recorded';

type Charged = {
  label: string | null;
  merchant: string;
  amount: number;
  kind: 'subscription' | 'expense';
};

/**
 * Roll a month of charges up by payment method, biggest first.
 *
 * The caller converts to one currency before this sees anything — mixing an
 * INR and a USD figure into one total is the recurring mistake this codebase
 * has made in four separate places, and the fix each time was to make the
 * conversion the caller's job.
 */
export function spendByCard(charges: Charged[]): CardSpend[] {
  const acc = new Map<string, CardSpend & { merchants: Map<string, number> }>();

  for (const c of charges) {
    const label = c.label?.trim() || UNKNOWN_CARD;
    let row = acc.get(label);
    if (!row) {
      row = {
        label,
        total: 0,
        count: 0,
        fromSubscriptions: 0,
        fromExpenses: 0,
        topMerchant: null,
        merchants: new Map(),
      };
      acc.set(label, row);
    }

    row.total += c.amount;
    row.count += 1;
    if (c.kind === 'subscription') row.fromSubscriptions += c.amount;
    else row.fromExpenses += c.amount;
    row.merchants.set(c.merchant, (row.merchants.get(c.merchant) ?? 0) + c.amount);
  }

  const out: CardSpend[] = [];
  for (const row of acc.values()) {
    let top: { name: string; amount: number } | null = null;
    for (const [name, amount] of row.merchants) {
      if (!top || amount > top.amount) top = { name, amount };
    }
    const { merchants: _drop, ...rest } = row;
    out.push({ ...rest, topMerchant: top });
  }

  return out.sort((a, b) => {
    // Unlabelled charges sink to the bottom whatever they total: it is a
    // bucket, not a card, and ranking it first would be a lie about a card.
    if (a.label === UNKNOWN_CARD) return 1;
    if (b.label === UNKNOWN_CARD) return -1;
    return b.total - a.total;
  });
}
