/**
 * THE DÉISE (2026-12-28): the freezer (server/modules/freezer), its wall paging and search, and the import tool.
 * The things in it are made up here.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import type { RestorePeople } from '../server/module.ts';
import { freezer, type FreezerItem, type FreezerState } from '../server/modules/freezer/index.ts';
import { seedUsers } from '../server/seed.ts';
import { freezerPages, FREEZER_COLUMN_ROWS } from '../client/src/wall/views/kitchen/WallFreezer.tsx';
import { guessShelf, matches, ranOut, shelves, suggest } from '../client/src/freezer/shared.ts';
import { importFreezer } from '../tools/import-freezer.ts';

type App = ReturnType<typeof createApp>;
let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'deise-freezer-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

function freshApp(path = join(tmp, `${rid('frz')}.sqlite`)): App {
  const app = createApp(path);
  seedUsers(app.db);
  return app;
}

function someone(app: App): string {
  return app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role != 'guest' AND disabled_at IS NULL ORDER BY sort LIMIT 1").get()!.id;
}

function sessionFor(app: App, user: string): string {
  const raw = `${rid('sid')}${crypto.randomUUID().replaceAll('-', '')}`;
  const at = new Date();
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), user, at.toISOString(), new Date(at.getTime() + 60_000).toISOString(), 'freezer-test');
  return `${COOKIE}=${raw}`;
}

function call(app: App, path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = { host: 'burrow.local' };
  if (init.cookie) { headers.cookie = init.cookie; headers.origin = 'http://burrow.local'; }
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  return app.fetch(new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }));
}

describe('THE DÉISE freezer', () => {
  test('the fridge and the pantry: the same thing in two places stays two rows, and a type shows both with where they are', async () => {
    const app = freshApp();
    const cookie = sessionFor(app, someone(app));
    const frozen = await (await call(app, '/api/m/freezer/items', { method: 'POST', cookie, body: { name: 'Chicken breasts', category: 'chicken', qty: 2 } })).json() as FreezerItem;
    const fresh = await (await call(app, '/api/m/freezer/items', { method: 'POST', cookie, body: { name: 'Chicken breasts', place: 'fridge', category: 'chicken', qty: 1 } })).json() as FreezerItem;
    expect(frozen.place).toBe('freezer');
    expect(fresh.place).toBe('fridge');
    expect(fresh.id).not.toBe(frozen.id);
    expect((await call(app, '/api/m/freezer/items', { method: 'POST', cookie, body: { name: 'Peas', place: 'attic', category: 'veg' } })).status).toBe(400);
    const read = await (await call(app, '/api/m/freezer/', { cookie })).json() as FreezerState;
    expect(read.places.map((p) => p.id)).toEqual(['freezer', 'fridge', 'pantry']);
    expect(shelves(read, 'chicken', '').flatMap((sh) => sh.items.map((i) => i.place))).toEqual(['freezer', 'fridge']);
    expect(shelves(read, null, '', 'fridge').flatMap((sh) => sh.items.map((i) => i.id))).toEqual([fresh.id]);
    // Moving a thing to the pantry is a change of place.
    const moved = await (await call(app, `/api/m/freezer/items/${fresh.id}`, { method: 'PATCH', cookie, body: { place: 'pantry' } })).json() as FreezerItem;
    expect(moved.place).toBe('pantry');
    app.db.close();
  });

  test('suggestions while typing come only from what is in the house: the shared word first, then the names', () => {
    const item = (id: string, name: string, qty: number | null = 1): FreezerItem =>
      ({ id, name, place: 'freezer', category: 'chicken', qty, unit: '', note: '', updated_at: '2026-12-28T00:00:00Z' });
    const state = { items: [item('a', 'Chicken breasts'), item('b', 'Fajita chicken'), item('c', 'Chicken cubes'), item('d', 'Chips', 0)], categories: [] as never, places: [] as never } as FreezerState;
    expect(suggest(state, 'chi')).toEqual(['chicken', 'Chicken breasts', 'Chicken cubes', 'Fajita chicken']);
    expect(suggest(state, 'fajita ch')).toEqual(['Fajita chicken']);
    expect(suggest(state, '')).toEqual([]);
    expect(suggest(state, 'zzz')).toEqual([]);
  });

  test('a first guess at the kind of food from the name', () => {
    expect(guessShelf('Chicken breasts')).toBe('chicken');
    expect(guessShelf('Cheddar cheese')).toBe('dairy');
    expect(guessShelf('Hot dogs')).toBe('pork');
    expect(guessShelf('Waffles (Eggo-style)')).toBe('breakfast');
    expect(guessShelf('Spaghetti')).toBe('pasta');
    expect(guessShelf('Thingamajig')).toBeNull();
  });

  test('put in, more of the same, − to zero (ran out), + back, change, and every write audited', async () => {
    const app = freshApp();
    const cookie = sessionFor(app, someone(app));
    const add = await call(app, '/api/m/freezer/items', { method: 'POST', cookie, body: { name: '  Pork   chops ', category: 'pork', qty: 2 } });
    expect(add.status).toBe(200);
    const chops = await add.json() as FreezerItem;
    expect(chops).toMatchObject({ name: 'Pork chops', category: 'pork', qty: 2, unit: '' });

    const more = await (await call(app, '/api/m/freezer/items', { method: 'POST', cookie, body: { name: 'pork chops', category: 'pork', qty: 3 } })).json() as FreezerItem;
    expect(more.id).toBe(chops.id);
    expect(more.qty).toBe(5);

    let item = chops;
    for (let i = 0; i < 6; i++) item = await (await call(app, `/api/m/freezer/items/${chops.id}/use`, { method: 'POST', cookie, body: {} })).json() as FreezerItem;
    expect(item.qty).toBe(0);
    item = await (await call(app, `/api/m/freezer/items/${chops.id}/more`, { method: 'POST', cookie, body: {} })).json() as FreezerItem;
    expect(item.qty).toBe(1);

    const changed = await (await call(app, `/api/m/freezer/items/${chops.id}`, { method: 'PATCH', cookie, body: { qty: null, unit: 'pack', note: 'bone-in' } })).json() as FreezerItem;
    expect(changed).toMatchObject({ qty: null, unit: 'pack', note: 'bone-in' });
    // Not counted: − makes it ran out.
    expect((await (await call(app, `/api/m/freezer/items/${chops.id}/use`, { method: 'POST', cookie, body: {} })).json() as FreezerItem).qty).toBe(0);

    expect((await call(app, '/api/m/freezer/items', { method: 'POST', cookie, body: { name: 'Peas', category: 'nope' } })).status).toBe(400);
    expect((await call(app, '/api/m/freezer/items', { method: 'POST', cookie, body: { name: '', category: 'veg' } })).status).toBe(400);
    expect((await call(app, '/api/m/freezer/items', { method: 'POST', body: { name: 'Peas', category: 'veg' } })).status).toBe(401);

    const actions = app.db.query<{ action: string }, []>("SELECT action FROM audit_log WHERE action LIKE 'freezer.%' ORDER BY rowid").all().map((r) => r.action);
    expect(actions[0]).toBe('freezer.add');
    expect(actions).toContain('freezer.more');
    expect(actions).toContain('freezer.use');
    expect(actions).toContain('freezer.change');
    app.db.close();
  });

  test('a thing that ran out goes onto Groceries and off the freezer; the wall is fenced to its network', async () => {
    const app = freshApp();
    const cookie = sessionFor(app, someone(app));
    const peas = await (await call(app, '/api/m/freezer/items', { method: 'POST', cookie, body: { name: 'Sweet peas', category: 'veg', qty: 1 } })).json() as FreezerItem;
    const sent = await call(app, `/api/m/freezer/items/${peas.id}/groceries`, { method: 'POST', cookie, body: {} });
    expect(sent.status).toBe(200);
    expect(app.db.query("SELECT name FROM grocery_items WHERE state = 'active' AND norm_name = 'sweet peas'").get()).toEqual({ name: 'Sweet peas' });
    expect(app.db.query('SELECT count(*) AS n FROM freezer_items').get()).toEqual({ n: 0 });

    // The wall (127.0.0.1 is the wall's network by default) reads and writes; its state lists the shelves.
    const wall = await (await call(app, '/api/panel/m/freezer/state')).json() as FreezerState;
    expect(wall.items).toEqual([]);
    expect(wall.categories.map((c) => c.id)).toContain('beef');
    app.db.close();
  });

  test('export and restore carry every thing, by name, and the list reads by shelf', async () => {
    const app = freshApp();
    const cookie = sessionFor(app, someone(app));
    for (const body of [
      { name: 'Ground beef', category: 'beef', qty: 5, unit: 'lbs' },
      { name: 'Ham steaks', category: 'pork', qty: null },
      { name: 'Waffles', category: 'breakfast', qty: 8 },
    ]) await call(app, '/api/m/freezer/items', { method: 'POST', cookie, body });
    const files = freezer.exportContent!(app.db);
    const list = files.find((f) => f.path === 'freezer/list.md')!.content;
    expect(list).toContain('## Freezer');
    expect(list).toContain('### Beef');
    expect(list).toContain('- Ground beef: 5 lbs');
    expect(list).toContain('- Ham steaks: not counted');

    const other = freshApp();
    const byName = new Map(other.db.query<{ id: string; name: string }, []>('SELECT id, name FROM users').all().map((u) => [u.name, u.id]));
    const people = { byName: (name: unknown) => (name === null ? null : typeof name === 'string' ? byName.get(name) : undefined) } as unknown as RestorePeople;
    freezer.restore!(other.db, files, people, undefined as never);
    const names = other.db.query<{ name: string; qty: number | null }, []>('SELECT name, qty FROM freezer_items ORDER BY name').all();
    expect(names).toEqual([{ name: 'Ground beef', qty: 5 }, { name: 'Ham steaks', qty: null }, { name: 'Waffles', qty: 8 }]);
    app.db.close();
    other.db.close();
  });

  test('the import tool loads a list once; a second run changes nothing; bag and box of one thing stay apart', () => {
    const path = join(tmp, `${rid('frz')}.sqlite`);
    freshApp(path).db.close();
    const file = join(tmp, 'list.json');
    writeFileSync(file, JSON.stringify([
      { name: 'Potstickers', category: 'snacks', qty: 1, unit: 'bag' },
      { name: 'Potstickers', category: 'snacks', qty: 1, unit: 'box' },
      { name: 'Ham steaks', category: 'pork', qty: null },
    ]));
    expect(importFreezer(file, { dbPath: path }).added).toHaveLength(3);
    const again = importFreezer(file, { dbPath: path });
    expect(again.added).toHaveLength(0);
    expect(again.skipped).toHaveLength(3);
    writeFileSync(file, JSON.stringify([{ name: 'Mystery', category: 'attic', qty: 1 }]));
    expect(() => importFreezer(file, { dbPath: path })).toThrow('no known shelf');
  });

  test('search matches the start of words in names; shelves group; ran out stands apart; wall pages never end a column on a heading', () => {
    const item = (id: string, name: string, category: FreezerItem['category'], qty: number | null): FreezerItem =>
      ({ id, name, place: 'freezer', category, qty, unit: '', note: '', updated_at: '2026-12-28T00:00:00Z' });
    const items = [
      item('a', 'Cajun-style chicken sausage', 'chicken', 1),
      item('b', 'Chicken breasts', 'chicken', 2),
      item('c', 'Andouille sausage', 'pork', 1),
      item('d', 'Sirloin broil', 'beef', 0),
    ];
    const full: FreezerState = { items, places: [] as never, categories: [{ id: 'beef', label: 'Beef' }, { id: 'pork', label: 'Pork & Sausage' }, { id: 'chicken', label: 'Chicken' }] as never };
    expect(matches(items[0]!, 'chick sau')).toBe(true);
    expect(matches(items[1]!, 'sausage')).toBe(false);
    expect(matches(items[2]!, 'icken')).toBe(false);
    expect(shelves(full, null, 'sausage').map((s) => [s.id, s.items.map((i) => i.id)])).toEqual([['pork', ['c']], ['chicken', ['a']]]);
    expect(shelves(full, null, '').flatMap((s) => s.items).some((i) => i.id === 'd')).toBe(false);
    expect(ranOut(full).map((i) => i.id)).toEqual(['d']);

    type Entry = Parameters<typeof freezerPages>[0][number];
    const entries: Entry[] = [];
    for (let s = 0; s < 6; s++) {
      entries.push({ kind: 'shelf', id: `s${s}`, label: `Shelf ${s}` });
      for (let i = 0; i < 9; i++) entries.push({ kind: 'item', item: item(`${s}-${i}`, `Thing ${s}-${i}`, 'other', 1) });
    }
    const pages = freezerPages(entries);
    for (const page of pages) for (const column of page) {
      expect(column.length).toBeLessThanOrEqual(FREEZER_COLUMN_ROWS);
      expect(column.at(-1)?.kind).toBe('item');
    }
    expect(pages.flat(2)).toHaveLength(entries.length);
  });
});
