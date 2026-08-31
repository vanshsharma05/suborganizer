import { describe, expect, it } from 'vitest';
import {
  classify,
  extractMoney,
  isBankingNoise,
  isIgnoredSender,
  parseSender,
  registrableDomain,
  queryExcludableDomains,
} from './classify';

describe('isBankingNoise — credit-card bills must not become subscriptions', () => {
  // A card bill arrives monthly, states an amount and says "payment received".
  // On those signals alone it is indistinguishable from a subscription charge,
  // which is exactly how it used to get imported as one.
  const BANK_MAIL = [
    'Your HDFC Bank Credit Card Statement for Jul 2026 | Total Amount Due Rs 24,509.00',
    'Payment received towards your Credit Card ending 4417. Thank you.',
    'SBI Card e-Statement | Minimum Amount Due Rs 1,250 | Due date 12 Aug',
    'Your ICICI Bank Credit Card bill is ready. Outstanding balance Rs 8,340.',
    'Axis Bank: Rs 5,000 credited towards your card. Available limit Rs 1,45,000.',
    'Your EMI of Rs 3,499 has been debited for your loan account',
    'Bill payment successful - Rs 12,000 paid to OneCard',
    'NEFT transfer of Rs 20,000 was successful',
    'Statement of account for July 2026',
    'You have earned 450 reward points this month',
    'Unbilled transactions on your card as of 28 Jul',
    'Personal loan EMI reminder - Rs 8,200 due',
  ];

  it.each(BANK_MAIL)('filters: %s', (text) => {
    expect(isBankingNoise(text)).toBe(true);
  });
});

describe('isBankingNoise — real subscriptions must survive', () => {
  const SUBSCRIPTION_MAIL = [
    'Your Netflix subscription payment was received - Rs 649',
    'Receipt for your Spotify Premium subscription',
    // Netflix says "card ending in" too, so that phrase must never disqualify.
    'We charged your card ending in 4242 - Figma Professional Rs 1,200',
    'Payment received - thanks for your Adobe Creative Cloud payment',
    'Your YouTube Premium membership has been renewed',
    'Invoice #4821 from Vercel - $20.00',
    'Your monthly payment to Kurzgesagt',
    'Welcome to Notion - your subscription is active',
    'Your plan renews on 3 Aug for Rs 499',
    'Your Amazon Prime membership fee of Rs 1,499 was charged',
    'Thanks for your payment - Claude Pro $20',
    'Your subscription has been cancelled - sorry to see you go',
    // "payment received for your ..." is how half of all receipts open, so only
    // the distinctly banking "towards" phrasing may match.
    'Payment received for your Pro plan - Rs 999',
    'Payment received for your annual subscription',
  ];

  it.each(SUBSCRIPTION_MAIL)('keeps: %s', (text) => {
    expect(isBankingNoise(text)).toBe(false);
  });
});

describe('insurance is not a subscription', () => {
  // Reported from a real mailbox: an LIC premium was imported as a
  // subscription. A premium is recurring, but it is usually annual and often
  // larger than every real subscription combined, so one of them lands in the
  // monthly total and the headline figure stops meaning anything.
  it('drops the big insurers by domain', () => {
    for (const from of [
      'noreply@licindia.in',
      'premium@hdfclife.com',
      'service@iciciprulife.com',
      'care@starhealth.in',
      'hello@acko.com',
      'noreply@policybazaar.com',
    ]) {
      expect(isIgnoredSender(parseSender(from), false)).toBe(true);
    }
  });

  // The domain list will never be complete - there are hundreds of regional
  // insurers and brokers - so the wording has to carry the ones it misses.
  it('drops insurers that will never be on any list, by wording', () => {
    for (const text of [
      'Your policy renewal is due - Term Insurance premium Rs 18,450',
      'Premium receipt for policy number 4419203 | Sum Assured Rs 25,00,000',
      'LIC of India - premium due reminder',
      'Health insurance policy renewal notice',
    ]) {
      expect(isBankingNoise(text)).toBe(true);
    }
  });

  // The words are common enough that a careless pattern would eat real
  // receipts. "Premium" on its own is a plan tier, not an insurance premium.
  it('does not eat subscriptions that use the same words', () => {
    for (const text of [
      'Your Spotify Premium subscription renews on 12 September',
      'YouTube Premium - payment receipt Rs 149',
      'Welcome to LinkedIn Premium',
      'Your Netflix Premium plan has been renewed',
      'Spotify Premium receipt for August',
      'Your Premium reminder: renews tomorrow',
      'Payment receipt. See our privacy policy document for details.',
      'Apple Music - your premium notice',
    ]) {
      expect(isBankingNoise(text)).toBe(false);
    }
  });
});

