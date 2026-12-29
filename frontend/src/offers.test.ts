import { describe, expect, it } from 'vitest';
import { bestOffers } from './offers';

const phase = (formattedPrice: string, priceAmountMicros: string, billingPeriod: string) =>
  ({ formattedPrice, priceAmountMicros, billingPeriod });

const offer = (basePlanId: string, offerToken: string, ...pricingPhaseList: object[]) =>
  ({ basePlanId, offerToken, pricingPhases: { pricingPhaseList } });

const YEAR = phase('₹199.00', '199000000', 'P1Y');
const FREE_WEEK = phase('Free', '0', 'P1W');

const product = (...offers: object[]) => ({ subscriptionOfferDetailsAndroid: offers });

describe('bestOffers', () => {
  it('reads a plain plan', () => {
    expect(bestOffers(product(offer('yearly', 'a', YEAR)))).toEqual([
      { id: 'yearly', price: '₹199', trialDays: 0, offerToken: 'a' },
    ]);
  });

  it('prefers the offer with a free trial, whichever order they arrive in', () => {
    const plain = offer('yearly', 'plain', YEAR);
    const trial = offer('yearly', 'trial', FREE_WEEK, YEAR);
    for (const list of [[plain, trial], [trial, plain]]) {
      expect(bestOffers(product(...list))[0]).toMatchObject({ offerToken: 'trial', trialDays: 7 });
    }
  });

  it('never shows a trial price as the price', () => {
    expect(bestOffers(product(offer('yearly', 't', FREE_WEEK, YEAR)))[0].price).toBe('₹199');
  });

  it('does not call a cheap first month free', () => {
    const intro = offer('monthly', 'i', phase('₹19.00', '19000000', 'P1M'), phase('₹59.00', '59000000', 'P1M'));
    expect(bestOffers(product(intro))[0]).toMatchObject({ price: '₹59', trialDays: 0 });
  });

  it('drops only decimals that say nothing', () => {
    const priced = (price: string) => bestOffers(product(offer('yearly', 'p', phase(price, '1', 'P1Y'))))[0].price;
    expect(priced('₹1,000.00')).toBe('₹1,000');
    expect(priced('2,00 €')).toBe('2 €');
    expect(priced('$2.99')).toBe('$2.99');
    expect(priced('¥1,000')).toBe('¥1,000');
  });

  it('skips plans it does not know and answers it cannot read', () => {
    expect(bestOffers(product(offer('weekly', 'w', YEAR), { basePlanId: 'yearly' }))).toEqual([]);
    expect(bestOffers(null)).toEqual([]);
    expect(bestOffers({})).toEqual([]);
  });
});
