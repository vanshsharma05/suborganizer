/** The likely category of a typed name, so most payments need no choosing. */

import type { CategoryId } from './categories';
import { serviceNamed } from './services';

const HINTS: readonly [CategoryId, RegExp][] = [
  ['Groceries', /blinkit|zepto|instamart|big\s?basket|dmart|jiomart|grocer|vegetable|fruit|milk|kirana|\bration\b/i],
  ['Food', /swiggy|zomato|domino|pizza|mcd|kfc|burger|starbucks|caf|coffee|\btea\b|\bchai(?!r)|lunch|dinner|breakfast|snack|restaurant|dhaba|biryani|bakery|\bfood\b|\beat/i],
  ['Travel', /\buber|\bola\b|rapido|\bauto\b|taxi|\bcab\b|metro|\bbus\b|\btrains?\b|irctc|flight|indigo|petrol|diesel|fuel|\bcng\b|parking|toll|fastag|hotel|\boyo\b/i],
  ['Shopping', /amazon|flipkart|myntra|ajio|meesho|nykaa|cloth|shoe|shirt|\bmall\b|gift/i],
  ['Health', /pharm|medic|doctor|hospital|clinic|dentist|1mg|apollo|\bgym\b|yoga|salon|\bhair/i],
  ['Entertainment', /movie|cinema|pvr|inox|bookmyshow|game|concert|party/i],
  ['Education', /school|college|tuition|course|book|udemy|coursera|stationery|exam/i],
  ['Bills', /\brent\b|electric|power bill|water bill|\bgas\b|cylinder|recharge|jio|airtel|\bvi\b|broadband|wi-?fi|maid|\bemi\b|insurance|maintenance/i],
];

/** Null when the name says nothing, so nothing is filled in. */
export function guessCategory(name: string): CategoryId | null {
  return serviceNamed(name)?.category ?? HINTS.find(([, words]) => words.test(name))?.[0] ?? null;
}