describe('classify', () => {
  it('reads a cancellation as a cancellation, not a charge', () => {
    // Cancellation mail routinely contains "subscription" and a final amount.
    expect(classify('Your subscription has been cancelled', 'Final charge Rs 649')?.kind)
      .toBe('cancel');
  });

  it('does not treat retention wording as a cancellation', () => {
    expect(classify('Cancel anytime — no commitment', '')?.kind).not.toBe('cancel');
  });

  it('separates an upcoming renewal from money already spent', () => {
    expect(classify('Your plan renews on 3 August', '')?.kind).toBe('renewal_notice');
  });

  it('reads a failed payment as failed, not as a charge', () => {
    expect(classify('Your payment failed', 'Please update your card')?.kind)
      .toBe('payment_failed');
  });

  it('needs billing context before treating a welcome mail as a signup', () => {
    // Newsletter welcomes outnumber real signups many to one.
    expect(classify('Welcome to our newsletter', 'Weekly stories')).toBeNull();
    expect(classify('Welcome to Notion', 'Your subscription is now active')?.kind).toBe('start');
  });

  it('returns null for unrelated mail', () => {
    expect(classify('Your parcel is out for delivery', '')).toBeNull();
  });
});

describe('extractMoney', () => {
  /**
   * The rule was "largest number wins", with no regard for what it was
   * denominated in — so a receipt carrying both "$50.00" and "₹500" picked 500,
   * because 500 is greater than 50. The user then tracks a ₹500 subscription
   * that actually costs them about ₹4,200, and every total, audit finding and
   * reminder in the app is built on that number.
   */
  it('does not compare amounts across currencies', () => {
    expect(extractMoney('Total $50.00 charged (approx ₹500)')).toEqual({
      amount: 50,
      currency: 'USD',
    });
  });

  /** The currency mentioned most often is the one being charged. */
  it('prefers the currency the receipt actually talks in', () => {
    const money = extractMoney('Amount ₹830 · Subtotal ₹830 · Tax ₹0 · was $9.99');
    expect(money?.currency).toBe('INR');
    expect(money?.amount).toBe(830);
  });

  it('reads rupees in several notations', () => {
    expect(extractMoney('Total ₹649')).toEqual({ amount: 649, currency: 'INR' });
    expect(extractMoney('Rs. 1,499 charged')).toEqual({ amount: 1499, currency: 'INR' });
    expect(extractMoney('INR 99 paid')).toEqual({ amount: 99, currency: 'INR' });
  });

  it('reads dollars', () => {
    expect(extractMoney('You paid $20.00')).toEqual({ amount: 20, currency: 'USD' });
    expect(extractMoney('54.99 USD')).toEqual({ amount: 54.99, currency: 'USD' });
  });

  it('takes the largest figure, which is the total on a receipt', () => {
    expect(extractMoney('Item ₹550, tax ₹99, total ₹649')?.amount).toBe(649);
  });

  it('ignores a discount figure sitting next to the real price', () => {
    expect(extractMoney('₹100 off — you paid ₹649')?.amount).toBe(649);
    expect(extractMoney('Save ₹200 today')).toBeUndefined();
  });

  it('does not capture currencies the app cannot convert', () => {
    // Narrowed to INR and USD; a euro figure must surface without a price
    // rather than be stored under a currency the totals cannot handle.
    expect(extractMoney('Total €19.99')).toBeUndefined();
    expect(extractMoney('¥1200 charged')).toBeUndefined();
  });

  it('returns undefined when there is no money at all', () => {
    expect(extractMoney('Your subscription is active')).toBeUndefined();
    expect(extractMoney('')).toBeUndefined();
  });
});

