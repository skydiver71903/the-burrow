// THE DÉISE (Dec 28): what the wall's and the phone's Freezer share: the shelves' short names, search, grouping.
import type { FreezerItem, FreezerState } from '../api.ts';

/** Short names for chips (the wall's row, the phone's row); the full names head each shelf. */
export const SHELF_SHORT: Record<string, string> = {
  beef: 'Beef', pork: 'Pork', chicken: 'Chicken', fish: 'Fish', veg: 'Veg',
  potatoes: 'Potatoes', snacks: 'Snacks', breakfast: 'Breakfast', desserts: 'Desserts', other: 'Other',
};

export type Shelf = { id: string; label: string; items: FreezerItem[] };

function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9& ]+/g, ' ').split(/\s+/).filter(Boolean);
}

/** Every word typed must start a word of the name or its note ("chick sau" finds chicken sausage). Shelves have their own chips. */
export function matches(item: FreezerItem, query: string, _shelfLabel = ''): boolean {
  const asked = words(query);
  if (!asked.length) return true;
  const have = words(`${item.name} ${item.note}`);
  return asked.every((w) => have.some((h) => h.startsWith(w)));
}

/** The things still in (not ran out), by shelf, as the state orders them, after a shelf chip and the search. */
export function shelves(state: FreezerState | null, shelf: string | null, query: string): Shelf[] {
  if (!state) return [];
  return state.categories
    .filter((c) => shelf === null || c.id === shelf)
    .map((c) => ({
      id: c.id,
      label: c.label,
      items: state.items.filter((i) => i.category === c.id && i.qty !== 0 && matches(i, query, c.label)),
    }))
    .filter((s) => s.items.length > 0);
}

export function ranOut(state: FreezerState | null): FreezerItem[] {
  return state ? state.items.filter((i) => i.qty === 0) : [];
}

export function stockCount(state: FreezerState | null): number {
  return state ? state.items.filter((i) => i.qty !== 0).length : 0;
}

export function countText(item: FreezerItem): string {
  if (item.qty === null) return '?';
  return Number.isInteger(item.qty) ? String(item.qty) : item.qty.toFixed(1).replace(/\.0$/, '');
}

/** The last − or + on this screen, so it can be undone. */
export type LastStep = { id: string; name: string; from: string; to: string; by: -1 | 1 };

export function presentShelves(state: FreezerState | null): { id: string; short: string }[] {
  if (!state) return [];
  return state.categories
    .filter((c) => state.items.some((i) => i.category === c.id && i.qty !== 0))
    .map((c) => ({ id: c.id, short: SHELF_SHORT[c.id] ?? c.label }));
}
