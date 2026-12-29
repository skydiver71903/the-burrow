// THE DÉISE (Dec 28): what the wall's and the phone's Ingredients share: short names, search, grouping, guesses.
// Every list goes by food type across the freezer, the fridge and the pantry, so "chicken" shows every chicken
// thing in the house and where each one is (Erik: "i want to see what i have of each item and where").
import type { FreezerItem, FreezerState } from '../api.ts';

/** Short names for chips (the wall's row, the phone's row); the full names head each group. */
export const SHELF_SHORT: Record<string, string> = {
  beef: 'Beef', chicken: 'Chicken', pork: 'Pork', fish: 'Fish', veg: 'Veg', fruit: 'Fruit', potatoes: 'Potatoes',
  dairy: 'Dairy', bread: 'Bread', pasta: 'Pasta & Rice', canned: 'Canned', sauces: 'Sauces', snacks: 'Snacks',
  breakfast: 'Breakfast', desserts: 'Desserts', drinks: 'Drinks', leftovers: 'Leftovers', other: 'Other',
};

export const PLACE_NAME: Record<string, string> = { freezer: 'Freezer', fridge: 'Fridge', pantry: 'Pantry' };

export type Shelf = { id: string; label: string; items: FreezerItem[] };

function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9& ]+/g, ' ').split(/\s+/).filter(Boolean);
}

/** Every word typed must start a word of the name or its note ("chick sau" finds chicken sausage). */
export function matches(item: FreezerItem, query: string): boolean {
  const asked = words(query);
  if (!asked.length) return true;
  const have = words(`${item.name} ${item.note}`);
  return asked.every((w) => have.some((h) => h.startsWith(w)));
}

/**
 * The things still there (not ran out), grouped by food type, after a type chip, a place and the search. Within a
 * type the same thing in two places sits together, so where each one is reads at a glance.
 */
export function shelves(state: FreezerState | null, shelf: string | null, query: string, place: string | null = null): Shelf[] {
  if (!state) return [];
  return state.categories
    .filter((c) => shelf === null || c.id === shelf)
    .map((c) => ({
      id: c.id,
      label: c.label,
      items: state.items.filter((i) => i.category === c.id && i.qty !== 0 && (place === null || i.place === place) && matches(i, query)),
    }))
    .filter((s) => s.items.length > 0);
}

export function ranOut(state: FreezerState | null): FreezerItem[] {
  return state ? state.items.filter((i) => i.qty === 0) : [];
}

export function stockCount(state: FreezerState | null, place: string | null = null): number {
  return state ? state.items.filter((i) => i.qty !== 0 && (place === null || i.place === place)).length : 0;
}

export function countText(item: FreezerItem): string {
  if (item.qty === null) return '?';
  return Number.isInteger(item.qty) ? String(item.qty) : item.qty.toFixed(1).replace(/\.0$/, '');
}

/** The last − or + on this screen, so it can be undone. */
export type LastStep = { id: string; name: string; from: string; to: string; by: -1 | 1 };

/** Food types that have something in them (in the place, if one is picked), for the chips. */
export function presentShelves(state: FreezerState | null, place: string | null = null): { id: string; short: string }[] {
  if (!state) return [];
  return state.categories
    .filter((c) => state.items.some((i) => i.category === c.id && i.qty !== 0 && (place === null || i.place === place)))
    .map((c) => ({ id: c.id, short: SHELF_SHORT[c.id] ?? c.label }));
}

/** − on the last one (or on a thing not counted) leaves 0: the screens then ask what to do with it. */
export function wasLast(before: FreezerItem, after: FreezerItem): boolean {
  return after.qty === 0 && before.qty !== 0;
}

