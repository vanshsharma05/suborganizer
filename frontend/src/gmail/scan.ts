/**
 * Reads a mailbox and works out what the user is actually subscribed to.
 *
 * The pipeline is four passes:
 *   1. search   — Gmail query for anything billing-shaped
 *   2. classify — each email becomes one typed event (start / charge / cancel …)
 *   3. group    — events are bucketed by merchant
 *   4. resolve  — the events for a merchant are replayed in date order
 *
 * Step 4 is the whole point. A single email cannot tell you whether someone
 * still pays for Netflix; the *sequence* can. Replaying it means a cancellation
 * followed by a fresh signup reads as active again, which is exactly how people
 * actually use subscriptions — quit in April, come back in September.
 */

import { Subscription } from '../api';
import { anchorDayOf, currentRenewal } from '../cycles';
import { toISODate, todayISO } from '../dates';
import { accessTokenFor, listMailboxes } from './auth';
import { fetchBodies, fetchHeaders, GmailHeaders, searchMessageIds } from './client';
import { detectPaymentMethod, type PaymentMethod } from './payment-method';
import {
  classify,
  Cycle,
  cycleFromGaps,
  cycleFromText,
  CYCLE_DAYS,
  EventKind,
  extractMoney,
  guessCategory,
  isAggregator,
  isBankingNoise,
  isIgnoredSender,
  isPaymentProcessor,
  lookupMerchant,
  queryExcludableDomains,
  merchantFromSubject,
  Money,
  parseSender,
  prettyName,
} from './classify';

// --------------------------------------------------------------- tuning --

/**
 * A charge that lands within a week of a cancellation is the final settlement,
 * not a resubscription. Without this every cancelled service would flip back to
 * active on its own closing invoice.
 */
const RESTART_GRACE_DAYS = 7;

/** Beyond two missed cycles the subscription is treated as probably dead. */
const DORMANT_CYCLES = 2;
const DORMANT_GRACE_DAYS = 20;

/** Wording that states outright that a charge repeats. */
const RECURRING_WORDS =
  /\b(?:subscription|membership|auto[\s-]?renew|renews?|renewal|recurring|monthly|yearly|annual|per\s+month|per\s+year|\/\s*(?:mo|yr)\b)/i;

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------- types --

export type ScanDepth = 'quick' | 'deep';

export type ScanEvent = {
  messageId: string;
  kind: EventKind;
  /** Which rule fired, so the UI can justify the verdict. */
  label: string;
  date: number;
  subject: string;
  senderEmail: string;
  money?: Money;
  /** The mail said outright that the charge repeats (subject or snippet). */
  recurring: boolean;
  /** How the money left, when the mail says. See payment-method.ts. */
  payment?: PaymentMethod;
  /** Which connected inbox this came from, for the "found in" line. */
  mailbox?: string;
};

export type Candidate = {
  key: string;
  name: string;
  domain?: string;
  category: string;
  amount?: number;
  currency: string;
  billing_cycle: Cycle;
  next_renewal: string;
  /**
   * The day of the month the merchant bills on, from the charge this was
   * projected from.
   *
   * Carried separately because `next_renewal` cannot be trusted to still hold
   * it: if the projection stops on a clamped month — last charge 31 January,
   * scan run in mid-February — the date reads 28, and deriving the anchor from
   * it at save time reintroduces exactly the drift the projection just avoided.
   */
  anchor_day?: number | null;

  /** Where the timeline replay landed. */
  status: 'active' | 'cancelled';
  /** True when a start or charge came in after a cancellation. */
  resubscribed: boolean;
  /** No charge for two-plus cycles — still "active" but probably not really. */
  dormant: boolean;
  lastPaymentFailed: boolean;
  priceChanged: boolean;

  cancelledAt?: number;
  restartedAt?: number;
  lastChargeAt?: number;

  confidence: 'high' | 'medium' | 'low';
  reasons: string[];
  events: ScanEvent[];

  /**
   * How this is paid for, from the most recent receipt that said.
   *
   * Taken from the newest rather than merged across all of them, because people
   * change card and the current one is the answer to "what do I cancel".
   */
  payment?: PaymentMethod;
  /** Which connected inboxes this was found in — often more than one. */
  mailboxes: string[];

  /** Set when this merchant is already in the user's subscription list. */
  existingId?: string;
  existingStatus?: Subscription['status'];
  /** How the mailbox disagrees with what the app currently stores. */
  drift?: 'cancelled-in-gmail' | 'active-again' | 'amount-changed';
};

