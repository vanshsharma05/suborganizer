/**
 * Bank and card alerts, read as spending.
 *
 * `classify.ts` spends most of its effort throwing this mail away — banks are
 * the loudest senders in an Indian mailbox and a card statement is
 * indistinguishable from a subscription charge on the signals a subscription
 * scanner reads. That filtering is correct and stays exactly as it is.
 *
 * This is the same mail read for what it actually is. A debit alert makes a
 * terrible subscription and an excellent expense: it names a merchant, an
 * amount, a card and a date, and it arrives once per transaction.
 *
 * The hard part is not finding the amount. It is refusing everything that also
 * contains one — credits, refunds, failed payments, OTPs, balance alerts and
 * the monthly statement itself. Each of those imported as spending is money the
 * user never spent, which is a worse failure than missing a transaction: a gap
 * looks like a gap, but an invented ₹2,499 looks like a fact.
 */

import { extractMoney } from './classify';
import { detectPaymentMethod, packPaymentMethod } from './payment-method';

export type ExpenseCandidate = {
  messageId: string;
  merchant: string;
  amount: number;
  currency: string;
  /** ISO yyyy-mm-dd, taken from the message's own Date header. */
  spentOn: string;
  category: string;
  /** Packed the same way subscriptions store it, so the two never disagree. */
  paymentMethod: string | null;
  /**
   * `low` when the merchant could not be read and the row is a bare amount.
   * The UI quarantines these rather than dropping them: the money did leave the
   * account, and a user can name it in a tap. What it must not do is present a
   * guess as a fact.
   */
  confidence: 'high' | 'low';
};

// ------------------------------------------------------------ what counts --

/**
 * Money leaving the account. "Debited" and "spent" are unambiguous; "paid" and
 * "transaction of" need the rest of the checks below to survive.
 */
const SPEND = [
  /\bdebited\b/i,
  /\bspent\b/i,
  /\bwithdrawn\b/i,
  /\bcharged\b/i,
  /\b(?:has\s+been|was)\s+used\s+for\s+a\s+transaction\b/i,
  // HDFC states no verb at all: "Thank you for using your Card ... for Rs X at
  // Y". The spend is implied, and without this the largest card issuer in the
  // country imports nothing.
  /\bfor\s+using\s+your\b[^.]{0,60}\bcard\b/i,
  /\btransaction\s+of\s+(?:rs\.?|inr|₹|usd|\$)/i,
  /\byou\s+(?:have\s+)?(?:made|did)\s+a\s+(?:payment|transaction)\b/i,
  /\bpayment\s+of\s+(?:rs\.?|inr|₹|usd|\$)[\d\s,.]+\s*(?:to|towards)\b/i,
];

/**
 * Money arriving, or never leaving. Checked before SPEND and wins outright.
 *
 * "Credited" is the important one and it is genuinely ambiguous in Indian bank
 * wording: a UPI debit alert often reads "debited from your account and
 * credited to merchant@upi", which is one transaction described from both ends.
 * So a credit only disqualifies when it is about *your* account.
 */
const NOT_SPEND = [
  /\bcredited\s+to\s+your\s+(?:account|card|a\/c)\b/i,
  /\b(?:refund(?:ed)?|reversal|reversed|chargeback)\b/i,
  /\bcashback\s+(?:of|credited|received)\b/i,
  /\bsalary\s+credited\b/i,
  /\breceived\s+from\b/i,
  /\bhas\s+been\s+credited\b(?!\s+to\s+(?:vpa|merchant))/i,
];

/** Nothing happened, so nothing was spent. */
const FAILED = [
  /\b(?:failed|declined|unsuccessful|could\s+not\s+be\s+(?:processed|completed)|cancell?ed)\b/i,
  /\binsufficient\s+(?:funds|balance)\b/i,
];

/**
 * The bill, not a transaction.
 *
 * A statement summarises spending that has already been imported one alert at
 * a time. Reading it as an expense double-counts the entire month, and the
 * statement total is the largest number in the mailbox, so the error is not
 * subtle.
 */
const SUMMARY = [
  /\b(?:card|account)\s+statement\b/i,
  /\bstatement\s+of\s+account\b/i,
  /\b(?:total|minimum|min\.?)\s+amount\s+due\b/i,
  /\bunbilled\s+(?:amount|transactions?)\b/i,
  /\b(?:available|credit)\s+(?:limit|balance)\b/i,
  /\bavl\s+bal\b/i,
  /\bOTP\b/,
  /\bone[\s-]time\s+password\b/i,
];

const any = (res: RegExp[], text: string): boolean => res.some((re) => re.test(text));

// --------------------------------------------------------------- merchant --

/**
 * Where the merchant sits, in the order the phrasings are worth trusting.
 *
 * `Info:` is first because ICICI puts a clean merchant string there and nothing
 * else does. `at` is the most common and the least reliable — "at 14:22:11"
 * is a timestamp, which is why the pattern demands a letter first.
 */
