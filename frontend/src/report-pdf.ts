/**
 * The documents worth handing to someone: a month at a glance, a claim for
 * money spent on work, and what a friend still owes. Written as HTML, which the
 * phone turns into a PDF.
 *
 * Pure, so what lands in front of an accountant is covered by tests.
 */

import type { Loan } from './api';
import { categoryOf } from './categories';
import { shortDay, yearDay } from './labels';
import { owedOn } from './loans';
import { groupBy, sum, type Entry } from './month';

/** Names are typed by people, and `<` in one must not become markup. */
function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const STYLE = `
  @page { margin: 36px 40px; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif; color: #0F0E14; font-size: 13px; line-height: 1.5; margin: 0; }
  header { border-bottom: 3px solid #8B7CEB; padding-bottom: 14px; margin-bottom: 22px; }
  h1 { font-size: 24px; margin: 0; }
  h2 { font-size: 15px; margin: 26px 0 8px; }
  p { margin: 2px 0; color: #494656; }
  .total { font-size: 38px; font-weight: 800; color: #0F0E14; margin: 4px 0; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-size: 12px; color: #605D6B; font-weight: 600; padding: 6px 8px 6px 0; border-bottom: 1px solid #E4E1EE; }
  td { padding: 7px 8px 7px 0; border-bottom: 1px solid #EFEDF5; vertical-align: top; }
  tr { page-break-inside: avoid; }
  .n { text-align: right; padding-right: 0; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .bar { height: 8px; border-radius: 4px; }
  .sum td { font-weight: 700; border-bottom: 0; border-top: 2px solid #0F0E14; }
  .sign { margin-top: 56px; display: flex; gap: 48px; }
  .sign div { flex: 1; border-top: 1px solid #0F0E14; padding-top: 6px; color: #494656; }
  footer { margin-top: 32px; font-size: 11px; color: #605D6B; }
`;

