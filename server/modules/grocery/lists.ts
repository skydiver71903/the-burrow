/**
 * THE DÉISE (Erik, 2026-12-31: "is there a way to choose which list i am looking at"): the family's AnyList lists.
 * Home Assistant names them (ha.deiseAnyLists); each can be shown on the Déise or not, in /admin → Groceries, and
 * one is the main list: the home board's Groceries card, and where Ingredients' "add to Groceries" goes.
 * A house without AnyList has one list, ''.
 */
import type { DB } from '../../db.ts';
import { badRequest, notFound } from '../../lib/http.ts';
import { now } from '../../lib/ids.ts';

export type GroceryListInfo = { entity_id: string; name: string; count: number };
export type GroceryListSetting = { entity_id: string; name: string; shown: boolean; is_main: boolean; count: number };

function envList(): string {
  const named = process.env.BURROW_ANYLIST_TODO?.trim();
  return named && /^todo\.[a-z0-9_]+$/.test(named) ? named : '';
}

/** The main list: the one marked in /admin, else the settings file's BURROW_ANYLIST_TODO, else the one list. */
export function mainList(db: DB): string {
  const marked = db.query<{ entity_id: string }, []>('SELECT entity_id FROM grocery_lists WHERE is_main = 1 LIMIT 1').get();
  return marked?.entity_id ?? envList();
}

const count = (db: DB, list: string) =>
  db.query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM grocery_items WHERE state = 'active' AND list = ?").get(list)!.n;

/** Every list Home Assistant has told us of, for /admin. */
export function listSettings(db: DB): GroceryListSetting[] {
  const main = mainList(db);
  return db.query<{ entity_id: string; name: string; shown: number }, []>('SELECT entity_id, name, shown FROM grocery_lists ORDER BY sort, name').all()
    .map((row) => ({ entity_id: row.entity_id, name: row.name, shown: !!row.shown, is_main: row.entity_id === main, count: count(db, row.entity_id) }));
}

/** The lists the wall and the phone show, main first. With none known yet, the main list alone. */
export function shownLists(db: DB): GroceryListInfo[] {
  const main = mainList(db);
  const rows = db.query<{ entity_id: string; name: string }, []>('SELECT entity_id, name FROM grocery_lists WHERE shown = 1 OR is_main = 1 ORDER BY sort, name').all();
  const lists = rows.length ? rows : [{ entity_id: main, name: main ? main.slice(5).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : 'Groceries' }];
  return [...lists].sort((a, b) => Number(b.entity_id === main) - Number(a.entity_id === main))
    .map((row) => ({ entity_id: row.entity_id, name: row.name, count: count(db, row.entity_id) }));
}

/** The list a request means: one that is shown, else the main list. */
export function pickList(db: DB, requested: unknown): string {
  if (typeof requested === 'string' && shownLists(db).some((l) => l.entity_id === requested)) return requested;
  return mainList(db);
}

/** The lists kept in step with AnyList: every shown one, and the main list. */
export function syncedLists(db: DB): string[] {
  return [...new Set(shownLists(db).map((l) => l.entity_id))].filter(Boolean);
}

/**
 * What Home Assistant says the lists are. A new list starts shown; the first time, the settings file's list (or the
 * first found) is the main one. A list that has gone from AnyList is forgotten, unless it still has items here.
 */
export function rememberLists(db: DB, found: readonly { entity_id: string; name: string }[]): void {
  if (!found.length) return;
  const at = now();
  db.transaction(() => {
    for (const [i, list] of found.entries()) {
      db.query(`INSERT INTO grocery_lists (entity_id, name, shown, is_main, sort, seen_at) VALUES (?, ?, 1, 0, ?, ?)
        ON CONFLICT(entity_id) DO UPDATE SET name = excluded.name, seen_at = excluded.seen_at`).run(list.entity_id, list.name, i, at);
    }
    const ids = new Set(found.map((l) => l.entity_id));
    for (const gone of db.query<{ entity_id: string }, []>('SELECT entity_id FROM grocery_lists').all()) {
      if (!ids.has(gone.entity_id) && count(db, gone.entity_id) === 0) db.query('DELETE FROM grocery_lists WHERE entity_id = ?').run(gone.entity_id);
    }
    if (!db.query('SELECT 1 FROM grocery_lists WHERE is_main = 1').get()) {
      const env = envList();
      const main = ids.has(env) ? env : found[0]!.entity_id;
      db.query('UPDATE grocery_lists SET is_main = 1 WHERE entity_id = ?').run(main);
    }
    // items from before lists (and anything the wall added with no list) belong to the main list
    db.query("UPDATE grocery_items SET list = ? WHERE list = ''").run(mainList(db));
  }).immediate();
}

/** /admin: show or hide a list, or make it the main one (the main list is always shown). */
export function changeList(db: DB, entityId: string, change: { shown?: unknown; main?: unknown }): GroceryListSetting[] {
  const row = db.query('SELECT 1 FROM grocery_lists WHERE entity_id = ?').get(entityId);
  if (!row) throw notFound('No such list.');
  db.transaction(() => {
    if (change.main === true) {
      db.query('UPDATE grocery_lists SET is_main = 0').run();
      db.query('UPDATE grocery_lists SET is_main = 1, shown = 1 WHERE entity_id = ?').run(entityId);
    }
    if (typeof change.shown === 'boolean') {
      if (!change.shown && mainList(db) === entityId) throw badRequest('The main list is always shown. Make another list the main one first.');
      db.query('UPDATE grocery_lists SET shown = ? WHERE entity_id = ?').run(change.shown ? 1 : 0, entityId);
    }
  }).immediate();
  return listSettings(db);
}
