/**
 * One set of categories for subscriptions and everyday spending alike.
 *
 * The order is the order segments sit in on the report ring. It was chosen so
 * neighbouring colours stay distinct with every common form of colour
 * blindness, in light and dark. Reordering or recolouring needs that rechecked.
 */

export const CATEGORIES = [
  { id: 'Food', label: 'Food', icon: 'restaurant', light: '#D9563A', dark: '#E8694C' },
  { id: 'Entertainment', label: 'Fun', icon: 'film', light: '#8A4FD0', dark: '#A06CE6' },
  { id: 'Health', label: 'Health', icon: 'heart', light: '#00A08C', dark: '#12A594' },
  { id: 'Education', label: 'Education', icon: 'school', light: '#3F52C4', dark: '#6573E8' },
  { id: 'Shopping', label: 'Shopping', icon: 'bag-handle', light: '#D9559A', dark: '#E06BA6' },
  { id: 'Bills', label: 'Bills', icon: 'home', light: '#C2840E', dark: '#CB8A0A' },
  { id: 'Apps', label: 'Apps', icon: 'apps', light: '#A03A6B', dark: '#B8507F' },
  { id: 'Groceries', label: 'Groceries', icon: 'basket', light: '#4C9A2A', dark: '#5FA83A' },
  { id: 'Travel', label: 'Travel', icon: 'car', light: '#2F8FD8', dark: '#3D9AE0' },
  { id: 'Other', label: 'Other', icon: 'ellipsis-horizontal', light: '#8A857C', dark: '#8F877D' },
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
