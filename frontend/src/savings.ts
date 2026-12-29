/**
 * Ways to spend less, worked out only from what the person has told the app.
 *
 * Every finding carries a yearly amount and the sum behind it, so it can be
 * checked. Nothing here relies on outside price lists: those go out of date,
 * and one wrong claim costs the trust the whole screen depends on.
 */

import type { PriceChange, Subscription } from './api';
import { monthlyCostOf } from './cycles';
import { findPriceRises } from './price-watch';
import { serviceNamed, SERVICES, type ServiceKind } from './services';
import { trialDaysLeft } from './trials';
import { isDormant, unusedFor, type UsageLog } from './usage';

export type SavingKind = 'trial' | 'unused' | 'price-rise' | 'paused' | 'overlap';

export type Saving = {
  /** The same on every run, so hiding one stays hidden. */
  id: string;
  kind: SavingKind;
  sub: Subscription;
  /** Per year, in the person's own currency. */
  annual: number;
  title: string;
  detail: string;
  /** Known from their own data, rather than something only they can judge. */
  certain: boolean;
};

type Audit = { savings: Saving[]; total: number };

/** Rupees a year. Smaller than this is not worth anyone's attention. */
const WORTH_MENTIONING = 100;

const OVERLAPS: Record<ServiceKind, string> = {
  video: 'video apps',
  music: 'music apps',
  storage: 'storage plans',
  ai: 'AI apps',
};

/** One subscription can match several findings; the most pressing one is shown. */
const PRIORITY: Record<SavingKind, number> = {
  trial: 4,
  unused: 3,
  'price-rise': 2,
  paused: 1,
  overlap: 0,
};

function kindOf(sub: Subscription): ServiceKind | undefined {
  const byName = serviceNamed(sub.name)?.kind;
  if (byName) return byName;
  return SERVICES.find((s) => s.domain && s.domain === sub.domain?.toLowerCase())?.kind;
}

export function runAudit(input: {
  subs: readonly Subscription[];
  changes: readonly PriceChange[];
  usage: UsageLog;
  /** Finding ids the person has hidden. */
  hidden: ReadonlySet<string>;
  convert: (amount: number, currency: string | undefined) => number;
  money: (amount: number) => string;
  today?: Date;
}): Audit {
  const { changes, usage, hidden, convert, money } = input;
  // An instalment has to be paid whatever it is worth.
  const subs = input.subs.filter((s) => !s.last_on);
  const today = input.today ?? new Date();
  const yearly = (s: Subscription): number => convert(monthlyCostOf(s), s.currency) * 12;
  const found: Saving[] = [];

  for (const rise of findPriceRises([...changes], [...subs])) {
    if (rise.sub.status !== 'active') continue;
    const annual = convert(rise.annualDelta, rise.sub.currency);
    found.push({
      id: `rise:${rise.change.id}`,
      kind: 'price-rise',
      sub: rise.sub,
      annual,
      title: `${rise.sub.name} went up ${rise.percent}%`,
      detail: `That is ${money(annual)} more a year. See if a cheaper plan is enough.`,
      certain: true,
    });
  }

  for (const sub of subs) {
    const annual = yearly(sub);

    if (sub.status === 'paused') {
      found.push({
        id: `paused:${sub.id}`,
        kind: 'paused',
        sub,
        annual,
        title: `Is ${sub.name} really stopped?`,
        detail: `You paused it here, but only ${sub.name} can stop the payments. It costs ${money(annual)} a year if it is still running.`,
        certain: false,
      });
    }
    if (sub.status !== 'active') continue;

    const left = trialDaysLeft(sub, today);
    if (left !== null && left >= 0) {
      const when = left === 0 ? 'today' : left === 1 ? 'tomorrow' : `in ${left} days`;
      found.push({
        id: `trial:${sub.id}`,
        kind: 'trial',
        sub,
        annual,
        title: `${sub.name} trial ends ${when}`,
        detail: `Cancel before then and you pay nothing. Keep it and it costs ${money(annual)} a year.`,
        certain: true,
      });
    }

    if (isDormant(usage, sub.id, today)) {
      const months = Math.max(1, Math.round((unusedFor(usage, sub.id, today) ?? 0) / 30));
      found.push({
        id: `unused:${sub.id}`,
        kind: 'unused',
        sub,
        annual,
        title: `You stopped using ${sub.name}`,
        detail: `You told us ${months === 1 ? 'a month' : `${months} months`} ago. It still costs ${money(annual)} a year.`,
        certain: true,
      });
    }
  }

  for (const kind of Object.keys(OVERLAPS) as ServiceKind[]) {
    const same = subs
      .filter((s) => s.status === 'active' && kindOf(s) === kind)
      .sort((a, b) => yearly(a) - yearly(b));
    if (same.length < 2) continue;
    const [cheapest, ...others] = same;
    found.push({
      id: `overlap:${cheapest.id}`,
      kind: 'overlap',
      sub: cheapest,
      annual: yearly(cheapest),
      title: `You pay for ${same.length} ${OVERLAPS[kind]}`,
      detail: `${cheapest.name} and ${others.map((s) => s.name).join(', ')} do a similar job. Without ${cheapest.name} you keep ${money(yearly(cheapest))} a year.`,
      certain: false,
    });
  }

  const floor = convert(WORTH_MENTIONING, 'INR');
  const best = new Map<string, Saving>();
  for (const s of found) {
    // A trial is worth mentioning at any price: cancelling costs nothing.
    if (hidden.has(s.id) || (s.kind !== 'trial' && s.annual < floor)) continue;
    const other = best.get(s.sub.id);
    // One per subscription, so the total never counts the same money twice.
    if (!other || PRIORITY[s.kind] > PRIORITY[other.kind]) best.set(s.sub.id, s);
  }

  const savings = [...best.values()].sort((a, b) => b.annual - a.annual);
  return { savings, total: savings.reduce((n, s) => n + s.annual, 0) };
}
