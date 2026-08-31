/**
 * A second pass over the mailbox, for spending rather than subscriptions.
 *
 * Deliberately separate from `scanGmail`. The subscription scan's whole design
 * is to *exclude* banks — they are the loudest senders in an Indian mailbox and
 * every one fetched is a slot a real receipt does not get. Widening that query
 * to also catch transactions would trade away the accuracy the product is sold
 * on, so this asks its own question instead.
 *
 * The two passes share the mailbox, the token and the HTTP client, and nothing
 * else. Changing this file cannot make the subscription scan worse.
 */

import { accessTokenFor, listMailboxes } from './auth';
import { fetchHeaders, searchMessageIds } from './client';
import { parseExpense, type ExpenseCandidate } from './expenses';

/**
 * Senders worth asking about.
 *
 * Every one of these is already in `IGNORED_DOMAINS` in classify.ts, which is
 * the point: that list is the app's existing answer to "who sends transaction
 * mail", and it was built from real Indian mailboxes. Reusing the names rather
 * than re-deriving them keeps the two in step.
 */
const BANKS = [
  'hdfcbank.net', 'hdfcbank.com', 'icicibank.com', 'axisbank.com', 'sbi.co.in',
  'sbicard.com', 'kotak.com', 'yesbank.in', 'idfcfirstbank.com', 'rblbank.com',
  'indusind.com', 'federalbank.co.in', 'bankofbaroda.in', 'pnbindia.in',
  'canarabank.com', 'unionbankofindia.co.in', 'aubank.in', 'bandhanbank.com',
  'americanexpress.com', 'aexp.com', 'citibank.com', 'sc.com', 'hsbc.co.in',
  'onecard.app', 'cred.club', 'jupiter.money', 'slicepay.in', 'fi.money',
  'paytm.com', 'phonepe.com', 'mobikwik.com', 'freecharge.com',
  'chase.com', 'bankofamerica.com', 'wellsfargo.com', 'capitalone.com',
];

/**
 * Words that appear in a transaction alert and not in the rest of a bank's
 * output.
 *
 * Gmail's search is a coarse filter and it is meant to be: `parseExpense` does
 * the real refusing. What this has to do is keep the fetch budget off the
 * marketing mail, the statements and the KYC reminders, which is most of what
 * a bank sends.
 */
const WORDS = ['debited', 'spent', 'transaction', 'purchase', 'paid'];

export type ExpenseScanOptions = {
  /** How far back to look. Three months by default: a ledger, not an archive. */
  window?: string;
  /** Hard cap on messages examined, across all mailboxes. */
  max?: number;
  onProgress?: (p: { stage: 'searching' | 'reading'; done: number; total: number }) => void;
  signal?: { aborted: boolean };
};

export type ExpenseScanResult = {
  candidates: ExpenseCandidate[];
  /** Messages looked at, so the UI can say "nothing found in 240 emails". */
  examined: number;
};

export function buildExpenseQuery(window: string): string {
  const from = BANKS.map((d) => `from:${d}`).join(' OR ');
  const words = WORDS.join(' OR ');
  // -category:promotions drops the offers banks send from the same domains,
  // which is the bulk of their volume and none of their transactions.
  return `(${from}) (${words}) ${window} -category:promotions`;
}

/**
 * Transactions found in the connected mailboxes.
 *
 * Returns candidates rather than writing anything. Importing is the caller's
 * decision and the user's: an expense the app invented is worse than one it
 * missed, so nothing lands in the ledger without being seen first.
 */
export async function scanExpenses(
  options: ExpenseScanOptions = {},
): Promise<ExpenseScanResult> {
  const { window = 'newer_than:3m', max = 400, onProgress, signal } = options;

  const mailboxes = await listMailboxes();
  if (mailboxes.length === 0) return { candidates: [], examined: 0 };

  const query = buildExpenseQuery(window);
  const seen = new Set<string>();
  const candidates: ExpenseCandidate[] = [];
  let examined = 0;

  // Split the budget across mailboxes rather than letting the first one spend
  // it all — someone with a personal and a work inbox should get both read.
  const perBox = Math.max(1, Math.floor(max / mailboxes.length));

  for (const mailbox of mailboxes) {
    if (signal?.aborted) break;

    const token = await accessTokenFor(mailbox);
    onProgress?.({ stage: 'searching', done: 0, total: perBox });

    const ids = await searchMessageIds(token, query, perBox, (found) =>
      onProgress?.({ stage: 'searching', done: found, total: perBox }),
    );
    if (ids.length === 0) continue;

    const headers = await fetchHeaders(token, ids, (done) =>
      onProgress?.({ stage: 'reading', done, total: ids.length }),
    );

    for (const h of headers) {
      examined += 1;
      const found = parseExpense({
        messageId: h.id,
        subject: h.subject,
        snippet: h.snippet,
        date: h.internalDate,
      });
      /*
       * Deduped on the message id and nothing else.
       *
       * This used to key on merchant + amount + date, to catch the same alert
       * appearing in two connected inboxes. That collapsed two genuine
       * purchases into one whenever they matched - two coffees on the same day
       * at the same price is an ordinary Tuesday, and one of them would have
       * vanished. Under-counting spending is the exact failure an expense
       * tracker exists to prevent.
       *
       * The case it was guarding against needs someone to forward bank mail
       * between their own mailboxes, which is rare, and costs one duplicate
       * row the user can delete.
       */
      if (found && !seen.has(found.messageId)) {
        seen.add(found.messageId);
        candidates.push(found);
      }
    }
  }

  candidates.sort((a, b) => (a.spentOn < b.spentOn ? 1 : -1));
  return { candidates, examined };
}
