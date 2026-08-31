import { describe, expect, it } from 'vitest';
import { parseExpense, readMerchant, type ExpenseInput } from './expenses';

const AUG_12 = Date.parse('2026-08-12T14:22:00+05:30');

const mail = (subject: string, snippet = ''): ExpenseInput => ({
  messageId: 'm1',
  subject,
  snippet,
  date: AUG_12,
});

describe('parseExpense — real transactions', () => {
  it('reads an HDFC card alert', () => {
    const e = parseExpense(
      mail(
        'Alert: Update on your HDFC Bank Credit Card',
        'Thank you for using your HDFC Bank Credit Card ending 4417 for Rs 1,299.00 at SWIGGY on 12-08-26.',
      ),
    );
    expect(e).not.toBeNull();
    expect(e?.merchant).toBe('Swiggy');
    expect(e?.amount).toBe(1299);
    expect(e?.currency).toBe('INR');
    expect(e?.category).toBe('Food');
    expect(e?.spentOn).toBe('2026-08-12');
    expect(e?.confidence).toBe('high');
  });

  it('reads an ICICI alert, where the merchant sits after Info:', () => {
    const e = parseExpense(
      mail(
        'Transaction alert',
        'Your ICICI Bank Credit Card XX1234 has been used for a transaction of INR 2,499.00 on Aug 12, 2026 at 14:22:11. Info: AMAZON RETAIL IN.',
      ),
    );
    expect(e?.merchant).toBe('Amazon');
    expect(e?.amount).toBe(2499);
    expect(e?.category).toBe('Shopping');
  });

  it('reads an SBI spend alert', () => {
    const e = parseExpense(
      mail('SBI Card', 'Rs.1,200.00 spent on your SBI Credit Card ending 9012 at FLIPKART on 12-08-26'),
    );
    expect(e?.merchant).toBe('Flipkart');
    expect(e?.amount).toBe(1200);
  });

  it('reads a UPI debit and keeps the payee', () => {
    const e = parseExpense(
      mail('UPI transaction', 'Rs.250.00 has been debited from account **1234 to VPA bluetokai@okhdfcbank on 12-08-26.'),
    );
    expect(e?.amount).toBe(250);
    expect(e?.merchant).toBe('Bluetokai');
    expect(e?.confidence).toBe('high');
  });

  it('picks up the card so spending can be grouped by it', () => {
    const e = parseExpense(
      mail('Alert', 'Rs 899 spent using your Axis Bank Visa Card ending 4417 at UBER on 12-08-26'),
    );
    expect(e?.paymentMethod).toBeTruthy();
    expect(e?.merchant).toBe('Uber');
    expect(e?.category).toBe('Transport');
  });

  it('keeps an unreadable merchant as a low-confidence row rather than dropping it', () => {
    const e = parseExpense(mail('Alert', 'Rs 500.00 has been debited from your account.'));
    expect(e).not.toBeNull();
    expect(e?.amount).toBe(500);
    expect(e?.confidence).toBe('low');
  });
});

describe('parseExpense — everything that must not become spending', () => {
  // Each of these contains an amount and at least one spend-shaped word, which
  // is why the refusal has to be explicit rather than incidental.
  const REFUSED: [string, string][] = [
    ['a statement, which double-counts the whole month',
      'Your HDFC Bank Credit Card Statement for Jul 2026. Total Amount Due Rs 24,509.00'],
    ['a minimum due reminder',
      'SBI Card e-Statement | Minimum Amount Due Rs 1,250 | Due date 12 Aug'],
    ['money arriving',
      'Rs 45,000.00 has been credited to your account on 12-08-26. Salary credited.'],
    ['a refund',
      'Refund of Rs 1,299.00 processed for your order at AMAZON'],
    ['a reversal',
      'Transaction of Rs 500 at SWIGGY has been reversed and credited to your account'],
    ['cashback',
      'Cashback of Rs 50 credited to your account for your transaction at ZOMATO'],
    ['a failed payment',
      'Your transaction of Rs 999 at NETFLIX was declined due to insufficient funds'],
    ['a balance alert',
      'Your account XX1234 Avl Bal is Rs 12,340.55 as on 12-08-26'],
    ['an OTP',
      'OTP for your transaction of Rs 2,000 at AMAZON is 448120. Do not share.'],
    ['a credit limit notice',
      'Your available limit on card ending 4417 is Rs 1,45,000'],
  ];

  for (const [what, snippet] of REFUSED) {
    it(`refuses ${what}`, () => {
      expect(parseExpense(mail('Alert', snippet))).toBeNull();
    });
  }

  it('refuses mail with no amount at all', () => {
    expect(parseExpense(mail('Alert', 'Your card was used at SWIGGY today.'))).toBeNull();
  });
});