const MERCHANT_PATTERNS: RegExp[] = [
  /\bInfo:\s*([A-Za-z][\w&.'\- ]{1,40})/i,
  /\bat\s+([A-Za-z][\w&.'\- ]{1,40}?)(?=\s+on\b|\s+dated\b|[.,;\n]|$)/i,
  /\bto\s+VPA\s+([\w.\-]+@[\w.\-]+)/i,
  /\btowards?\s+([A-Za-z][\w&.'\- ]{1,40}?)(?=\s+on\b|[.,;\n]|$)/i,
  /\bto\s+([A-Za-z][\w&.'\- ]{1,40}?)(?=\s+on\b|\s+via\b|[.,;\n]|$)/i,
  /\bfor\s+([A-Za-z][\w&.'\- ]{1,40}?)(?=\s+on\b|[.,;\n]|$)/i,
];

/**
 * Words that are never a merchant, however well they fit the pattern.
 *
 * These are what `at`/`to`/`for` catch when the sentence is not naming a shop:
 * "debited for Rs 500", "spent at your card", "payment to your account".
 */
const NOT_A_MERCHANT =
  /^(?:your|the|a|an|rs\.?|inr|usd|us|card|account|a\/c|vpa|upi|amount|payment|transaction|merchant|no|nos?)\b/i;

/**
 * Known merchants, keyed on the fragment banks actually send.
 *
 * Card networks pass a truncated, upper-cased, location-suffixed string —
 * "AMAZON RETAIL IN", "SWIGGY BANGALORE", "UBER INDIA SYSTEMS" — so matching is
 * on a contained fragment rather than equality, and the clean name is what gets
 * stored. The category comes with it, because a merchant the app recognises is
 * exactly the case where guessing a category is safe.
 */
const KNOWN: [RegExp, string, string][] = [
  [/\bswiggy\b/i, 'Swiggy', 'Food'],
  [/\bzomato\b/i, 'Zomato', 'Food'],
  [/\bdominos?\b/i, "Domino's", 'Food'],
  [/\bmcdonald/i, "McDonald's", 'Food'],
  [/\bstarbucks\b/i, 'Starbucks', 'Food'],
  [/\bkfc\b/i, 'KFC', 'Food'],

  [/\bblinkit\b|\bgrofers\b/i, 'Blinkit', 'Groceries'],
  [/\bzepto\b/i, 'Zepto', 'Groceries'],
  [/\bbigbasket\b/i, 'BigBasket', 'Groceries'],
  [/\binstamart\b/i, 'Instamart', 'Groceries'],
  [/\bd\s?mart\b|\bavenue\s+supermarts\b/i, 'DMart', 'Groceries'],
  [/\breliance\s+(?:fresh|smart|retail)\b/i, 'Reliance Retail', 'Groceries'],

  [/\bamazon\b/i, 'Amazon', 'Shopping'],
  [/\bflipkart\b/i, 'Flipkart', 'Shopping'],
  [/\bmyntra\b/i, 'Myntra', 'Shopping'],
  [/\bajio\b/i, 'AJIO', 'Shopping'],
  [/\bnykaa\b/i, 'Nykaa', 'Shopping'],
  [/\bmeesho\b/i, 'Meesho', 'Shopping'],
  [/\btata\s?cliq\b/i, 'Tata CLiQ', 'Shopping'],
  [/\bdecathlon\b/i, 'Decathlon', 'Shopping'],
  [/\bikea\b/i, 'IKEA', 'Shopping'],

  [/\buber\b/i, 'Uber', 'Transport'],
  [/\brapido\b/i, 'Rapido', 'Transport'],
  [/\bnamma\s+yatri\b/i, 'Namma Yatri', 'Transport'],
  [/\birctc\b/i, 'IRCTC', 'Travel'],
  [/\bmakemytrip\b/i, 'MakeMyTrip', 'Travel'],
  [/\bgoibibo\b/i, 'Goibibo', 'Travel'],
  [/\bindigo\b|\b6e\b/i, 'IndiGo', 'Travel'],
  // Ola Electric first: \bola\b matches 'OLA ELECTRIC' too, and the earlier
  // entry would win on order and file a scooter payment as a cab ride.
  [/\bola\s?electric\b/i, 'Ola Electric', 'Transport'],
  [/\bola\b|\bolacabs\b|\bola\s?money\b/i, 'Ola', 'Transport'],

  [/\bindian\s?oil\b|\biocl\b/i, 'Indian Oil', 'Fuel'],
  [/\bbharat\s+petroleum\b|\bbpcl\b/i, 'Bharat Petroleum', 'Fuel'],
  [/\bhindustan\s+petroleum\b|\bhpcl\b/i, 'HP Petrol', 'Fuel'],
  [/\bshell\b/i, 'Shell', 'Fuel'],

  [/\bapollo\s+pharmacy\b/i, 'Apollo Pharmacy', 'Health'],
  [/\bpharmeasy\b/i, 'PharmEasy', 'Health'],
  [/\b1\s?mg\b|\btata\s+1mg\b/i, 'Tata 1mg', 'Health'],
  [/\bnetmeds\b/i, 'Netmeds', 'Health'],
  [/\bpracto\b/i, 'Practo', 'Health'],
  [/\bcult\.?fit\b|\bcure\s?fit\b/i, 'cult.fit', 'Health'],

  [/\bbookmyshow\b/i, 'BookMyShow', 'Entertainment'],
  [/\bpvr\b|\binox\b/i, 'PVR INOX', 'Entertainment'],
  [/\bnetflix\b/i, 'Netflix', 'Entertainment'],
  [/\bspotify\b/i, 'Spotify', 'Entertainment'],

  [/\bjio\b/i, 'Jio', 'Utilities'],
  [/\bairtel\b/i, 'Airtel', 'Utilities'],
  [/\bvodafone\b|\bvi\s+recharge\b/i, 'Vi', 'Utilities'],
  [/\bbescom\b|\bmseb\b|\btata\s+power\b|\badani\s+electricity\b/i, 'Electricity', 'Utilities'],
];

/** Title-case a shouted merchant string without mangling the ones already cased. */
function tidy(raw: string): string {
  const s = raw.replace(/\s+/g, ' ').trim().replace(/[.,;:\-]+$/, '');
  // Only a string that is already mixed case has been cased deliberately.
  // ALL CAPS is the card network shouting; all lowercase is a UPI handle.
  if (/[A-Z]/.test(s) && /[a-z]/.test(s)) return s;
  return s
    .toLowerCase()
    .split(' ')
    .map((w) => (w.length > 2 ? w[0].toUpperCase() + w.slice(1) : w.toUpperCase()))
    .join(' ');
}

/**
 * A known brand inside an extracted merchant string.
 *
 * Word boundaries are not enough here. A UPI handle runs the brand into the
 * rest of the identifier - `zeptomarketplace@ybl` - so `zepto` never fires.
 * A prefix match catches those without matching a brand buried mid-word, which
 * is the case that would produce nonsense.
 */
const MIN_PREFIX = 4;

function matchKnown(merchant: string): { merchant: string; category: string } | null {
  const low = merchant.toLowerCase();
  for (const [re, name, category] of KNOWN) {
    if (re.test(merchant)) return { merchant: name, category };

    /*
     * The prefix fallback needs a length floor, and four is where it stops
     * doing damage. Without one, 'Vi' matched Vistara and Vijay Sales - an
     * airline and an electronics chain, both filed as a phone bill. A wrong
     * label is worse than a missing one: 'Other' is honest, 'Vi' is a fact the
     * app made up about someone's money.
     *
     * Brands shorter than this still match through their own regex, which is
     * word-bounded and cannot run into a neighbouring word.
     */
    const prefix = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (prefix.length >= MIN_PREFIX && low.startsWith(prefix)) {
      return { merchant: name, category };
    }
  }
  return null;
}

/** The merchant and its category, or null when nothing trustworthy is there. */
export function readMerchant(text: string): { merchant: string; category: string } | null {
  for (const [re, name, category] of KNOWN) {
    if (re.test(text)) return { merchant: name, category };
  }

  for (const re of MERCHANT_PATTERNS) {
    const m = re.exec(text);
    const raw = m?.[1]?.trim();
    if (!raw || NOT_A_MERCHANT.test(raw)) continue;

    // A UPI handle is a merchant, but `shop@okhdfcbank` is not a name anyone
    // recognises. The part before the @ is the closest thing to one.
    const merchant = raw.includes('@') ? tidy(raw.split('@')[0]) : tidy(raw);
    if (merchant.length < 2) continue;

    const brand = matchKnown(merchant);
    if (brand) return brand;
    return { merchant, category: 'Other' };
  }

  return null;
}

// ------------------------------------------------------------------ parse --

function isoDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export type ExpenseInput = {
  messageId: string;
  subject: string;
  snippet: string;
  /** Optional. Bank alerts usually say everything in the subject and snippet. */
  body?: string;
  /** The message's Date header, in ms. */
  date: number;
};

/**
 * One transaction, or null.
 *
 * Null is the right answer far more often than not, and every check that
 * produces it is there because something in a real mailbox matched without it.
 */
export function parseExpense(input: ExpenseInput): ExpenseCandidate | null {
  const { messageId, subject, snippet, body, date } = input;
  const text = `${subject} ${snippet} ${body ?? ''}`.replace(/\s+/g, ' ').trim();
  if (!text) return null;

  // Order matters. Every one of these can co-occur with spend wording, and in
  // each case the disqualifier is the truth about the transaction.
  if (any(SUMMARY, text)) return null;
  if (any(FAILED, text)) return null;
  if (any(NOT_SPEND, text)) return null;
  if (!any(SPEND, text)) return null;

  const money = extractMoney(text);
  if (!money || money.amount <= 0) return null;

  const found = readMerchant(text);
  const pm = detectPaymentMethod(text);

  return {
    messageId,
    merchant: found?.merchant ?? 'Unknown merchant',
    amount: money.amount,
    currency: money.currency,
    spentOn: isoDate(date),
    category: found?.category ?? 'Other',
    paymentMethod: packPaymentMethod(pm),
    confidence: found ? 'high' : 'low',
  };
}