describe('registrableDomain', () => {
  it('collapses bulk-mail subdomains onto the brand', () => {
    expect(registrableDomain('email.netflix.com')).toBe('netflix.com');
    expect(registrableDomain('billing.stripe.com')).toBe('stripe.com');
  });

  it('keeps three labels for two-part TLDs', () => {
    expect(registrableDomain('mail.amazon.co.in')).toBe('amazon.co.in');
  });

  it('passes short hosts through', () => {
    expect(registrableDomain('cult.fit')).toBe('cult.fit');
    expect(registrableDomain('')).toBe('');
  });
});

describe('parseSender', () => {
  it('pulls the address out of an angle-bracketed From header', () => {
    const s = parseSender('Netflix <info@mailer.netflix.com>');
    expect(s.email).toBe('info@mailer.netflix.com');
    expect(s.domain).toBe('netflix.com');
    expect(s.displayName).toBe('Netflix');
  });

  it('handles a bare address', () => {
    expect(parseSender('receipts@spotify.com').domain).toBe('spotify.com');
  });
});

describe('isIgnoredSender', () => {
  it('drops banks outright', () => {
    expect(isIgnoredSender(parseSender('alerts@hdfcbank.com'), false)).toBe(true);
    expect(isIgnoredSender(parseSender('noreply@sbicard.com'), false)).toBe(true);
  });

  it('drops personal mail providers — a forwarded receipt is not your subscription', () => {
    expect(isIgnoredSender(parseSender('friend@gmail.com'), false)).toBe(true);
  });

  it('lets a catalog merchant through even when the domain is on the list', () => {
    // Uber and Swiggy sit on both lists: they do sell memberships, and the
    // catalog's `requires` gate is what separates those from ride receipts.
    expect(isIgnoredSender(parseSender('no-reply@uber.com'), true)).toBe(false);
  });

  it('keeps an unknown merchant', () => {
    expect(isIgnoredSender(parseSender('billing@somesaas.io'), false)).toBe(false);
  });
});

describe('queryExcludableDomains', () => {
  /**
   * The whole point of subtracting the catalog.
   *
   * These five sit in both lists, and isIgnoredSender only drops them when the
   * sender has no catalog entry — because iCloud+, LinkedIn Premium, Uber One,
   * Zomato Gold and Swiggy One are subscriptions people actually pay for.
   * Excluding them in the Gmail query would lose all five with no error and no
   * trace, which is the worst shape a bug can take in a scanner.
   */
  it('never excludes a domain that is also a known merchant', () => {
    const excludable = queryExcludableDomains();

    for (const domain of ['icloud.com', 'linkedin.com', 'uber.com', 'zomato.com', 'swiggy.in']) {
      expect(excludable).not.toContain(domain);
    }
  });

  /** It still has to exclude the thing it exists for. */
  it('excludes the banks and card issuers', () => {
    const excludable = queryExcludableDomains();

    expect(excludable).toContain('hdfcbank.com');
    expect(excludable).toContain('icicibank.com');
    expect(excludable).toContain('cred.club');
  });
});

describe('Indian payment rails', () => {
  /**
   * Paytm, PhonePe, BillDesk and PayU are a wallet, a statement sender and a
   * subscription processor all at once. They sit in IGNORED_DOMAINS for the
   * first two roles, and scan.ts checks isIgnoredSender before it checks
   * isPaymentProcessor — so without an exemption the gateway receipt is dropped
   * and the subject line naming the real merchant is never read.
   */
  it('does not treat a payment gateway as an ignored sender', () => {
    for (const domain of ['paytm.com', 'phonepe.com', 'billdesk.com', 'payu.in']) {
      const sender = { domain, host: domain, name: domain, address: `no-reply@${domain}` };
      expect(isIgnoredSender(sender as never, false)).toBe(false);
    }
  });

  /** And they must not be cut out of the Gmail query either. */
  it('never excludes a payment gateway from the search query', () => {
    const excludable = queryExcludableDomains();
    for (const domain of ['paytm.com', 'phonepe.com', 'billdesk.com', 'payu.in', 'razorpay.com']) {
      expect(excludable).not.toContain(domain);
    }
  });
});
