/**
 * THE DÉISE (2026-12-31): the family's AnyList lists (server/modules/grocery/lists.ts): which show, the main one,
 * items kept per list, and the list riding through export and restore. The lists here are made up.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { rid } from '../server/lib/ids.ts';
import { changeList, listSettings, mainList, pickList, rememberLists, shownLists } from '../server/modules/grocery/lists.ts';
import { putOnGroceries } from '../server/modules/grocery/index.ts';
import { MODULES } from '../server/modules/index.ts';

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'deise-lists-')); process.env.BURROW_ANYLIST_TODO = 'todo.store'; });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); delete process.env.BURROW_ANYLIST_TODO; });
const fresh = () => createApp(join(tmp, `${rid('gl')}.sqlite`)).db;
const LISTS = [{ entity_id: 'todo.party', name: 'Party' }, { entity_id: 'todo.store', name: 'Store' }, { entity_id: 'todo.hardware', name: 'Hardware' }];

test('lists found in Home Assistant: all shown, the settings file\'s list main and first, old items moved onto it', () => {
  const db = fresh();
  db.query("INSERT INTO grocery_items (id, name, norm_name, qty_note, state, added_by, created_at, resolved_at) VALUES ('gri_old', 'Milk', 'milk', NULL, 'active', NULL, '2026-12-30T00:00:00Z', NULL)").run();
  rememberLists(db, LISTS);
  expect(mainList(db)).toBe('todo.store');
  expect(shownLists(db).map((l) => l.name)).toEqual(['Store', 'Party', 'Hardware']);
  expect(db.query<{ list: string }, []>("SELECT list FROM grocery_items WHERE id = 'gri_old'").get()!.list).toBe('todo.store');
  expect(pickList(db, 'todo.party')).toBe('todo.party');
  expect(pickList(db, 'todo.nope')).toBe('todo.store');
});

test('hide a list, make another the main one; the main list can\'t be hidden', () => {
  const db = fresh();
  rememberLists(db, LISTS);
  changeList(db, 'todo.hardware', { shown: false });
  expect(shownLists(db).map((l) => l.entity_id)).toEqual(['todo.store', 'todo.party']);
  expect(pickList(db, 'todo.hardware')).toBe('todo.store');
  expect(() => changeList(db, 'todo.store', { shown: false })).toThrow();
  changeList(db, 'todo.party', { main: true });
  expect(mainList(db)).toBe('todo.party');
  expect(listSettings(db).find((l) => l.entity_id === 'todo.store')!.is_main).toBe(false);
  // Ingredients' "add to Groceries" goes to the main list
  const put = putOnGroceries(db, 'Crisps', null, () => {});
  expect(db.query<{ list: string }, [string]>('SELECT list FROM grocery_items WHERE id = ?').get(put.id)!.list).toBe('todo.party');
});

test('the same thing can be on two lists, and an export brings each back onto its own list', async () => {
  const db = fresh();
  rememberLists(db, LISTS);
  const a = putOnGroceries(db, 'Ice', null, () => {});
  db.query("INSERT INTO grocery_items (id, name, norm_name, qty_note, state, added_by, created_at, resolved_at, list) VALUES ('gri_party', 'Ice', 'ice', '2 bags', 'active', NULL, '2026-12-31T00:00:00Z', NULL, 'todo.party')").run();
  expect(putOnGroceries(db, 'Ice', null, () => {}).already).toBe(true);
  const grocery = MODULES.find((m) => m.id === 'grocery')!;
  const files = await grocery.exportContent!(db);
  const again = fresh();
  await grocery.restore!(again, files, { byName: () => null } as never);
  const rows = again.query<{ id: string; list: string }, []>('SELECT id, list FROM grocery_items ORDER BY id').all();
  expect(rows).toEqual([{ id: a.id, list: 'todo.store' }, { id: 'gri_party', list: 'todo.party' }].sort((x, y) => x.id.localeCompare(y.id)));
});
