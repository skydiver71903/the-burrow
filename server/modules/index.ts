import type { DB } from '../db.ts';
import type { BurrowModule } from '../module.ts';
import { habitsFrom } from '../daily-habits.ts';
import { scriptorium } from './scriptorium/index.ts';
import { owlery } from './owlery/index.ts';
import { grocery } from './grocery/index.ts';
import { calendar } from './calendar/index.ts';
import { music } from './music/index.ts';
import { pensieve } from './pensieve/index.ts';
import { todo } from './todo/index.ts';
import { freezer } from './freezer/index.ts';
import { petcare } from './petcare/index.ts';
import { map } from './map/index.ts';
import { news } from './news/index.ts';
import { weather } from './weather/index.ts';
import { clock } from './clock/index.ts';
import { recipes } from './recipes/index.ts';

/**
 * THE REGISTRY.
 *
 * One line per module, and that line is the module's entire connection to the
 * app. Delete it and the module vanishes from the schema plan, the API, the
 * navigation, the home screen, the wall panel and the export — with no other
 * edit anywhere in the codebase. (ISC-42)
 */
export const MODULES: BurrowModule[] = [scriptorium, owlery, grocery, recipes, freezer, calendar, music, pensieve, todo, petcare, map, news, weather, clock];

// Tasks asks the registered modules for the daily habits they keep (the contract's `dailyHabits`).
habitsFrom(() => MODULES);

/**
 * THE DÉISE: modules kept registered (their tables, data and routes stay intact)
 * but taken off every screen: no nav entry, no home widget, no wall block.
 * The Remembrall (scriptorium, the flashcards) is hidden rather than deleted
 * because seed, media and the AI helpers still import it. Delete its line from
 * MODULES instead once those ties are cut.
 */
export const HIDDEN_MODULES: ReadonlySet<string> = new Set(['scriptorium']);

/** THE DÉISE: modules shown on the kitchen wall only: their wall block is served, but no nav entry or home widget on phones. */
export const WALL_ONLY_MODULES: ReadonlySet<string> = new Set(['news', 'weather', 'clock']);

export function moduleById(id: string): BurrowModule | undefined {
  return MODULES.find((m) => m.id === id);
}

/**
 * Start every module's background work. The SERVER calls this; `createApp`
 * deliberately does not, so building the app in a test or a script never
 * acquires a timer (`server/module.ts` § start).
 */
export function startModules(db: DB, mods: BurrowModule[] = MODULES): void {
  for (const m of mods) m.start?.(db);
}

// These take the module list as an argument so a test can pass a filtered one
// and watch the whole surface disappear — which is the actual claim.
export function allMigrations(mods: BurrowModule[] = MODULES) {
  return mods.flatMap((m) => m.migrations);
}

export function navigation(
  mods: BurrowModule[] = MODULES,
  viewer?: { admin?: boolean; family?: boolean; scopes?: string[] },
) {
  const scopes = viewer?.scopes;
  const shown = mods.filter((module) => !HIDDEN_MODULES.has(module.id) && !WALL_ONLY_MODULES.has(module.id));
  const visibleModules = scopes
    ? shown.filter(
        (module) =>
          scopes.includes('*') || scopes.includes(`${module.id}:read`),
      )
    : shown;
  return [
    { label: 'Home', glyph: '🏠', href: '/', order: 10 },
    ...visibleModules.filter(m => !m.parentsOnly || viewer?.admin === true).map((m) => m.nav),
    ...(viewer?.family === false
      ? []
      : [{ label: 'Family', glyph: '🃏', href: '/family', order: 90 }]),
    ...(viewer?.admin
      ? [
          { label: 'The kitchen wall', glyph: '🖼', href: '/wall-settings', order: 79, adminOnly: true },
          { label: 'Keeper', glyph: '🗝', href: '/admin', order: 95 },
        ]
      : []),
  ].sort((a, b) => a.order - b.order);
}
