/**
 * Turns "lunch 250 gpay" or the words on a payment screenshot into something
 * ready to save.
 *
 * Pure, and it never guesses in silence: what it is unsure of it leaves empty,
 * and checks.ts turns that into a question.
 */

import type { CategoryId } from './categories';
import { parseISODate, shiftISODate, toISODate } from './dates';
import { guessCategory } from './guess-category';
import { guessKind, type PaymentMethod } from './payment-methods';
import { findPerson, isTypo, personKey } from './loans';

export type DraftKind = 'spent' | 'got' | 'lent' | 'borrowed' | 'gotBack' | 'gaveBack' | 'moved';

export type Draft = {
  kind: DraftKind;
  /** Null when there was no amount in it. */
  amount: number | null;
  /** What it was for, or who with. */
  name: string;
  /** `YYYY-MM-DD`. */
  on: string;
  /** The day a loan is due back. */
  due: string | null;
  /** A saved method's name, or null when none was mentioned. */
  method: string | null;
  /** Where moved money went. */
  to: string | null;
  category: CategoryId;
  /** It named two places without saying which way. */
  unsure?: boolean;
  /** The payment number on a picture. */
  ref?: string | null;
  /** Read from a picture, where a rupee sign is easily taken for a digit. */
  scanned?: boolean;
  /** The picture says the payment did not go through. */
  failed?: boolean;
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Whole words only, so "2 markers" is not the 2nd of March. */
const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** A real day, or null for 31 February. */
function day(year: number, month: number, date: number): string | null {
  const at = new Date(year, month - 1, date);
  return at.getMonth() === month - 1 && at.getDate() === date ? toISODate(at) : null;
}

const monthNumber = (word: string): number => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

/** The year that puts a day nearest to today. */
function nearest(month: number, date: number, today: string): string | null {
  const year = Number(today.slice(0, 4));
  const far = (iso: string): number => Math.abs(parseISODate(iso)!.getTime() - parseISODate(today)!.getTime());
  return [year - 1, year, year + 1]
    .flatMap((y) => day(y, month, date) ?? [])
    .sort((a, b) => far(a) - far(b))[0] ?? null;
}

type Found = { on: string; words: string };

/** The first day mentioned, and the words that said it. */
function findDay(text: string, today: string, ahead = false): Found | null {
  const relative: [RegExp, number][] = [
    [/\bday before yesterday\b/i, -2], [/\b(?:yesterday|last night)\b/i, -1],
    [/\btomorrow\b/i, 1], [/\b(?:today|tonight|this morning|just now)\b/i, 0],
  ];
  for (const [words, by] of relative) {
    const said = text.match(words);
    if (said) return { on: shiftISODate(today, by), words: said[0] };
  }

  let m = text.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/);
  if (m) {
    const on = day(Number(m[3].length === 2 ? `20${m[3]}` : m[3]), Number(m[2]), Number(m[1]));
    if (on) return { on, words: m[0] };
  }
  m = text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+(${MONTH})(?:[\\s,'-]+(20\\d{2}))?\\b`, 'i'));
  const other = text.match(new RegExp(`\\b(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?\\b`, 'i'));
  if (!m && other) m = [other[0], other[2], other[1], other[3]] as unknown as RegExpMatchArray;
  if (m) {
    const [date, month] = [Number(m[1]), monthNumber(m[2])];
    const on = m[3] ? day(Number(m[3]), month, date) : nearest(month, date, today);
    if (on) return { on, words: m[0] };
  }

  // "on the 5th" is the last 5th, or the next one for money due back.
  m = text.match(/\b(\d{1,2})(?:st|nd|rd|th)\b/i);
  if (m) {
    const [year, month] = today.split('-').map(Number);
    for (let step = 0; step < 3; step += 1) {
      const at = new Date(year, month - 1 + (ahead ? step : -step), 1);
      const on = day(at.getFullYear(), at.getMonth() + 1, Number(m[1]));
      if (on && (ahead ? on >= today : on <= today)) return { on, words: m[0] };
    }
  }

  m = text.match(new RegExp(`\\b(?:last |next |on )?(${DAYS.join('|')})\\b`, 'i'));
  if (m) {
    const now = parseISODate(today)!.getDay();
    const wanted = DAYS.indexOf(m[1].toLowerCase());
    const by = ahead ? (wanted - now + 7) % 7 || 7 : -((now - wanted + 7) % 7 || 7);
    return { on: shiftISODate(today, by), words: m[0] };
  }
  return null;
}

const NUMBER = '(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)';
const MARKED = new RegExp(`(?:₹|(?<![a-z])rs\\.?|(?<![a-z])inr\\.?)\\s*${NUMBER}(?:\\s*(k|thousand|lakhs?|lacs?)(?![a-z]))?(?!\\d)`, 'i');
const AFTER = new RegExp(`\\b${NUMBER}\\s*(?:rs|rupees|/-|bucks)`, 'i');
const PLAIN = new RegExp(`(?<![\\w.,])${NUMBER}\\s*(k|thousand|lakhs?|lacs?)?(?![\\w])`, 'gi');

/** Past this a bare number is a phone or an account, not a price. */
const MOST_BARE = 10_000_000;

function amountOf(m: RegExpMatchArray): number {
  const unit = m[2]?.toLowerCase() ?? '';
  const times = /^(k|thou)/.test(unit) ? 1000 : /^la/.test(unit) ? 100_000 : 1;
  return Math.round(Number(m[1].replace(/,/g, '')) * times * 100) / 100;
}

/** The amount in a line: one marked as money, or the largest, as "2 coffees 120" is 120. */
function findAmount(text: string): { amount: number; words: string } | null {
  const bare = [...text.matchAll(PLAIN)].sort((a, b) => amountOf(b) - amountOf(a));
  const m = text.match(MARKED) ?? text.match(AFTER) ?? bare.find((x) => amountOf(x) < MOST_BARE) ?? bare[0];
  if (!m) return null;
  const amount = amountOf(m);
  return amount > 0 ? { amount, words: m[0] } : null;
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Short for a method, but too close to other words to be a slip: "back" is not "Bank". */
const PLAIN_NAMES = /^(?:cash|bank|card|wallet)$/i;

/** The one that is meant. "HDFC" is the bank when there is an HDFC card as well. */
function likeliest(some: readonly PaymentMethod[]): PaymentMethod | null {
  if (some.length === 1) return some[0];
  const banks = some.filter((m) => m.kind === 'bank');
  return banks.length === 1 ? banks[0] : null;
}

/** A saved method named in the text, by its own name or by what kind it is. */
function findMethods(text: string, methods: readonly PaymentMethod[]): { label: string; at: number; words: string }[] {
  const found: { label: string; at: number; words: string }[] = [];
  let rest = text;
  const take = (label: string, words: RegExp): void => {
    const m = rest.match(words);
    if (!m || m.index === undefined) return;
    found.push({ label, at: m.index, words: m[0] });
    // Blanked, not cut, so later matches keep their place in the line.
    rest = rest.slice(0, m.index) + '\u0000'.repeat(m[0].length) + rest.slice(m.index + m[0].length);
  };

  for (const m of [...methods].sort((a, b) => b.label.length - a.label.length)) {
    take(m.label, new RegExp(`(?<![\\w])${escaped(m.label)}(?![\\w])`, 'i'));
  }
  // "HDFC" is enough for "HDFC Bank".
  for (const m of methods) {
    const [short] = m.label.split(' ');
    if (short.length < 3 || short === m.label || found.some((f) => f.label === m.label)) continue;
    if (likeliest(methods.filter((x) => x.label.toLowerCase().startsWith(short.toLowerCase()))) !== m) continue;
    take(m.label, new RegExp(`(?<![\\w])${escaped(short)}(?![\\w])`, 'i'));
  }
  // "hdfx" is one letter from "HDFC".
  for (const word of rest.match(/\p{L}{4,}/gu) ?? []) {
    const near = likeliest(methods.filter((m) => !found.some((f) => f.label === m.label) && !PLAIN_NAMES.test(m.label.split(' ')[0])
      && isTypo(word.toLowerCase(), m.label.split(' ')[0].toLowerCase())));
    if (near) take(near.label, new RegExp(`(?<![\\p{L}])${escaped(word)}(?![\\p{L}])`, 'u'));
  }
  const kinds: [RegExp, PaymentMethod['kind']][] = [
    [/\b(?:cash|atm)\b/i, 'cash'],
    [/\b(?:upi|g\s?pay|google pay|phone\s?pe|paytm|bhim)\b/i, 'upi'],
    [/\b(?:credit card|debit card|card)\b/i, 'card'],
    [/\b(?:bank|account|a\/c)\b/i, 'bank'],
  ];
  for (const [words, kind] of kinds) {
    const own = methods.find((m) => m.kind === kind && !found.some((f) => f.label === m.label));
    if (own && !found.some((f) => methods.find((m) => m.label === f.label)?.kind === kind)) take(own.label, words);
  }
  return found.sort((a, b) => a.at - b.at);
}

/** The first that fits wins, so the longer ways of saying it come first. */
const KINDS: [DraftKind, RegExp][] = [
  ['gotBack', /\b(?:got back|gave me back|paid me back|(?:returned|repaid)\b(?!.*\bto (?!me\b))|gave back to me)\b/i],
  ['gaveBack', /\b(?:gave back|paid back|(?:returned|repaid)\b.*\bto|gave .+ back)\b/i],
  ['got', /\b(?:gave|sent|paid) (?:me|us)\b/i],
  ['lent', /\b(?:took|borrowed)\b.*\bfrom me\b/i],
  ['borrowed', /\b(?:lent|loaned) (?:me|us)\b/i],
  ['lent', /\b(?:lent|loaned|gave)\b/i],
  // "took a cab from the airport" is a spend.
  ['borrowed', /\b(?:borrowed|took (?:from|(?:rs\.? ?|₹ ?|inr ?)?\d.* from|(?:a |some )?(?:loan|money|cash)\b.* from))\b/i],
  ['moved', /\b(?:moved|transfer(?:red)?|withdrew|withdrawn?|withdrawal|deposit(?:ed)?|atm|(?:credit )?card (?:bill|payment))\b/i],
  ['got', /\b(?:got|received|salary|credited|refund(?:ed)?|cash\s?back|interest|bonus|earned|stipend|pocket money)\b/i],
];

/** What it means when somebody else did it: "Priya paid back 200" is money coming in. */
const BY_THEM: Partial<Record<DraftKind, DraftKind>> = { gaveBack: 'gotBack', borrowed: 'lent', lent: 'borrowed' };
const DEEDS = /\b(?:gave back|paid back|returned|repaid|gave|borrowed|took|lent|loaned)\b/i;

/** Words that carry no name. Taken out of what is left. */
const FILLER = /\b(?:i|we|my|me|the|a|an|of|for|on|at|in|to|from|by|with|via|using|through|was|is|and|spent|spend|paid|pay|bought|buy|sent|got|received|credited|lent|loaned|gave|borrowed|took|back|returned|repaid|due|till|until|before|moved|transferred|transfer|rs|rupees|inr|it|last|this)\b/gi;

const sentence = (text: string): string => {
  const clean = text.replace(/[\u0000₹]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,.:;–-]+|[\s,.:;–-]+$/g, '');
  return clean.charAt(0).toUpperCase() + clean.slice(1);
};

const properName = (text: string): string => text.replace(/(?<![\p{L}\p{M}])\p{L}/gu, (c) => c.toUpperCase());

/** One line someone typed. Null for an empty one. */
export function readLine(line: string, today: string, methods: readonly PaymentMethod[]): Draft | null {
  if (!/[\p{L}\d]/u.test(line)) return null;
  let kind = KINDS.find(([, words]) => words.test(line))?.[0] ?? 'spent';
  const person = kind !== 'spent' && kind !== 'got' && kind !== 'moved';

  let rest = line;
  const drop = (words: string): void => {
    rest = rest.replace(words, ' ');
  };

  let due: string | null = null;
  if (kind === 'lent' || kind === 'borrowed') {
    const promise = rest.match(/\b(?:due(?: on| by)?|by|before|till|until|back(?: on| by)?)\s+(.*)$/i);
    const found = promise && findDay(promise[1], today, true);
    if (found) {
      due = found.on;
      drop(found.words);
    }
  }
  const on = findDay(rest, today);
  if (on) drop(on.words);
  const money = findAmount(rest);
  if (money) drop(money.words);

  const named = findMethods(rest, methods);
  for (const m of named) drop(m.words);
  // A name in front of what was done, and none after it, is who did it.
  const [before, after = ''] = rest.split(DEEDS).map((part) => sentence(part.replace(FILLER, ' ')));
  if (person && before && !after && !/\bme\b/i.test(line)) kind = BY_THEM[kind] ?? kind;
  let [method, to]: (string | null)[] = [named[0]?.label ?? null, null];
  let unsure = false;
  if (kind === 'moved') {
    ({ from: method, to, unsure } = direction(line, named, methods));
  }

  const words = sentence(rest.replace(FILLER, ' ').replace(/\b(?:withdrew|withdrawal|withdrawn|deposited|deposit|bill|payment)\b/gi, kind === 'moved' ? ' ' : '$&'));
  const name = person ? properName(sentence(words.replace(/\b(?:loan|money)\b/gi, ' '))) : words;
  return {
    kind, amount: money?.amount ?? null, name, on: on?.on ?? today, due, method, to, unsure,
    category: kind === 'spent' ? guessCategory(name) ?? guessCategory(line) ?? 'Other' : 'Other',
  };
}

/** Which way money moved, from the word in front of each place it names. */
function direction(line: string, named: readonly { label: string; words: string }[], methods: readonly PaymentMethod[]): {
  from: string | null;
  to: string | null;
  unsure: boolean;
} {
  const labels = named.map((n) => n.label);
  const kindOf = (label: string): string | undefined => methods.find((m) => m.label === label)?.kind;
  const cash = methods.find((m) => m.kind === 'cash')?.label ?? null;
  const bank = labels.find((l) => kindOf(l) === 'bank') ?? methods.find((m) => m.kind === 'bank')?.label ?? null;
  const way = (from: string | null, to: string | null, unsure = false) => ({ from, to, unsure });

  if (/\b(?:withdr|atm)/i.test(line)) return way(bank, cash);
  if (/\bdeposit/i.test(line)) return way(cash, bank);
  const card = methods.find((m) => m.kind === 'card' && m.bank_id === null
    && (labels.includes(m.label) || /\bcard\b/i.test(line)))?.label ?? null;
  if (card && /\b(?:bill|payment|paid)\b/i.test(line)) return way(labels.find((l) => l !== card) ?? bank, card);
  if (named.length < 2) return way(labels[0] ?? null, null);

  const after = (word: string, words: string): boolean => new RegExp(`\\b${word}\\s+(?:my\\s+)?${escaped(words)}`, 'i').test(line);
  const [a, b] = named;
  const [aTo, bTo, aFrom, bFrom] = [after('to', a.words), after('to', b.words), after('from', a.words), after('from', b.words)];
  if (aFrom || (bTo && !aTo)) return way(a.label, b.label);
  if (bFrom || (aTo && !bTo)) return way(b.label, a.label);
  // "transferred to cash to HDFC" could be either.
  return way(a.label, b.label, true);
}

/**
 * Money from someone who owes it is them paying back, not income. Left as
 * income, it would be counted while the debt still stood.
 */
export function asRepayment(draft: Draft, lent: readonly { key: string; name: string }[], borrowed: readonly { key: string; name: string }[]): Draft {
  if (draft.kind === 'got') {
    const words = draft.name.replace(/\b(?:money|cash|amount)\b/gi, '').trim();
    const person = findPerson(lent, words);
    return person ? { ...draft, kind: 'gotBack', name: person.name } : draft;
  }
  if (draft.kind === 'gotBack' || draft.kind === 'gaveBack') {
    const person = findPerson(draft.kind === 'gotBack' ? lent : borrowed, draft.name);
    return person ? { ...draft, name: person.name } : draft;
  }
  return draft;
}

/**
 * Everything typed, one thing to a line. A line is named by its own words, so
 * it keeps its name when the ones above it leave.
 */
export function readText(text: string, today: string, methods: readonly PaymentMethod[]): { key: string; line: string; draft: Draft }[] {
  const seen = new Map<string, number>();
  return text.split('\n').flatMap((typed) => {
    const line = typed.trim();
    const draft = readLine(line, today, methods);
    if (!draft) return [];
    const nth = seen.get(line) ?? 0;
    seen.set(line, nth + 1);
    return [{ key: `${line}#${nth}`, line, draft }];
  });
}

// -------------------------------------------------------------- screenshots --

const NOISE = /^(?:completed|paid|success(?:ful)?|payment successful|done|share|split|google pay|phonepe|paytm|upi|to|from|details|view|message|note|help|banking name|transaction|money sent)\b[:!]*$/i;
const BALANCE = /\b(?:avl|avail(?:able)?)?\.?\s*bal(?:ance)?\b.*$/i;
const NOT_MONEY = /limit|points|offer|save up|cashback of/i;

/** The words found on a picture of one payment. Null when no money is in them. */
export function readScreenshot(blocks: readonly string[], today: string, methods: readonly PaymentMethod[]): Draft | null {
  const lines = blocks.flatMap((b) => b.split('\n')).map((l) => l.trim()).filter(Boolean);
  const all = lines.join('\n');

  // What is left in the account is not what was paid.
  const paid = lines.map((l) => l.replace(BALANCE, '')).filter((l) => !NOT_MONEY.test(l));
  const marked = paid.map((l) => l.match(MARKED)).find((m) => m !== null);
  // A line that is only a number, with a comma or paise so it is not a code.
  const bare = paid.map((l) => l.match(/^\W?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d{1,6}(?:\.\d{2})?)$/)).find((m) => m !== null);
  const found = marked ?? bare;
  if (!found) return null;

  const incoming = /\b(?:received|credited|refund|from)\b/i.test(all)
    && !/\b(?:debited|paid to|sent to|to:|you paid)\b/i.test(all) && !/^to\b/im.test(all);
  const day = lines.map((l) => findDay(l, today)).find((d) => d !== null);

  const word = incoming ? '(?:received from|credited by|from)' : '(?:paid to|sent to|to vpa|to|at)';
  let name = '';
  for (let i = 0; i < lines.length && !name; i += 1) {
    const same = lines[i].match(new RegExp(`\\b${word}:?\\s+(?!your\\b|a/c\\b|account\\b)([\\p{L}][^\\n]{1,60})`, 'iu'));
    const next = new RegExp(`^${word}:?$`, 'i').test(lines[i]) ? lines[i + 1] : undefined;
    name = tidyPayee(same?.[1] ?? next ?? '');
  }

  // What the picture says it was paid with, never the app it was taken in alone.
  const from = lines.filter((l) => !name || !l.includes(name)).join(' ');
  const method = findMethods(from, methods).map((m) => m.label)
    .find((label) => guessKind(label) !== 'cash') ?? null;

  return {
    kind: incoming ? 'got' : 'spent',
    amount: amountOf(found), name, on: day && day.on <= today ? day.on : today, due: null, method, to: null,
    category: incoming ? 'Other' : guessCategory(name) ?? 'Other',
    scanned: true,
    // Twelve digits, but not a phone number with +91 in front.
    ref: all.replace(/[ -]/g, '').match(/(?<![\d+])\d{12}(?!\d)/)?.[0] ?? null,
    failed: /\b(?:failed|declined|unsuccessful|pending|processing)\b/i.test(all),
  };
}

/** "SWIGGY INSTAMART on 29 Dec" and "swiggy@icici" both become "Swiggy…". */
function tidyPayee(raw: string): string {
  const cut = raw.split(/\s+(?:on|via|using|ref|upi|for)\b/i)[0].replace(/@.*$/, '').replace(/[^\p{L}\p{N}&.' -]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (cut.length < 2 || NOISE.test(cut) || /^\d+$/.test(cut)) return '';
  return cut === cut.toUpperCase() || cut === cut.toLowerCase() ? properName(cut.toLowerCase()) : cut;
}

/** The same thing, for telling two entries apart. */
export const sameName = (a: string, b: string): boolean => personKey(a) === personKey(b);