export type ScanProgress = {
  stage: 'searching' | 'reading' | 'details' | 'resolving';
  done: number;
  total: number;
  /** Which inbox is being read, and where it sits in the queue. */
  mailbox?: string;
  mailboxIndex?: number;
  mailboxCount?: number;
};

export type ScanResult = {
  candidates: Candidate[];
  messagesScanned: number;
  eventsFound: number;
  scannedAt: number;
  /** Addresses that were read successfully. */
  mailboxesScanned: string[];
  /**
   * Inboxes that could not be read, with why.
   *
   * A revoked grant on one address must not sink the whole scan — the other
   * inboxes still hold real subscriptions, and reporting nothing because one
   * connection lapsed is the least useful thing the scan could do.
   */
  mailboxesFailed: { email: string; reason: string }[];
};

export type ScanOptions = {
  depth?: ScanDepth;
  existing?: Subscription[];
  onProgress?: (p: ScanProgress) => void;
  signal?: { cancelled: boolean };
};

const DEPTHS: Record<ScanDepth, { window: string; max: number; bodies: number }> = {
  // 15 months, not 12: a yearly plan billed once a year needs a window longer
  // than the cycle for two charges to fall inside it, which is what lets the
  // gap measurement conclude "yearly" instead of guessing.
  quick: { window: 'newer_than:15m', max: 300, bodies: 30 },
  deep: { window: 'newer_than:3y', max: 800, bodies: 80 },
};

/**
 * Recall matters more than precision here — a subscription missed at this step
 * can never be found later, while noise still has to survive classification.
 *
 * But the message cap is a real budget: terms like "welcome to" and "plan"
 * match every newsletter ever sent and were crowding genuine billing mail out
 * of the results, so they are deliberately absent.
 */
/**
 * How much of the query may be spent excluding noisy senders.
 *
 * Gmail rejects an over-long `q`, and a rejected query fails the entire scan —
 * so this is a hard budget rather than a hope. The exclusions are worth having
 * but not worth risking the scan for, and they are appended last so a truncated
 * list costs a little precision instead of everything.
 */
const EXCLUDE_BUDGET = 900;

function buildQuery(window: string): string {
  const terms = [
    'subscription', 'subscriptions', 'membership', 'member',
    'receipt', 'invoice', 'billing', 'billed', 'charged',
    'renewal', 'renewed', 'renews', '"auto-renew"', '"auto renewal"',
    '"free trial"', '"trial ends"',
    '"payment received"', '"payment successful"', '"payment failed"',
    '"monthly payment"', '"yearly payment"', '"annual payment"',
    '"payment to"', '"thanks for your payment"',
    'cancelled', 'canceled', '"sorry to see you go"',
  ];
  const base = `${window} -in:spam -in:trash {${terms.join(' ')}}`;

  /*
   * Banks and card issuers are dropped at the source rather than after fetching.
   *
   * The message cap is a real budget — 300 on a quick scan — and for an Indian
   * mailbox the loudest senders matching "payment received" and "billed" are
   * HDFC, ICICI, CRED and the rest. They were being fetched, classified, and
   * thrown away by isIgnoredSender, having already displaced genuine receipts
   * from the cap. A subscription that falls outside it is never seen at all.
   *
   * Excluding them makes the scan both faster and more accurate, which is rare
   * enough to be worth the extra line.
   */
  let exclusions = '';
  for (const domain of queryExcludableDomains()) {
    const next = `${exclusions} -from:${domain}`;
    if (next.length > EXCLUDE_BUDGET) break;
    exclusions = next;
  }

  return `${base}${exclusions}`;
}

// ----------------------------------------------------------------- scan --

