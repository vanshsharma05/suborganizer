/**
 * Where to actually stop a payment.
 *
 * Deciding to cancel is easy and finding the page is not, which is why people
 * keep paying. A link is given only where the page is known and stable; a dead
 * link costs more trust than written steps do.
 */

import type { Subscription } from './api';

export const PLAY_SUBSCRIPTIONS = 'https://play.google.com/store/account/subscriptions';
export const APPLE_SUBSCRIPTIONS = 'https://apps.apple.com/account/subscriptions';

type CancelGuide = {
  /** Direct destination, when there is a dependable one. */
  url?: string;
  /** What to do — shown whether or not there is a link. */
  steps: string;
  /** True when this is the fallback rather than a known merchant. */
  generic?: boolean;
};

/**
 * Keyed on the domain stored with each subscription.
 */
const GUIDES: Record<string, CancelGuide> = {
  'netflix.com': {
    url: 'https://www.netflix.com/cancelplan',
    steps: 'Sign in and confirm. You keep access until the end of the paid period.',
  },
  'spotify.com': {
    url: 'https://www.spotify.com/account/subscription/',
    steps: 'Under your plan, choose Cancel Premium. It reverts to the free tier at period end.',
  },
  'youtube.com': {
    url: 'https://www.youtube.com/paid_memberships',
    steps: 'Covers Premium and individual channel memberships. Pick the one to end.',
  },
  'google.com': {
    url: 'https://one.google.com/settings',
    steps:
      'For Google One and Drive storage. Anything else from Google is stopped in the Play Store, under Payments & subscriptions.',
  },
  'amazon.in': {
    url: 'https://www.amazon.in/gp/primecentral',
    steps: 'Choose End membership. Amazon offers a partial refund if you have used it little.',
  },
  'amazon.com': {
    url: 'https://www.amazon.com/gp/primecentral',
    steps: 'Choose End membership. A partial refund may be offered.',
  },
  'adobe.com': {
    url: 'https://account.adobe.com/plans',
    steps:
      'Adobe charges an early-termination fee on annual plans cancelled mid-term — check before confirming.',
  },
  'microsoft.com': {
    url: 'https://account.microsoft.com/services',
    steps: 'Covers Microsoft 365, Xbox and OneDrive. Turn off recurring billing on the plan.',
  },
  'dropbox.com': {
    url: 'https://www.dropbox.com/account/plan',
    steps: 'Cancel the plan. Files over the free limit become read-only, not deleted.',
  },
  'apple.com': {
    url: APPLE_SUBSCRIPTIONS,
    steps: 'All Apple subscriptions — iCloud+, Music, TV+, Arcade — are managed in one place.',
  },
  'icloud.com': {
    url: APPLE_SUBSCRIPTIONS,
    steps: 'iCloud+ is billed by Apple. Downgrade to the free 5 GB tier here.',
  },
  'linkedin.com': {
    url: 'https://www.linkedin.com/premium/manage/',
    steps: 'Cancel Premium. Your profile stays; only the Premium features stop.',
  },
  'github.com': {
    url: 'https://github.com/settings/billing',
    steps: 'Downgrade the plan to Free. Private repos stay, some features stop.',
  },
  'patreon.com': {
    url: 'https://www.patreon.com/settings/memberships',
    steps: 'Each creator is a separate membership — cancel them individually.',
  },
  'nordvpn.com': {
    url: 'https://my.nordaccount.com/',
    steps: 'Under Subscriptions, turn off auto-renew.',
  },
  'anthropic.com': {
    url: 'https://claude.ai/settings/billing',
    steps: 'Cancel the plan under Billing. Access continues to the end of the period.',
  },

  // Known merchants without a link I would stake a tap on.
  'openai.com': {
    steps:
      'Open ChatGPT, then Settings → Subscription → Manage → Cancel plan. If you subscribed on Android, cancel in Google Play instead.',
  },
  'notion.so': {
    steps: 'Settings & members → Billing → Change plan → Downgrade to Free.',
  },
  'hotstar.com': {
    steps:
      'My Account → Subscription → Cancel. If you subscribed through Play or Jio, cancel there — not in the app.',
  },
  'canva.com': {
    steps: 'Account settings → Billing & plans → Cancel subscription.',
  },
  'figma.com': {
    steps: 'Admin → Billing → downgrade the seat to Starter.',
  },
  'coursera.org': {
    steps: 'Account settings → My purchases → Manage subscription → Cancel.',
  },
  'audible.in': {
    steps: 'Account details → Cancel membership. Books you own stay yours.',
  },
  'audible.com': {
    steps: 'Account details → Cancel membership. Books you own stay yours.',
  },
  'swiggy.com': {
    steps: 'Swiggy app → Account → Swiggy One → Manage → Cancel. In-app only.',
  },
  'zomato.com': {
    steps: 'Zomato app → Account → your membership → Cancel. In-app only.',
  },
  'cult.fit': {
    steps: 'cult.fit app → Profile → Memberships → Cancel. Support may need to confirm.',
  },
  'blinkit.com': {
    steps: 'Blinkit app → Account → your plan → Cancel. In-app only.',
  },
  'uber.com': {
    steps: 'Uber app → Account → Uber One → Manage membership → End membership.',
  },
};

function fallbackFor(os: string): CancelGuide {
  const apple = os === 'ios';
  return {
    url: apple ? APPLE_SUBSCRIPTIONS : PLAY_SUBSCRIPTIONS,
    steps: `If you signed up inside an app, ${apple ? 'the App Store' : 'Google Play'} takes the payment and that is the only place to stop it. Otherwise sign in on their website or call them. If you pay by UPI, also remove the AutoPay mandate in your UPI app.`,
    generic: true,
  };
}

/** Sold by Amazon, but not on the page that ends Prime. */
const KINDLE: CancelGuide = {
  steps: 'Amazon → Account & Lists → Memberships & subscriptions → Kindle Unlimited → Cancel. You can read until the end of the paid period.',
};

/** How to cancel this. Always has an answer, even for a company we do not know. */
export function cancelGuideFor(sub: Pick<Subscription, 'domain' | 'name'>, os: string): CancelGuide {
  if (/kindle/i.test(sub.name)) return KINDLE;
  const domain = (sub.domain ?? '').trim().toLowerCase();
  // "billing.netflix.com" is still Netflix.
  const known = Object.keys(GUIDES).find((d) => domain === d || domain.endsWith(`.${d}`));
  return known ? GUIDES[known] : fallbackFor(os);
}