// A first guess at the food type from the name, so the right chip is lit when something new goes in. Only a
// guess: the person picks another with one tap. First match wins, so more particular words come first.
const GUESSES: [RegExp, string][] = [
  [/\b(left ?overs?)\b/, 'leftovers'],
  [/\b(waffles?|pancakes?|cereal|oatmeal|oats|granola|bagels?|syrup)\b/, 'breakfast'],
  [/\b(ice cream|cakes?|pies?|cookies?|brownies?|popsicles?|sorbet)\b/, 'desserts'],
  [/\b(chicken|turkey|wings?|drumsticks?|thighs?)\b/, 'chicken'],
  [/\b(beef|steaks?|burgers?|roasts?|brisket|sirloin|meatballs?|ribeye|chuck)\b/, 'beef'],
  [/\b(pork|bacon|ham|sausages?|brats?|hot ?dogs?|prosciutto|chorizo|pepperoni|salami|chops?)\b/, 'pork'],
  [/\b(fish|salmon|cod|tuna|shrimp|prawns?|tilapia|haddock|scallops?|crab|lobster)\b/, 'fish'],
  [/\b(potato(es)?|fries|hash ?browns?|tots)\b/, 'potatoes'],
  [/\b(milk|cheese|cheddar|butter|yogh?urt|cream|eggs?)\b/, 'dairy'],
  [/\b(apples?|bananas?|berries|strawberr(y|ies)|blueberr(y|ies)|grapes?|oranges?|lemons?|limes?|peach(es)?|pears?|melon|pineapple|fruit)\b/, 'fruit'],
  [/\b(peas|corn|carrots?|broccoli|spinach|lettuce|onions?|peppers?|beans|edamame|cauliflower|vegetables?|veg|tomato(es)?|mushrooms?|celery|cucumbers?|greens)\b/, 'veg'],
  [/\b(bread|rolls?|buns?|flour|sugar|yeast|baking|tortillas?|wraps?|blaas?)\b/, 'bread'],
  [/\b(pasta|spaghetti|penne|noodles?|rice|quinoa|couscous|grains?|macaroni)\b/, 'pasta'],
  [/\b(canned|tins?|soup|broth|stock)\b/, 'canned'],
  [/\b(sauce|ketchup|mustard|mayo|mayonnaise|dressing|salsa|spices?|salt|oil|vinegar|seasoning|herbs?)\b/, 'sauces'],
  [/\b(chips|crisps|crackers|pretzels?|popcorn|pizza rolls|bites|samosas?|pierogies|potstickers|dumplings|nuts)\b/, 'snacks'],
  [/\b(juice|soda|water|beer|wine|coffee|tea|drinks?)\b/, 'drinks'],
];

export function guessShelf(name: string): string | null {
  const n = name.toLowerCase();
  for (const [pattern, id] of GUESSES) if (pattern.test(n)) return id;
  return null;
}

/**
 * Suggestions while typing a search: first the whole words in the house's names that start with what's typed
 * ("chi" → "chicken", which finds every chicken thing), then the names themselves, names that start with it first.
 * Only what is actually in the freezer, the fridge or the pantry is ever suggested.
 */
export function suggest(state: FreezerState | null, typed: string, most = 6): string[] {
  const asked = words(typed);
  if (!state || !asked.length) return [];
  const lastWord = asked[asked.length - 1]!;
  const before = asked.slice(0, -1);
  const stocked = state.items.filter((i) => i.qty !== 0);
  const wordCount = new Map<string, number>();
  for (const item of stocked) {
    const have = words(item.name);
    if (!before.every((w) => have.some((h) => h.startsWith(w)))) continue;
    for (const w of new Set(have)) if (w.length > 2 && w.startsWith(lastWord) && w !== lastWord) wordCount.set(w, (wordCount.get(w) ?? 0) + 1);
  }
  const wordsFirst = [...wordCount.entries()]
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([w]) => [...before, w].join(' '));
  const names = [...new Set(stocked.filter((i) => matches(i, typed)).map((i) => i.name))]
    .sort((a, b) => Number(!a.toLowerCase().startsWith(typed.trim().toLowerCase())) - Number(!b.toLowerCase().startsWith(typed.trim().toLowerCase())) || a.localeCompare(b));
  const out: string[] = [];
  for (const s of [...wordsFirst.slice(0, 2), ...names]) {
    if (!out.some((o) => o.toLowerCase() === s.toLowerCase())) out.push(s);
    if (out.length === most) break;
  }
  return out;
}