export async function scanGmail(options: ScanOptions = {}): Promise<ScanResult> {
  const { depth = 'quick', existing = [], onProgress, signal } = options;
  const plan = DEPTHS[depth];

  const mailboxes = await listMailboxes();
  if (mailboxes.length === 0) throw new Error('Gmail is not connected');

  const abortIfCancelled = () => {
    if (signal?.cancelled) throw new ScanCancelled();
  };

  /**
   * Reports progress, then gives the scan a chance to stop.
   *
   * The checks below sit between the phases, which meant Cancel was only
   * observed once a whole phase had finished. On a deep scan that is up to 800
   * headers: the button did nothing for several seconds and then everything
   * vanished at once, which reads as a frozen app rather than a cancelled job.
   *
   * These callbacks fire per completed page or message, so throwing from here
   * stops within one request instead. The throw rejects the pool runner it came
   * from, Promise.all rejects, and it arrives at the ScanCancelled branch below
   * like any other cancellation.
   *
   * Requests already in flight are not killed — they finish and their results
   * are dropped. Each is capped by the client's own timeout, so nothing outlives
   * the scan for long, and abandoning a read-only GET costs nothing but the
   * bytes. Actually aborting them would mean threading an AbortSignal through
   * every call in client.ts, which buys a fraction of a second here.
   */
  const report = (p: ScanProgress): void => {
    onProgress?.(p);
    abortIfCancelled();
  };

  /*
   * One group map across every inbox.
   *
   * This is what makes multiple mailboxes actually work rather than merely run
   * twice. A subscription whose receipts arrive at the work address and whose
   * cancellation went to the personal one is a single subscription, and only a
   * shared map lets the timeline replay see both halves. Scanning separately
   * and concatenating would report it twice, once active and once cancelled,
   * and both would be wrong.
   */
  const groups = new Map<string, GroupDraft>();
  const mailboxesScanned: string[] = [];
  const mailboxesFailed: { email: string; reason: string }[] = [];
  let messagesScanned = 0;

  for (const [index, mailbox] of mailboxes.entries()) {
    const label = mailbox.email ?? 'inbox';
    const where = { mailbox: label, mailboxIndex: index + 1, mailboxCount: mailboxes.length };

    let token: string;
    try {
      token = await accessTokenFor(mailbox);
    } catch (e) {
      // One lapsed grant must not sink the scan. The other inboxes still hold
      // real subscriptions, and returning nothing because one connection
      // expired is the least useful thing this could do.
      mailboxesFailed.push({
        email: label,
        reason: e instanceof Error ? e.message : 'Could not read this inbox.',
      });
      continue;
    }

    try {
      // 1. search
      onProgress?.({ stage: 'searching', done: 0, total: plan.max, ...where });
      const ids = await searchMessageIds(token, buildQuery(plan.window), plan.max, (found) => {
        report({ stage: 'searching', done: found, total: plan.max, ...where });
      });
      abortIfCancelled();

      // 2. headers
      onProgress?.({ stage: 'reading', done: 0, total: ids.length, ...where });
      const messages = await fetchHeaders(token, ids, (done) => {
        report({ stage: 'reading', done, total: ids.length, ...where });
      });
      abortIfCancelled();
      messagesScanned += messages.length;

      // 3. classify into the shared map
      for (const msg of messages) collectEvent(msg, groups, label);

      // 4. fill in missing amounts and payment methods from message bodies
      const needBody = pickMessagesNeedingBody(groups, plan.bodies, ids);
      if (needBody.length) {
        onProgress?.({ stage: 'details', done: 0, total: needBody.length, ...where });
        const bodies = await fetchBodies(token, needBody, (done) => {
          report({ stage: 'details', done, total: needBody.length, ...where });
        });
        applyBodyDetails(groups, bodies);
      }
      abortIfCancelled();

      mailboxesScanned.push(label);
    } catch (e) {
      if (e instanceof ScanCancelled) throw e;
      mailboxesFailed.push({
        email: label,
        reason: e instanceof Error ? e.message : 'Could not read this inbox.',
      });
    }
  }

  // Every inbox failed — that is a failure, not an empty result. Saying "no
  // subscriptions found" when nothing could be read is a lie about their money.
  if (mailboxesScanned.length === 0) {
    throw new Error(
      mailboxesFailed[0]?.reason ?? 'None of your connected inboxes could be read.',
    );
  }

  // 5. resolve
  onProgress?.({ stage: 'resolving', done: 0, total: groups.size });
  const candidates: Candidate[] = [];
  let resolved = 0;
  for (const group of groups.values()) {
    const candidate = resolveGroup(group);
    if (candidate) candidates.push(candidate);
    onProgress?.({ stage: 'resolving', done: ++resolved, total: groups.size });
  }

  matchAgainstExisting(candidates, existing);

  candidates.sort((a, b) => {
    const rank = { high: 0, medium: 1, low: 2 } as const;
    if (rank[a.confidence] !== rank[b.confidence]) return rank[a.confidence] - rank[b.confidence];
    return (b.lastChargeAt ?? 0) - (a.lastChargeAt ?? 0);
  });

  return {
    candidates,
    messagesScanned,
    eventsFound: candidates.reduce((n, c) => n + c.events.length, 0),
    scannedAt: Date.now(),
    mailboxesScanned,
    mailboxesFailed,
  };
}

