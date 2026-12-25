/**
 * THE DÉISE (2026-12-25): the house's To Do list (server/modules/todo), the wall's To Do card and FAMILY's page.
 * The people are whoever seeds (the demo family, or a house's own family.local.json); the jobs are made up.
 */
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TodoCard, TodoWallPage } from '../client/src/wall/home/TodoCard.tsx';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import type { RestorePeople } from '../server/module.ts';
import { todo, type TodoItem, type TodoState } from '../server/modules/todo/index.ts';
import { seedUsers } from '../server/seed.ts';

type App = ReturnType<typeof createApp>;
let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'deise-todo-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); setSystemTime(); });

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('todo')}.sqlite`));
  seedUsers(app.db);
  return app;
}

function sessionFor(app: App, user: string): string {
  const raw = `${rid('sid')}${crypto.randomUUID().replaceAll('-', '')}`;
  const at = new Date();
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), user, at.toISOString(), new Date(at.getTime() + 60_000).toISOString(), 'todo-test');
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

/** A parent and a child of the seeded family, whoever they are. */
function family(app: App) {
  const rows = app.db.query<{ id: string; name: string; role: string }, []>("SELECT id, name, role FROM users WHERE role != 'guest' AND disabled_at IS NULL ORDER BY sort, created_at").all();
  const parent = rows.find((row) => row.role === 'admin')!;
  const child = rows.find((row) => row.role !== 'admin') ?? rows.find((row) => row.id !== parent.id)!;
  return { parent, child };
}
let ALEX = '';
let MAYA = '';
let ALEX_NAME = '';
let MAYA_NAME = '';
function freshFamilyApp(): App {
  const app = freshApp();
  const { parent, child } = family(app);
  ALEX = parent.id; MAYA = child.id; ALEX_NAME = parent.name; MAYA_NAME = child.name;
  return app;
}

describe('the To Do list on the phone', () => {
  test('starts empty, takes a job for anyone and one for a person, and lists people\'s jobs first', async () => {
    const app = freshFamilyApp();
    const dad = sessionFor(app, ALEX);
    const empty = await (await call(app, '/api/m/todo/', { cookie: dad })).json() as TodoState;
    expect(empty.items).toEqual([]);
    expect(empty.people.map((person) => person.name)).toContain(MAYA_NAME);

    expect((await call(app, '/api/m/todo/items', { method: 'POST', cookie: dad, body: { text: '  Take the   bins out ', user_id: null } })).status).toBe(200);
    const forMaya = await (await call(app, '/api/m/todo/items', { method: 'POST', cookie: dad, body: { text: 'Feed the cats', user_id: MAYA } })).json() as TodoItem;
    expect(forMaya.user_id).toBe(MAYA);

    const list = await (await call(app, '/api/m/todo/', { cookie: dad })).json() as TodoState;
    expect(list.items.map((item) => item.text)).toEqual(['Feed the cats', 'Take the bins out']);
    expect(app.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'todo.add'").get()!.n).toBe(2);
    app.db.close();
  });

  test('a job needs words, at most 120 letters, and a person in the family', async () => {
    const app = freshFamilyApp();
    const dad = sessionFor(app, ALEX);
    for (const body of [{ text: '   ' }, { text: 'x'.repeat(121) }, { text: 'Ok', user_id: 'user_nobody' }, { text: 7 }]) {
      expect((await call(app, '/api/m/todo/items', { method: 'POST', cookie: dad, body })).status, JSON.stringify(body)).toBe(400);
    }
    app.db.close();
  });

  test('ticking keeps the job listed a few seconds for its undo, then it goes; undo brings it back', async () => {
    const app = freshFamilyApp();
    setSystemTime(new Date('2026-12-25T15:00:00Z'));
    const dad = sessionFor(app, ALEX);
    const job = await (await call(app, '/api/m/todo/items', { method: 'POST', cookie: dad, body: { text: 'Shovel the driveway' } })).json() as TodoItem;
    const ticked = await (await call(app, `/api/m/todo/items/${job.id}`, { method: 'PATCH', cookie: dad, body: { done: true } })).json() as TodoItem;
    expect(ticked.done_at).not.toBeNull();
    expect(((await (await call(app, '/api/m/todo/', { cookie: dad })).json()) as TodoState).items).toHaveLength(1);
    setSystemTime(new Date('2026-12-25T15:00:09Z'));
    expect(((await (await call(app, '/api/m/todo/', { cookie: dad })).json()) as TodoState).items).toHaveLength(0);
    await call(app, `/api/m/todo/items/${job.id}`, { method: 'PATCH', cookie: dad, body: { done: false } });
    expect(((await (await call(app, '/api/m/todo/', { cookie: dad })).json()) as TodoState).items.map((item) => item.done_at)).toEqual([null]);
    setSystemTime();
    app.db.close();
  });

  test('changing the words or the person, and deleting, are each audited', async () => {
    const app = freshFamilyApp();
    const maya = sessionFor(app, MAYA);
    const job = await (await call(app, '/api/m/todo/items', { method: 'POST', cookie: maya, body: { text: 'Return library books' } })).json() as TodoItem;
    const changed = await (await call(app, `/api/m/todo/items/${job.id}`, { method: 'PATCH', cookie: maya, body: { text: 'Return the library books', user_id: MAYA } })).json() as TodoItem;
    expect([changed.text, changed.user_id]).toEqual(['Return the library books', MAYA]);
    expect((await call(app, `/api/m/todo/items/${job.id}`, { method: 'DELETE', cookie: maya })).status).toBe(200);
    expect((await call(app, `/api/m/todo/items/${job.id}`, { method: 'DELETE', cookie: maya })).status).toBe(404);
    const actions = app.db.query<{ action: string }, []>("SELECT action FROM audit_log WHERE action LIKE 'todo.%' ORDER BY id").all().map((row) => row.action);
    expect(actions).toEqual(['todo.add', 'todo.change', 'todo.remove']);
    app.db.close();
  });
});

describe('the To Do list on the wall', () => {
  test('the wall reads the list, adds a job and ticks it off', async () => {
    const app = freshFamilyApp();
    const added = await (await call(app, '/api/panel/m/todo/items', { method: 'POST', body: { text: 'Pick up dog food', user_id: null } })).json() as TodoItem;
    expect(added.text).toBe('Pick up dog food');
    const done = await (await call(app, `/api/panel/m/todo/items/${added.id}/done`, { method: 'POST', body: { done: true } })).json() as TodoItem;
    expect(done.done_at).not.toBeNull();
    const state = await (await call(app, '/api/panel/m/todo/state')).json() as TodoState;
    expect(state.items.map((item) => item.id)).toEqual([added.id]);
    const panel = await (await call(app, '/api/panel')).json() as { blocks: { todo?: TodoState } };
    expect(panel.blocks.todo?.items.length).toBe(1);
    app.db.close();
  });

  test('the old chore, Koin and PIN tables are gone', () => {
    const app = freshFamilyApp();
    expect(app.db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'tasks_%'").all()).toEqual([]);
    app.db.close();
  });

  test('the card: empty says so; three rows fit; past that the last row opens the whole list', () => {
    const people = [{ id: 'u-maya', name: 'Maya', portrait: null }];
    const job = (n: number, user_id: string | null = null): TodoItem => ({ id: `t${n}`, text: `Job number ${n}`, user_id, done_at: null, created_at: '2026-12-25T15:00:00Z' });
    const empty = renderToStaticMarkup(createElement(TodoCard, { block: { items: [], people } }));
    expect(empty).toContain('Nothing to do');
    expect(empty).toContain('Add');
    const three = renderToStaticMarkup(createElement(TodoCard, { block: { items: [job(1, 'u-maya'), job(2), job(3)], people } }));
    expect(three.match(/data-wall-todo=/g)).toHaveLength(3);
    expect(three).toContain('Maya');
    const five = renderToStaticMarkup(createElement(TodoCard, { block: { items: [1, 2, 3, 4, 5].map((n) => job(n)), people } }));
    expect(five.match(/data-wall-todo=/g)).toHaveLength(2);
    expect(five).toContain('+ 3 more');
    const page = renderToStaticMarkup(createElement(TodoWallPage, { block: { items: [1, 2, 3, 4, 5].map((n) => job(n)), people } }));
    expect(page.match(/data-wall-todo=/g)).toHaveLength(5);
  });
});

describe('export and restore', () => {
  test('the list comes back, people by name', async () => {
    const app = freshFamilyApp();
    const dad = sessionFor(app, ALEX);
    await call(app, '/api/m/todo/items', { method: 'POST', cookie: dad, body: { text: 'Call the plumber', user_id: ALEX } });
    await call(app, '/api/m/todo/items', { method: 'POST', cookie: dad, body: { text: 'Return library books' } });
    const files = todo.exportContent(app.db);
    expect(files.map((file) => file.path)).toEqual(['todo/list.md', 'todo/items.json']);
    expect(files[0]!.content).toContain(`- [ ] Call the plumber (${ALEX_NAME})`);

    const other = freshFamilyApp();
    const byName = new Map(other.db.query<{ id: string; name: string }, []>('SELECT id, name FROM users').all().map((row) => [row.name, row.id]));
    const people = { byName: (name: unknown) => (name === null ? null : typeof name === 'string' ? byName.get(name) : undefined) } as unknown as RestorePeople;
    todo.restore!(other.db, files, people, undefined as never);
    const back = other.db.query<{ text: string; user_id: string | null; created_by: string | null }, []>('SELECT text, user_id, created_by FROM todo_items ORDER BY text').all();
    expect(back).toEqual([
      { text: 'Call the plumber', user_id: ALEX, created_by: ALEX },
      { text: 'Return library books', user_id: null, created_by: ALEX },
    ]);
    app.db.close();
    other.db.close();
  });
});
