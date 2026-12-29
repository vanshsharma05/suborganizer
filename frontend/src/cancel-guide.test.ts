import { describe, expect, it } from 'vitest';
import { APPLE_SUBSCRIPTIONS, cancelGuideFor, PLAY_SUBSCRIPTIONS } from './cancel-guide';

describe('cancelGuideFor', () => {
  it('returns the merchant guide for a known domain', () => {
    const g = cancelGuideFor({ domain: 'netflix.com' }, 'android');
    expect(g.url).toBe('https://www.netflix.com/cancelplan');
    expect(g.generic).toBeUndefined();
  });

  it('matches a subdomain to its brand', () => {
    expect(cancelGuideFor({ domain: 'billing.netflix.com' }, 'android').url)
      .toBe('https://www.netflix.com/cancelplan');
  });

  it('is case- and whitespace-insensitive', () => {
    expect(cancelGuideFor({ domain: '  NETFLIX.COM ' }, 'android').url)
      .toBe('https://www.netflix.com/cancelplan');
  });

  it('never confuses a lookalike domain for the real one', () => {
    // Endswith matching must respect the dot boundary, or notnetflix.com would
    // send someone to Netflix's cancellation page.
    expect(cancelGuideFor({ domain: 'notnetflix.com' }, 'android').generic).toBe(true);
    expect(cancelGuideFor({ domain: 'fakeamazon.in' }, 'android').generic).toBe(true);
  });

  it('falls back to Play for an unknown merchant', () => {
    const g = cancelGuideFor({ domain: 'somesaas.io' }, 'android');
    expect(g.generic).toBe(true);
    // Most in-app subscriptions on Android are billed by Google, and cancelling
    // on the merchant's own site does nothing to those.
    expect(g.url).toBe(PLAY_SUBSCRIPTIONS);
  });

  it('sends an iPhone to the App Store instead', () => {
    const g = cancelGuideFor({ domain: 'somesaas.io' }, 'ios');
    expect(g.url).toBe(APPLE_SUBSCRIPTIONS);
    expect(g.steps).toContain('App Store');
  });

  it('falls back when there is no domain at all', () => {
    expect(cancelGuideFor({ domain: null }, 'android').generic).toBe(true);
    expect(cancelGuideFor({ domain: '' }, 'android').generic).toBe(true);
    expect(cancelGuideFor({ domain: undefined }, 'android').generic).toBe(true);
  });

  it('always returns usable steps, guide or fallback', () => {
    for (const domain of ['netflix.com', 'openai.com', 'unknown.example', null]) {
      expect(cancelGuideFor({ domain }, 'android').steps.length).toBeGreaterThan(10);
    }
  });

  it('gives written steps where there is no dependable link', () => {
    // Guessing a settings URL is worse than none: a 404 costs the trust that
    // made the user tap it.
    const g = cancelGuideFor({ domain: 'openai.com' }, 'android');
    expect(g.url).toBeUndefined();
    expect(g.steps).toMatch(/Settings/i);
  });

  it('routes both Apple domains to Apple subscription management', () => {
    expect(cancelGuideFor({ domain: 'icloud.com' }, 'android').url)
      .toBe(cancelGuideFor({ domain: 'apple.com' }, 'android').url);
  });
});

describe('guide URLs', () => {
  it('are all https', () => {
    for (const domain of ['netflix.com', 'spotify.com', 'youtube.com', 'amazon.in', 'adobe.com']) {
      expect(cancelGuideFor({ domain }, 'android').url).toMatch(/^https:\/\//);
    }
  });
});