export class ScanCancelled extends Error {
  constructor() {
    super('Scan cancelled');
    this.name = 'ScanCancelled';
  }
}

// -------------------------------------------------------------- grouping --

export type GroupDraft = {
  key: string;
  name: string;
  domain?: string;
  category?: string;
  knownMerchant: boolean;
  events: ScanEvent[];
};

function collectEvent(
  msg: GmailHeaders,
  groups: Map<string, GroupDraft>,
  mailbox?: string,
): void {
  const sender = parseSender(msg.from);
  if (!sender.domain) return;

  const merchant = lookupMerchant(sender);
  if (isIgnoredSender(sender, Boolean(merchant))) return;

  const haystack = `${msg.subject} ${msg.snippet}`;

  // A credit-card bill recurs monthly, states an amount and says "payment
  // received", so it reads as a subscription charge on wording alone. Known
  // subscription brands are exempt — this only filters unrecognised senders.
  if (!merchant && isBankingNoise(haystack)) return;

  // Noisy senders only count when the mail is about the thing they bill for.
  if (merchant?.requires && !merchant.requires.test(haystack)) return;

  const verdict = classify(msg.subject, msg.snippet);
  if (!verdict) return;

  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

  let key: string;
  let name: string;
  let domain: string | undefined;
  // True when the catalog's brand name should win over what we parsed. It must
  // not for aggregators: the catalog says "YouTube", but the subscription is to
  // a particular channel.
  let preferCatalogName = true;

  if (isPaymentProcessor(sender)) {
    // A processor's own domain is meaningless as a merchant, so use the name it
    // printed in the subject; if there is none, the event is unattributable.
    const billed = merchantFromSubject(msg.subject);
    if (!billed) return;
    key = `name:${slug(billed)}`;
    name = billed;
    preferCatalogName = false;
  } else if (isAggregator(sender) && merchantFromSubject(msg.subject)) {
    // One candidate per channel or creator rather than everything collapsed
    // into a single "YouTube" row.
    const product = merchantFromSubject(msg.subject)!;
    key = `${sender.domain}:${slug(product)}`;
    name = product;
    domain = sender.domain;
    preferCatalogName = false;
  } else {
    key = `domain:${sender.domain}`;
    name = merchant?.name ?? prettyName(sender);
    domain = sender.domain;
  }

  const group = groups.get(key) ?? {
    key,
    name,
    domain,
    category: merchant?.category,
    knownMerchant: Boolean(merchant),
    events: [],
  };

  // A catalog name beats one scraped from a display name.
  if (merchant) {
    if (preferCatalogName) group.name = merchant.name;
    group.category ??= merchant.category;
    group.knownMerchant = true;
  }
  group.domain ??= domain;

  group.events.push({
    messageId: msg.id,
    kind: verdict.kind,
    label: verdict.label,
    date: msg.internalDate || Date.now(),
    subject: msg.subject,
    senderEmail: sender.email,
    money: extractMoney(msg.subject) ?? extractMoney(msg.snippet),
    // Judged on the snippet too, not just the subject: "Your receipt" says
    // nothing, while the body under it says "monthly plan".
    recurring: RECURRING_WORDS.test(haystack),
    // The snippet occasionally carries it ("Paid with Visa ···· 4242"); the
    // body pass fills in the rest.
    payment: detectPaymentMethod(haystack) ?? undefined,
    mailbox,
  });

  groups.set(key, group);
}

/**
 * Bodies are fetched only where they can change the outcome: a merchant with a
 * charge but no price yet, or none whose payment method is known. Everything
 * else would be bandwidth spent to learn nothing.
 *
 * `available` is the id list for the inbox currently being read. Groups now
 * span several inboxes, so without it this would ask one mailbox for messages
 * that live in another — every one a wasted request and a 404.
 */