describe('the credit/debit ambiguity in UPI wording', () => {
  // One transaction described from both ends. Read carelessly, "credited" wins
  // and every UPI payment is lost; read too loosely, real credits get imported.
  it('imports a UPI debit that also mentions crediting the merchant', () => {
    const e = parseExpense(
      mail('UPI', 'Rs 320.00 debited from your A/c and credited to VPA zeptomarketplace@ybl on 12-08-26'),
    );
    expect(e?.amount).toBe(320);
    expect(e?.merchant).toBe('Zepto');
  });

  it('still refuses a credit to the user', () => {
    const e = parseExpense(mail('UPI', 'Rs 320.00 has been credited to your account from RAHUL'));
    expect(e).toBeNull();
  });
});

describe('brand matching must not invent a label', () => {
  // 'Vi' is two letters, and a prefix match on it filed Vistara and Vijay
  // Sales as a phone bill. A wrong label is worse than 'Other': one is a fact
  // the app made up about someone's money, the other is an honest gap.
  it('does not let a short brand swallow an unrelated merchant', () => {
    expect(readMerchant('spent at VISTARA on 12-08-26')?.merchant).not.toBe('Vi');
    expect(readMerchant('spent at VIJAY SALES on 12-08-26')?.merchant).not.toBe('Vi');
    expect(readMerchant('spent at KFCORP SOLUTIONS on 12-08-26')?.merchant).not.toBe('KFC');
  });

  it('still matches a short brand when it stands as its own word', () => {
    expect(readMerchant('spent at KFC on 12-08-26')?.merchant).toBe('KFC');
    expect(readMerchant('spent at VODAFONE on 12-08-26')?.merchant).toBe('Vi');
  });

  it('still runs a long brand into a UPI handle', () => {
    expect(readMerchant('to VPA zeptomarketplace@ybl on 12-08-26')?.merchant).toBe('Zepto');
    expect(readMerchant('spent at AMAZONBASICS on 12-08-26')?.merchant).toBe('Amazon');
  });

  // ola matches 'OLA ELECTRIC' too, so order decides which wins.
  it('does not file a scooter payment as a cab ride', () => {
    expect(readMerchant('spent at OLA ELECTRIC on 12-08-26')?.merchant).toBe('Ola Electric');
    expect(readMerchant('spent at OLACABS on 12-08-26')?.merchant).toBe('Ola');
  });
});

describe('readMerchant', () => {
  it('does not mistake a timestamp for a shop', () => {
    expect(readMerchant('transaction of INR 100 on Aug 12, 2026 at 14:22:11')).toBeNull();
  });

  it('does not return filler words', () => {
    expect(readMerchant('Rs 500 debited from your account')).toBeNull();
    expect(readMerchant('payment to your card')).toBeNull();
  });

  it('tidies a shouted merchant string', () => {
    expect(readMerchant('spent at BLUE TOKAI COFFEE on 12-08-26')?.merchant)
      .toBe('Blue Tokai Coffee');
  });

  it('leaves an already-cased name alone', () => {
    expect(readMerchant('spent at Blue Tokai on 12-08-26')?.merchant).toBe('Blue Tokai');
  });
});
