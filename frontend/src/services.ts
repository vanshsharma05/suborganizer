/**
 * Popular things people pay for again and again, so adding one takes a tap
 * and a price. Prices are left out on purpose: they change, and a wrong price
 * filled in for someone is worse than an empty box.
 */

import type { CategoryId } from './categories';

/** Services that do the same job, where paying for two is worth a second look. */
export type ServiceKind = 'video' | 'music' | 'storage' | 'ai';

export type Service = {
  name: string;
  domain?: string;
  category: CategoryId;
  kind?: ServiceKind;
  /** For things with no brand, where the category's picture says too little. */
  icon?: 'phone-portrait' | 'wifi' | 'flash' | 'barbell' | 'people' | 'cash' | 'umbrella';
};

export const SERVICES: readonly Service[] = [
  { name: 'Netflix', domain: 'netflix.com', category: 'Entertainment', kind: 'video' },
  { name: 'JioHotstar', domain: 'hotstar.com', category: 'Entertainment', kind: 'video' },
  { name: 'Amazon Prime', domain: 'amazon.in', category: 'Shopping' },
  { name: 'Spotify', domain: 'spotify.com', category: 'Entertainment', kind: 'music' },
  { name: 'YouTube Premium', domain: 'youtube.com', category: 'Entertainment' },
  { name: 'Rent', category: 'Bills' },
  { name: 'Mobile plan', category: 'Bills', icon: 'phone-portrait' },
  { name: 'Wi-Fi', category: 'Bills', icon: 'wifi' },
  { name: 'Electricity', category: 'Bills', icon: 'flash' },
  { name: 'Gym', category: 'Health', icon: 'barbell' },
  { name: 'House help', category: 'Bills', icon: 'people' },
  { name: 'Loan EMI', category: 'Bills', icon: 'cash' },
  { name: 'School fees', category: 'Education' },
  { name: 'Insurance', category: 'Bills', icon: 'umbrella' },
  { name: 'ChatGPT', domain: 'openai.com', category: 'Apps', kind: 'ai' },
  { name: 'Claude', domain: 'anthropic.com', category: 'Apps', kind: 'ai' },
  { name: 'Google One', domain: 'google.com', category: 'Apps', kind: 'storage' },
  { name: 'iCloud+', domain: 'icloud.com', category: 'Apps', kind: 'storage' },
  { name: 'Apple Music', domain: 'music.apple.com', category: 'Entertainment', kind: 'music' },
  { name: 'SonyLIV', domain: 'sonyliv.com', category: 'Entertainment', kind: 'video' },
  { name: 'ZEE5', domain: 'zee5.com', category: 'Entertainment', kind: 'video' },
  { name: 'JioSaavn', domain: 'jiosaavn.com', category: 'Entertainment', kind: 'music' },
  { name: 'Swiggy One', domain: 'swiggy.com', category: 'Food' },
  { name: 'Zomato Gold', domain: 'zomato.com', category: 'Food' },
  { name: 'Uber One', domain: 'uber.com', category: 'Travel' },
  { name: 'Microsoft 365', domain: 'microsoft.com', category: 'Apps' },
  { name: 'Canva', domain: 'canva.com', category: 'Apps' },
  { name: 'Adobe', domain: 'adobe.com', category: 'Apps' },
  { name: 'Dropbox', domain: 'dropbox.com', category: 'Apps', kind: 'storage' },
  { name: 'Notion', domain: 'notion.so', category: 'Apps' },
  { name: 'LinkedIn Premium', domain: 'linkedin.com', category: 'Apps' },
  { name: 'cult.fit', domain: 'cult.fit', category: 'Health' },
  { name: 'Audible', domain: 'audible.in', category: 'Entertainment' },
  { name: 'Kindle Unlimited', domain: 'amazon.in', category: 'Education' },
  { name: 'Coursera', domain: 'coursera.org', category: 'Education' },
  { name: 'Duolingo', domain: 'duolingo.com', category: 'Education' },
  { name: 'PlayStation Plus', domain: 'playstation.com', category: 'Entertainment' },
  { name: 'Xbox Game Pass', domain: 'xbox.com', category: 'Entertainment' },
];

/** Lowercase letters and digits only, so "Jio-Hotstar" and "JioHotstar" agree. */
export function plainName(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** The known service a typed name refers to, if any. */
export function serviceNamed(name: string): Service | undefined {
  const wanted = plainName(name);
  if (!wanted) return undefined;
  return SERVICES.find((s) => plainName(s.name) === wanted);
}

/** Services whose name contains what has been typed; all of them for nothing. */
export function searchServices(query: string): readonly Service[] {
  const wanted = plainName(query);
  return wanted ? SERVICES.filter((s) => plainName(s.name).includes(wanted)) : SERVICES;
}