function pickMessagesNeedingBody(
  groups: Map<string, GroupDraft>,
  limit: number,
  available: readonly string[],
): string[] {
  const here = new Set(available);
  const wanted: { id: string; date: number }[] = [];

  /*
   * Round-robin across merchants, not newest-first across everything.
   *
   * The budget used to be spent by global date: two candidates were collected
   * per group, then the whole pile was sorted newest-first and the top `limit`
   * taken. That hands the entire budget to whoever emails most. A service
   * charging weekly produces four receipts a month; one charging yearly
   * produces one. Sorted together, the weekly merchant's receipts fill the list
   * and the yearly plan never gets a body fetched at all.
   *
   * No body means no amount, which means the subscription is imported at zero
   * with `low` confidence — and yearly plans are the expensive ones, the ones
   * people genuinely forget, and the ones the savings audit has the most to say
   * about. The budget was being spent in exact inverse proportion to value.
   *
   * So: every group gets its best candidate before any group gets its second.
   * The same 30 fetches now cover 30 merchants instead of 15 merchants twice.
   * Within a round it is still newest-first, because the most recent receipt is
   * the one that prices the plan as it stands today.
   */
  const perGroup: { picks: { id: string; date: number }[]; unpriced: boolean }[] = [];

  for (const group of groups.values()) {
    const pricedAlready = group.events.some((e) => e.money);
    const paymentKnown = group.events.some((e) => e.payment);
    if (pricedAlready && paymentKnown) continue;

    const payments = group.events
      .filter((e) => (e.kind === 'charge' || e.kind === 'start') && here.has(e.messageId))
      .sort((a, b) => b.date - a.date);

    // Two is enough to price a plan: the latest charge, and one to compare it
    // against. A third would buy nothing the gap measurement does not already
    // get from the headers.
    const picks = payments.slice(0, 2).map((e) => ({ id: e.messageId, date: e.date }));
    if (picks.length) perGroup.push({ picks, unpriced: !pricedAlready });
  }

  /*
   * Groups with no amount at all go first.
   *
   * A group that already holds an amount from a subject line is here only for
   * its payment method, which is a nicety. A group with nothing imports at zero
   * unless this pass rescues it, so it has the stronger claim on a scarce fetch.
   */
  perGroup.sort((a, b) => Number(b.unpriced) - Number(a.unpriced));

  for (let round = 0; wanted.length < limit; round++) {
    let placed = false;
    for (const { picks } of perGroup) {
      if (round >= picks.length) continue;
      wanted.push(picks[round]);
      placed = true;
      if (wanted.length >= limit) break;
    }
    if (!placed) break; // every group exhausted before the budget was
  }

  // Newest first so the most informative bodies arrive while the progress bar
  // is still moving, and a cancelled scan keeps the useful half.
  return wanted.sort((a, b) => b.date - a.date).map((w) => w.id);
}

/**
 * Reads what the headers could not: the amount, and how it was paid.
 *
 * The payment method almost always lives in the body rather than the subject —
 * "Visa ···· 4242" is not something a sender puts in a subject line — which is
 * why this pass exists at all for it.
 */
function applyBodyDetails(groups: Map<string, GroupDraft>, bodies: Map<string, string>): void {
  for (const group of groups.values()) {
    for (const event of group.events) {
      const body = bodies.get(event.messageId);
      if (!body) continue;
      if (!event.money) event.money = extractMoney(body);
      if (!event.payment) event.payment = detectPaymentMethod(body) ?? undefined;
    }
  }
}

// -------------------------------------------------------------- resolving --

/**
 * Replay one merchant's events oldest-first and let the last decisive one win.
 *
 * cancel            -> cancelled
 * start after that  -> active again (they came back)
 * charge after that -> active again, unless it is the closing invoice
 *
 * Exported because this is the one function whose behaviour a user will argue
 * with, so it needs to be callable on its own with a handful of fake events.
 */
