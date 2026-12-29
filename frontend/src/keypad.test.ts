import { expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ View: 'View' }));
vi.mock('@expo/vector-icons/Ionicons', () => ({ default: 'Icon' }));
vi.mock('./ui', () => ({ Button: 'Button', Sheet: 'Sheet' }));
vi.mock('./text', () => ({ Text: 'Text' }));
vi.mock('./theme', () => ({ radius: {}, themed: () => () => ({}), useTheme: () => ({}) }));
vi.mock('./currency', () => ({ symbolFor: () => '₹' }));
vi.mock('./motion', () => ({ Press: 'Press', groupDigits: (n: number) => n.toLocaleString('en-IN') }));

/* eslint-disable import/first -- the mocks have to be in place before this loads. */
import { amountText, pressKey, toTyped } from './keypad';

const type = (keys: string): string =>
  [...keys].reduce((so, k) => pressKey(so, (k === '<' ? 'back' : k) as Parameters<typeof pressKey>[1]), '');

it('types whole amounts and fractions', () => {
  expect(type('1299')).toBe('1299');
  expect(type('12.505')).toBe('12.50');
  expect(type('1.2.3')).toBe('1.23');
});
it('drops a leading zero but allows 0.50', () => {
  expect(type('05')).toBe('5');
  expect(type('.5')).toBe('0.5');
});
it('deletes one key at a time and stops at empty', () => {
  expect(type('12<')).toBe('1');
  expect(type('1<<')).toBe('');
});
it('stops at nine digits', () => expect(type('12345678901')).toBe('123456789'));
it('shows commas while typing', () => {
  expect(amountText('123456.', 'INR')).toBe('₹1,23,456.');
  expect(amountText('', 'INR')).toBe('₹0');
});
it('starts from a stored amount', () => {
  expect(toTyped(199)).toBe('199');
  expect(toTyped(9.99)).toBe('9.99');
  expect(toTyped(0)).toBe('');
});