const page = (title: string, body: string): string =>
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${STYLE}</style></head><body>${body}<footer>Made with SubOrganizer, suborganizer.com</footer></body></html>`;

type Common = {
  /** Already limited to the period, newest first. */
  entries: readonly Entry[];
  /** "December 2026". */
  period: string;
  person: string;
  money: (amount: number) => string;
};

function paymentsTable(entries: readonly Entry[], money: Common['money']): string {
  const rows = [...entries].reverse().map((e) =>
    `<tr><td>${shortDay(e.on)}</td><td>${esc(e.name)}</td><td>${categoryOf(e.category).label}</td><td>${esc(e.method)}</td><td class="n">${esc(money(e.amount))}</td></tr>`);
  return `<table><thead><tr><th>Date</th><th>What</th><th>Category</th><th>Paid with</th><th class="n">Amount</th></tr></thead><tbody>${rows.join('')}<tr class="sum"><td colspan="4">Total</td><td class="n">${esc(money(sum(entries)))}</td></tr></tbody></table>`;
}

function sharesTable(
  slices: readonly { name: string; amount: number; colour: string }[],
  money: Common['money'],
): string {
  const total = Math.max(1, sum(slices));
  const rows = slices.map(({ name, amount, colour }) => {
    const share = Math.round((amount / total) * 100);
    return `<tr><td style="width:28%">${esc(name)}</td><td><div class="bar" style="width:${Math.max(1, share)}%;background:${colour}"></div></td><td class="n" style="width:10%">${share}%</td><td class="n" style="width:20%">${esc(money(amount))}</td></tr>`;
  });
  return `<table><tbody>${rows.join('')}</tbody></table>`;
}

export function monthReportHtml({ entries, period, person, money, versus }: Common & {
  /** "₹2,100 less than November", when there is a month to compare with. */
  versus: string | null;
}): string {
  const repeating = sum(entries.filter((e) => e.kind === 'subscription'));
  const title = `Spending report, ${period}`;
  return page(title, `
    <header><h1>${esc(title)}</h1><p>${esc(person)}</p></header>
    <p>Total spent</p>
    <div class="total">${esc(money(sum(entries)))}</div>
    <p>${esc(money(sum(entries) - repeating))} on everyday spending and ${esc(money(repeating))} on subscriptions and bills.</p>
    ${versus ? `<p>${esc(versus)}.</p>` : ''}
    <h2>Where it went</h2>
    ${sharesTable(groupBy(entries, (e) => e.category).map((g) => ({
      name: categoryOf(g.key).label, amount: g.amount, colour: categoryOf(g.key).light,
    })), money)}
    <h2>How it was paid</h2>
    ${sharesTable(groupBy(entries, (e) => e.method).map((g) => ({
      name: g.key, amount: g.amount, colour: '#8B7CEB',
    })), money)}
    <h2>Every payment</h2>
    ${paymentsTable(entries, money)}
  `);
}

export function workClaimHtml({ entries, period, person, money }: Common): string {
  const title = `Work expense claim, ${period}`;
  return page(title, `
    <header><h1>${esc(title)}</h1><p>Claimed by ${esc(person)}</p></header>
    <p>Amount to be paid back</p>
    <div class="total">${esc(money(sum(entries)))}</div>
    <p>${entries.length} ${entries.length === 1 ? 'payment' : 'payments'} made for work.</p>
    <h2>Payments</h2>
    ${paymentsTable(entries, money)}
    <div class="sign"><div>Signature</div><div>Approved by</div></div>
  `);
}

/**
 * Everything between two people, lent and borrowed, and what is left to pay.
 * What adds to the debt is plain and what takes it down has a minus.
 */
export function statementHtml({ loans, person, owner, money, convert, today }: {
  loans: readonly Loan[];
  person: string;
  owner: string;
  money: Common['money'];
  convert: (amount: number, currency: string) => number;
  /** `YYYY-MM-DD`. */
  today: string;
}): string {
  const lines = loans.flatMap((l) => {
    const lent = l.direction === 'lent';
    const [giver, taker] = lent ? [owner, person] : [person, owner];
    const worth = (n: number): number => convert(lent ? n : -n, l.currency);
    const unpaid = l.amount - sum(l.repayments);
    return [
      { on: l.given_on, what: `${giver} gave ${taker}${l.note ? `, ${l.note}` : ''}`, by: l.payment_method, amount: worth(l.amount) },
      ...l.repayments.map((r) => ({ on: r.paid_on, what: `${taker} gave back`, by: r.payment_method, amount: worth(-r.amount) })),
      ...(l.closed_on ? [{ on: l.closed_on, what: 'Written off', by: null, amount: worth(-unpaid) }] : []),
    ];
  }).sort((a, b) => a.on.localeCompare(b.on));

  // Above nothing the other person owes, and below it the owner does.
  // Not a sum of the lines, where each converted amount was rounded by itself.
  const net = Math.round(sum(loans.map((l) => ({ amount: convert(l.direction === 'lent' ? owedOn(l) : -owedOn(l), l.currency) }))) * 100) / 100;
  const towards = net < 0 || (net === 0 && loans[0]?.direction === 'borrowed') ? -1 : 1;
  const left = Math.abs(net);
  const rows = lines.map((x) =>
    `<tr><td>${yearDay(x.on)}</td><td>${esc(x.what)}</td><td>${esc(x.by ?? '')}</td><td class="n">${esc(money(x.amount * towards))}</td></tr>`);
  return page(`Account of ${person}`, `
    <header><h1>${esc(owner)} and ${esc(person)}</h1><p>As of ${yearDay(today)}</p></header>
    <p>${left > 0 ? `${esc(towards > 0 ? person : owner)} still has to give back` : 'All settled'}</p>
    <div class="total">${esc(money(left))}</div>
    <h2>What was given and returned</h2>
    <table><thead><tr><th>Date</th><th>What</th><th>Paid with</th><th class="n">Amount</th></tr></thead><tbody>${rows.join('')}<tr class="sum"><td colspan="3">Left to give back</td><td class="n">${esc(money(left))}</td></tr></tbody></table>
  `);
}
