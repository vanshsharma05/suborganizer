/**
 * Getting the data back out.
 *
 * People will not put a year of their spending into an app they cannot get it
 * out of, and they are right not to. Export is not a power-user feature; it is
 * the thing that makes the rest of the app safe to commit to.
 *
 * Two formats, for two different questions. CSV is for "give me everything, I
 * have a spreadsheet". The summary is for "what did this month look like",
 * which is what actually gets shared with a partner or an accountant.
 *
 * Pure. No imports.
 */

export type ExportRow = {
  kind: 'subscription' | 'expense';
  name: string;
  amount: number;
  currency: string;
  category: string;
  /** ISO yyyy-mm-dd: the renewal for a subscription, the day for an expense. */
  date: string;
  paymentMethod?: string | null;
  status?: string | null;
  cycle?: string | null;
};

/**
 * Quote a CSV field, and defuse it.
 *
 * The quoting half is ordinary: wrap in quotes, double any quote inside.
 *
 * The other half is not optional. A cell beginning `=`, `+`, `-` or `@` is
 * treated as a formula by Excel, Sheets and LibreOffice, so a merchant called
 * `=HYPERLINK("http://evil","click")` becomes live content in the user's
 * spreadsheet — and merchant names in this app come from scanned email, which
 * is to say from strangers. Prefixing a single quote is the standard defusal
 * and is invisible in every spreadsheet that opens it.
 */
function cell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

const HEADERS = [
  'Type', 'Name', 'Amount', 'Currency', 'Category',
  'Date', 'Payment method', 'Status', 'Billing cycle',
];

export function toCSV(rows: ExportRow[]): string {
  const lines = [HEADERS.map(cell).join(',')];
  for (const r of rows) {
    lines.push([
      cell(r.kind === 'subscription' ? 'Subscription' : 'Expense'),
      cell(r.name),
      cell(r.amount.toFixed(2)),
      cell(r.currency),
      cell(r.category),
      cell(r.date),
      cell(r.paymentMethod ?? ''),
      cell(r.status ?? ''),
      cell(r.cycle ?? ''),
    ].join(','));
  }
  // Trailing newline: without it, some tools drop the last row.
  return `${lines.join('\r\n')}\r\n`;
}

export type MonthSummary = {
  monthLabel: string;
  spent: number;
  subscriptionCost: number;
  total: number;
  byCategory: [string, number][];
  topMerchants: [string, number][];
  transactionCount: number;
  budget: number | null;
};

/**
 * The month as a few lines of plain text.
 *
 * Plain text rather than a generated PDF because this gets pasted into
 * WhatsApp, and a PDF of six numbers is a worse object than the six numbers.
 */
export function monthlyReport(s: MonthSummary, fmt: (n: number) => string): string {
  const out: string[] = [`SubOrganizer — ${s.monthLabel}`, ''];

  out.push(`Total          ${fmt(s.total)}`);
  out.push(`  Spending     ${fmt(s.spent)}  (${s.transactionCount} transaction${s.transactionCount === 1 ? '' : 's'})`);
  out.push(`  Subscriptions ${fmt(s.subscriptionCost)}`);

  if (s.budget !== null) {
    const diff = s.budget - s.total;
    out.push('');
    out.push(diff >= 0
      ? `Budget ${fmt(s.budget)} — under by ${fmt(diff)}`
      : `Budget ${fmt(s.budget)} — over by ${fmt(-diff)}`);
  }

  if (s.byCategory.length > 0) {
    out.push('', 'Where it went');
    for (const [category, amount] of s.byCategory.slice(0, 6)) {
      const share = s.total > 0 ? Math.round((amount / s.total) * 100) : 0;
      out.push(`  ${category.padEnd(14)} ${fmt(amount).padStart(10)}  ${share}%`);
    }
  }

  if (s.topMerchants.length > 0) {
    out.push('', 'Biggest');
    for (const [name, amount] of s.topMerchants.slice(0, 5)) {
      out.push(`  ${name.padEnd(14)} ${fmt(amount).padStart(10)}`);
    }
  }

  return out.join('\n');
}

/** A filename that sorts chronologically and survives every filesystem. */
export function exportFilename(kind: 'all' | 'expenses', monthISO?: string): string {
  const stamp = monthISO ?? new Date().toISOString().slice(0, 10);
  return `suborganizer-${kind}-${stamp}.csv`;
}