export function resolveGroup(group: GroupDraft): Candidate | null {
  const events = [...group.events].sort((a, b) => a.date - b.date);

  // A lone renewal notice or price-change email is chatter, not proof of a
  // subscription — something must have started or been paid for.
  const chargeEvents = events.filter((e) => e.kind === 'charge');
  const startEvents = events.filter((e) => e.kind === 'start');
  if (!chargeEvents.length && !startEvents.length) return null;

  const text = events.map((e) => e.subject).join(' ');

  // Unknown senders must say somewhere that the charge repeats. A receipt from
  // a shop nobody recognises is far more likely a one-off purchase, and those
  // false positives are what make a scan feel like it invents things. Repeat
  // charges alone are not enough — ordering twice from the same shop looks
  // identical to monthly billing. Catalog brands skip this: a Netflix receipt
  // means what it says.
  if (!group.knownMerchant && !events.some((e) => e.recurring)) return null;

  let status: 'active' | 'cancelled' = 'active';
  let cancelledAt: number | undefined;
  let restartedAt: number | undefined;
  let lastChargeAt: number | undefined;
  let lastPaymentFailed = false;
  const chargeDates: number[] = [];

  for (const event of events) {
    switch (event.kind) {
      case 'cancel':
        status = 'cancelled';
        cancelledAt = event.date;
        lastPaymentFailed = false;
        break;

      case 'start':
        if (status === 'cancelled') restartedAt = event.date;
        status = 'active';
        lastPaymentFailed = false;
        break;

      case 'charge': {
        // Money moving after a cancellation means the cancellation did not
        // stick, or they resubscribed — but only once the settlement window
        // for the final invoice has passed.
        const settled =
          cancelledAt !== undefined && event.date - cancelledAt > RESTART_GRACE_DAYS * DAY_MS;
        if (status === 'cancelled' && settled) {
          restartedAt = event.date;
          status = 'active';
        }
        if (status === 'active') {
          lastChargeAt = event.date;
          chargeDates.push(event.date);
        }
        lastPaymentFailed = false;
        break;
      }

      case 'payment_failed':
        lastPaymentFailed = true;
        break;

      default:
        break; // notices and price changes never flip the status
    }
  }

  const reasons: string[] = [];

  // ---- billing cycle: measured gaps beat any wording in the email ----
  const measured = cycleFromGaps(chargeDates);
  const worded = cycleFromText(events.map((e) => `${e.subject} ${e.label}`).join(' '));
  const billing_cycle: Cycle = measured?.cycle ?? worded ?? 'monthly';

  if (measured) {
    reasons.push(
      measured.note ?? `${chargeDates.length} charges ${CYCLE_ADVERB[billing_cycle]} apart`,
    );
  } else if (worded) {
    reasons.push(`Billing described as ${worded}`);
  } else {
    reasons.push('Assumed monthly — only one charge seen');
  }

  // ---- price: the most recent charge is the price they pay now ----
  const priced = [...events]
    .filter((e) => e.money && (e.kind === 'charge' || e.kind === 'start'))
    .sort((a, b) => b.date - a.date);
  const latestMoney = priced[0]?.money ?? [...events].reverse().find((e) => e.money)?.money;

  /*
   * Same amount in a different currency is not a price change.
   *
   * Merchants do send receipts in more than one currency — a trip abroad, a
   * regional price switch, or simply the extractor reading a "$" it should not
   * have. Comparing the numbers alone reports "Amount changed between charges"
   * on a subscription whose price never moved, and that sentence is shown to
   * the user as a reason to look.
   */
  const priceChanged =
    priced.length > 1 &&
    priced.some(
      (e) =>
        e.money!.currency === latestMoney?.currency &&
        e.money!.amount !== latestMoney?.amount,
    );
  if (priceChanged) reasons.push('Amount changed between charges');
  if (!latestMoney) reasons.push('No amount found in these emails');

  // ---- dormancy ----
  const referenceDate = lastChargeAt ?? restartedAt ?? events[events.length - 1].date;
  const overdueBy = (Date.now() - referenceDate) / DAY_MS;
  const dormant =
    status === 'active' &&
    overdueBy > CYCLE_DAYS[billing_cycle] * DORMANT_CYCLES + DORMANT_GRACE_DAYS;
  if (dormant) reasons.push(`No charge in ${Math.round(overdueBy)} days`);

  if (restartedAt) reasons.push('Cancelled earlier, then started again');
  if (status === 'cancelled') reasons.push('Latest email is a cancellation');
  if (lastPaymentFailed) reasons.push('Most recent payment failed');

  // ---- confidence ----
  const chargeCount = chargeDates.length;
  const confidence: Candidate['confidence'] =
    group.knownMerchant && chargeCount >= 2 && latestMoney
      ? 'high'
      : (group.knownMerchant && latestMoney) || (chargeCount >= 2 && latestMoney)
        ? 'medium'
        : 'low';

  return {
    key: group.key,
    name: group.name,
    domain: group.domain,
    category: group.category ?? guessCategory(`${group.name} ${text}`),
    amount: latestMoney?.amount,
    currency: latestMoney?.currency ?? 'INR',
    billing_cycle,
    next_renewal: projectNextRenewal(referenceDate, billing_cycle),
    anchor_day: anchorDayOf(toISODate(new Date(referenceDate))),
    status,
    resubscribed: restartedAt !== undefined,
    dormant,
    lastPaymentFailed,
    priceChanged,
    cancelledAt: status === 'cancelled' ? cancelledAt : undefined,
    restartedAt,
    lastChargeAt,
    confidence,
    reasons,
    events: events.reverse(), // newest first reads better in the UI

    // The newest receipt that named an instrument wins. People change card, and
    // the current one is the answer to "what do I cancel" — an older mention is
    // history, not an instruction. `events` is newest-first by this point.
    payment: events.find((e) => e.payment)?.payment,
    // Every inbox this merchant turned up in, deduplicated and in the order the
    // mailboxes were read.
    mailboxes: [...new Set(events.map((e) => e.mailbox).filter((m): m is string => Boolean(m)))],
  };
}

