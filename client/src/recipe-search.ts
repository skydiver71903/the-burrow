/**
 * THE DÉISE (Erik: "eventually a search feature"; Dec 30): find a recipe by its name or by what's in it, the same on
 * the wall and the phone. Every word typed must start a word; a recipe found by name isn't listed again for an
 * ingredient. `has` is the ingredient that matched, as the card says it.
 */
type Findable = { title: string; source: string | null; has: readonly string[] };

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const wordsOf = (text: string) => plain(text).split(/[^a-z0-9]+/).filter(Boolean);
const matches = (text: string, asked: readonly string[]) => { const words = wordsOf(text); return asked.every((a) => words.some((w) => w.startsWith(a))); };

export function findRecipes<T extends Findable>(recipes: readonly T[], typed: string): { named: T[]; inside: { recipe: T; has: string }[] } {
  const asked = wordsOf(typed);
  if (!asked.length) return { named: [], inside: [] };
  const named: T[] = [];
  const inside: { recipe: T; has: string }[] = [];
  for (const recipe of recipes) {
    if (matches(`${recipe.title} ${recipe.source ?? ''}`, asked)) { named.push(recipe); continue; }
    // "chicken cream": both are in it, perhaps on two lines. The line shown is the first that matches any of them.
    const lines = recipe.has.filter((line) => asked.some((a) => matches(line, [a])));
    if (asked.every((a) => matches(`${recipe.title} ${lines.join(' ')}`, [a]))) inside.push({ recipe, has: lines.find((l) => matches(l, asked)) ?? lines.join(', ') });
  }
  return { named, inside };
}
