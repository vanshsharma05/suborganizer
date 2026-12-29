import { describe, expect, it } from 'vitest';
import { APPLE_SUBSCRIPTIONS, cancelGuideFor, PLAY_SUBSCRIPTIONS } from './cancel-guide';

const guide = (sub: { domain?: string | null; name?: string }, os: string) =>
  cancelGuideFor({ name: 'Something', domain: null, ...sub }, os);

describe('cancelGuideFor', () => {
  it('returns the merchant guide for a known domain', () => {
    const g = guide({ domain: 'netflix.com' }, 'android');
    expect(g.url).toBe('https://www.netflix.com/cancelplan');
    expect(g.generic).toBeUndefined();
  });

  it('matches a subdomain to its brand', () => {
    expect(guide({ domain: 'billing.netflix.com' }, 'android').url)
      .toBe('https://www.netflix.com/cancelplan');
  });

  it('is case- and whitespace-insensitive', () => {
    expect(guide({ domain: '  NETFLIX.COM ' }, 'android').url)
      .toBe('https://www.netflix.com/cancelplan');
  });

  it('never confuses a lookalike domain for the real one', () => {
    // Endswith matching must respect the dot boundary, or notnetflix.com would
    // send someone to Netflix's cancellation page.
    expect(guide({ domain: 'notnetflix.com' }, 'android').generic).toBe(true);
    expect(guide({ domain: 'fakeamazon.in' }, 'android').generic).toBe(true);
  });

  it('falls back to Play for an unknown merchant', () => {
    const g = guide({ domain: 'somesaas.io' }, 'android');
    expect(g.generic).toBe(true);
    // Most in-app subscriptions on Android are billed by Google, and cancelling
    // on the merchant's own site does nothing to those.
    expect(g.url).toBe(PLAY_SUBSCRIPTIONS);
  });

  it('sends an iPhone to the App Store instead', () => {
    const g = guide({ domain: 'somesaas.io' }, 'ios');
    expect(g.url).toBe(APPLE_SUBSCRIPTIONS);
    expect(g.steps).toContain('App Store');
  });

  it('falls back when there is no domain at all', () => {
    expect(guide({ domain: null }, 'android').generic).toBe(true);
    expect(guide({ domain: '' }, 'android').generic).toBe(true);
    expect(guide({ domain: undefined }, 'android').generic).toBe(true);
  });

  it('does not send Kindle readers to the page that ends Prime', () => {
    expect(guide({ domain: 'amazon.in', name: 'Kindle Unlimited' }, 'android').steps).toContain('Kindle');
    expect(guide({ domain: 'amazon.in', name: 'Amazon Prime' }, 'android').url).toContain('prime');
  });

  it('has steps for every service it suggests that has a guide', () => {
    expect(guide({ domain: 'swiggy.com' }, 'android').steps).toContain('Swiggy One');
  });

  it('always returns usable steps, guide or fallback', () => {
    for (const domain of ['netflix.com', 'openai.com', 'unknown.example', null]) {
      expect(guide({ domain }, 'android').steps.length).toBeGreaterThan(10);
    }
  });

  it('gives written steps where there is no dependable link', () => {
    // Guessing a settings URL is worse than none: a 404 costs the trust that
    // made the user tap it.
    const g = guide({ domain: 'openai.com' }, 'android');
    expect(g.url).toBeUndefined();
    expect(g.steps).toMatch(/Settings/i);
  });

  it('routes both Apple domains to Apple subscription management', () => {
    expect(guide({ domain: 'icloud.com' }, 'android').url)
      .toBe(guide({ domain: 'apple.com' }, 'android').url);
  });
});

describe('guide URLs', () => {
  it('are all https', () => {
    for (const domain of ['netflix.com', 'spotify.com', 'youtube.com', 'amazon.in', 'adobe.com']) {
      expect(guide({ domain }, 'android').url).toMatch(/^https:\/\//);
    }
  });
});
