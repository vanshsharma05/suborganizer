/**
 * One set of categories for subscriptions and everyday spending alike.
 *
 * The colours all come from the app's own sunrise, orange through rose to
 * violet. Wherever one is used the name is written beside it, so nothing
 * depends on telling two of them apart.
 */

export const CATEGORIES = [
  { id: 'Food', label: 'Food', icon: 'restaurant', light: '#FF7A3D', dark: '#FF8A4F' },
  { id: 'Entertainment', label: 'Fun', icon: 'film', light: '#6450D6', dark: '#6E5CE0' },
  { id: 'Health', label: 'Health', icon: 'heart', light: '#E0658F', dark: '#D8608C' },
  { id: 'Education', label: 'Education', icon: 'school', light: '#E8963A', dark: '#D98A2B' },
  { id: 'Shopping', label: 'Shopping', icon: 'bag-handle', light: '#3A2F7D', dark: '#EAE5FF' },
  { id: 'Bills', label: 'Bills', icon: 'home', light: '#8B7CEB', dark: '#8B7CEB' },
  { id: 'Apps', label: 'Apps', icon: 'apps', light: '#A8467F', dark: '#B85A93' },
  { id: 'Groceries', label: 'Groceries', icon: 'basket', light: '#FFB184', dark: '#F0A57C' },
  { id: 'Travel', label: 'Travel', icon: 'car', light: '#BCB0F7', dark: '#BDB3F8' },
  { id: 'Other', label: 'Other', icon: 'ellipsis-horizontal', light: '#A7A2B5', dark: '#6A6579' },
] as const;

export type Category = (typeof CATEGORIES)[number];
export type CategoryId = Category['id'];

/** Names written by earlier versions, which kept two separate lists. */
const ALIASES: Record<string, CategoryId> = {
  Transport: 'Travel',
  Fuel: 'Travel',
  Utilities: 'Bills',
  Music: 'Entertainment',
  News: 'Entertainment',
  Productivity: 'Apps',
  Storage: 'Apps',
  Fitness: 'Health',
};

const BY_ID = new Map<string, Category>(CATEGORIES.map((c) => [c.id, c]));
const OTHER = CATEGORIES[CATEGORIES.length - 1];

/** The category a stored name belongs to. Anything unrecognised is Other. */
export function categoryOf(stored: string | null | undefined): Category {
  if (!stored) return OTHER;
  return BY_ID.get(ALIASES[stored] ?? stored) ?? OTHER;
}

/** Every stored name that counts towards this category, newest name first. */
export function storedNamesFor(id: CategoryId): string[] {
  return [id, ...Object.keys(ALIASES).filter((name) => ALIASES[name] === id)];
}