const CYCLE_ADVERB: Record<Cycle, string> = {
  weekly: 'a week',
  monthly: 'a month',
  yearly: 'a year',
};

/**
 * Where the renewal has got to, given the last charge we saw.
 *
 * Delegates to `currentRenewal` rather than stepping. This used to be a local
 * loop calling `advanceRenewal` with no anchor, which re-derived the day of the
 * month from each previous result — so the first February ate the billing day
 * permanently: 31 Jan -> 28 Feb -> 28 Mar -> 28 Apr, three days early forever.
 * That is precisely the failure `anchor_day` exists to prevent, and the scan,
 * which is where most subscriptions enter the app, was walking past it and
 * poisoning them at the point of creation.
 *
 * `currentRenewal` counts from the origin instead of stepping, so the drift is
 * impossible by construction rather than merely corrected for. It handles the
 * weekly case properly too — weekly has no day of the month to anchor to, and
 * substituting one moves the subscription to a different weekday.
 *
 * It lives in cycles.ts, which imports nothing, so unlike this file it can be
 * unit-tested — and it already is, including the 31 January case.
 */
function projectNextRenewal(fromMs: number, cycle: Cycle): string {
  const from = toISODate(new Date(fromMs));
  return currentRenewal(from, cycle, todayISO(), anchorDayOf(from));
}

// --------------------------------------------------------------- matching --

function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Links each candidate to a subscription the user already tracks, and records
 * where the two disagree — the mailbox is the more recent source of truth, so a
 * cancellation it found is worth surfacing against an "active" row.
 */
function matchAgainstExisting(candidates: Candidate[], existing: Subscription[]): void {
  if (!existing.length) return;

  const byDomain = new Map<string, Subscription>();
  const byName = new Map<string, Subscription>();
  for (const sub of existing) {
    if (sub.domain) byDomain.set(sub.domain.toLowerCase(), sub);
    byName.set(normalizeName(sub.name), sub);
  }

  for (const candidate of candidates) {
    const name = normalizeName(candidate.name);
    const match =
      (candidate.domain ? byDomain.get(candidate.domain) : undefined) ??
      byName.get(name) ??
      existing.find((s) => {
        const other = normalizeName(s.name);
        return other.length > 3 && name.length > 3 && (other.startsWith(name) || name.startsWith(other));
      });

    if (!match) continue;

    candidate.existingId = match.id;
    candidate.existingStatus = match.status;

    if (candidate.status === 'cancelled' && match.status !== 'cancelled') {
      candidate.drift = 'cancelled-in-gmail';
    } else if (candidate.status === 'active' && match.status === 'cancelled') {
      candidate.drift = 'active-again';
    } else if (
      candidate.amount !== undefined &&
      Math.abs(candidate.amount - match.amount) > Math.max(1, match.amount * 0.02)
    ) {
      candidate.drift = 'amount-changed';
    }
  }
}
