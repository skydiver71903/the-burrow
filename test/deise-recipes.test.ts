/**
 * THE DÉISE: the family recipe book (server/modules/recipes) and its cooking timers
 * (client/src/wall/views/kitchen/timers.ts).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { peopleInDb } from '../server/lib/restore.ts';
import { recipes, BOOK_FILE } from '../server/modules/recipes/index.ts';
import { draftFrom } from '../server/modules/recipes/read.ts';
import { seedUsers } from '../server/seed.ts';
import { durationWords, stepSeconds } from '../client/src/wall/views/kitchen/timers.ts';
import { ingredientLine } from '../client/src/screens/Recipes.tsx';

type App = ReturnType<typeof createApp>;
let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'deise-recipes-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('recipes')}.sqlite`));
  seedUsers(app.db);
  return app;
}

function firstUser(app: App): string {
  return app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role IN ('admin','member') ORDER BY sort LIMIT 1").get()!.id;
}

function sessionFor(app: App, user: string): string {
  const raw = `${rid('sid')}${crypto.randomUUID().replaceAll('-', '')}`;
  const at = new Date();
  app.db.query('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(raw), user, at.toISOString(), new Date(at.getTime() + 60_000).toISOString(), 'recipes-test');
  return `${COOKIE}=${raw}`;
}

function call(app: App, path: string, init: { method?: string; body?: unknown; cookie?: string; ip?: string } = {}) {
  const headers: Record<string, string> = { host: 'burrow.local' };
  if (init.cookie) { headers.cookie = init.cookie; headers.origin = 'http://burrow.local'; }
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  return app.fetch(new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }), init.ip ?? '127.0.0.1');
}

const SODA = {
  title: 'Irish Brown Soda Bread', source: "Nana's card", kinds: ['baking'], time_note: '1 hr', serves: '1 loaf',
  ingredients: [{ qty: '4 cups', item: 'wholemeal flour' }, { qty: '2 cups', item: 'buttermilk' }],
  steps: ['Heat the oven to 425°F.', 'Cut a deep cross in the top, then bake for 45 minutes.'],
  notes: 'The cross lets the fairies out.', photo: null,
};

describe('the recipe book', () => {
  test('a signed-in person adds, reads, changes and removes a recipe; every write is audited', async () => {
    const app = freshApp();
    const cookie = sessionFor(app, firstUser(app));
    const added = await (await call(app, '/api/m/recipes/recipe', { method: 'POST', body: SODA, cookie })).json() as { id: string; title: string; kinds: string[] };
    expect(added.title).toBe(SODA.title);
    expect(added.kinds).toEqual(['baking']);
    const book = await (await call(app, '/api/m/recipes/book', { cookie })).json() as { recipes: { id: string; steps: number }[] };
    expect(book.recipes.map((r) => r.id)).toEqual([added.id]);
    expect(book.recipes[0]!.steps).toBe(2);
    const changed = await (await call(app, `/api/m/recipes/recipe/${added.id}`, { method: 'PUT', body: { ...SODA, serves: '2 loaves' }, cookie })).json() as { serves: string };
    expect(changed.serves).toBe('2 loaves');
    expect((await call(app, `/api/m/recipes/recipe/${added.id}`, { method: 'DELETE', cookie })).status).toBe(200);
    expect((await call(app, `/api/m/recipes/recipe/${added.id}`, { cookie })).status).toBe(404);
    const actions = app.db.query<{ action: string }, []>("SELECT action FROM audit_log WHERE action LIKE 'recipes.%' ORDER BY id").all().map((r) => r.action);
    expect(actions).toEqual(['recipes.add', 'recipes.change', 'recipes.remove']);
    app.db.close();
  });

  test('a recipe with no name, an unknown kind or a picture the house does not hold is refused', async () => {
    const app = freshApp();
    const cookie = sessionFor(app, firstUser(app));
    for (const bad of [{ ...SODA, title: '  ' }, { ...SODA, kinds: ['soup'] }, { ...SODA, photo: 'a'.repeat(64) }]) {
      expect((await call(app, '/api/m/recipes/recipe', { method: 'POST', body: bad, cookie })).status).toBe(400);
    }
    expect((await call(app, '/api/m/recipes/book')).status).toBe(401);
    app.db.close();
  });

  test('the wall reads the book login-free, and its writes answer only from the kitchen network', async () => {
    const before = process.env.BURROW_WALL_NETS;
    process.env.BURROW_WALL_NETS = '127.0.0.1';
    const app = freshApp();
    const cookie = sessionFor(app, firstUser(app));
    const { id } = await (await call(app, '/api/m/recipes/recipe', { method: 'POST', body: SODA, cookie })).json() as { id: string };
    expect((await call(app, '/api/panel/m/recipes/book')).status).toBe(200);
    expect((await call(app, `/api/panel/m/recipes/recipe/${id}/groceries`, { method: 'POST', body: {}, ip: '192.0.2.42' })).status).toBe(403);
    const added = await (await call(app, `/api/panel/m/recipes/recipe/${id}/groceries`, { method: 'POST', body: {} })).json() as { added: number };
    expect(added.added).toBe(2);
    const again = await (await call(app, `/api/panel/m/recipes/recipe/${id}/groceries`, { method: 'POST', body: {} })).json() as { added: number };
    expect(again.added).toBe(0);
    const dinner = await (await call(app, `/api/panel/m/recipes/recipe/${id}/dinner`, { method: 'POST', body: {} })).json() as { dish: string };
    expect(dinner.dish).toBe(SODA.title);
    const row = app.db.query<{ via: string; set_by: string | null }, []>('SELECT via, set_by FROM grocery_dinners').get()!;
    expect(row).toEqual({ via: 'wall', set_by: null });
    app.db.close();
    if (before === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = before;
  });

  test('the book exports to recipes/book.md and comes back the same through restore', async () => {
    const app = freshApp();
    const cookie = sessionFor(app, firstUser(app));
    await call(app, '/api/m/recipes/recipe', { method: 'POST', body: SODA, cookie });
    const files = recipes.exportContent(app.db);
    expect(files.map((f) => f.path)).toEqual([BOOK_FILE]);
    expect(files[0]!.content).toContain('## Irish Brown Soda Bread');
    const other = freshApp();
    recipes.restore!(other.db, files, peopleInDb(other.db), {} as never);
    const back = recipes.exportContent(other.db);
    expect(back[0]!.content).toBe(files[0]!.content);
    app.db.close();
    other.db.close();
  });
});

describe('reading a card and timing a step', () => {
  test('a reader answer becomes a draft; junk around the JSON is ignored', () => {
    const draft = draftFrom('Here it is:\n{"title":"Colcannon","time_note":"40 min","serves":"4","ingredients":[{"qty":"2 lb","item":"potatoes"},"salt"],"steps":["Boil.","Mash."],"notes":null,"unsure":"the third line"}');
    expect(draft.title).toBe('Colcannon');
    expect(draft.ingredients).toEqual([{ qty: '2 lb', item: 'potatoes' }, { qty: '', item: 'salt' }]);
    expect(draft.unsure).toBe('the third line');
  });

  test('a step names its time in words the wall can time', () => {
    expect(stepSeconds('bake for 45 minutes, until hollow')).toBe(2700);
    expect(stepSeconds('Simmer 1 1/2 hours')).toBe(5400);
    expect(stepSeconds('Boil for 2½ hours')).toBe(9000);
    expect(stepSeconds('Stir well')).toBeNull();
    expect(durationWords(5400)).toBe('1 hr 30 min');
  });

  test('an ingredient line splits into its amount and its item', () => {
    expect(ingredientLine('2 cups flour')).toEqual({ qty: '2 cups', item: 'flour' });
    expect(ingredientLine('1/2 tsp salt')).toEqual({ qty: '1/2 tsp', item: 'salt' });
    expect(ingredientLine('- buttermilk')).toEqual({ qty: '', item: 'buttermilk' });
    expect(ingredientLine('   ')).toBeNull();
  });
});

describe('the batch import (tools/import-recipes.ts)', () => {
  test('a batch is checked whole, skips a title already in the book, and writes over it with --replace', async () => {
    const { writeFileSync } = await import('node:fs');
    const { importRecipes } = await import('../tools/import-recipes.ts');
    const dbPath = join(tmp, `${rid('import')}.sqlite`);
    createApp(dbPath).db.close();
    const file = join(tmp, `${rid('batch')}.json`);
    writeFileSync(file, JSON.stringify([{ ...SODA, photo: undefined }, { title: 'Colcannon', kinds: ['sides'], ingredients: [], steps: ['Mash.'] }]));
    expect(await importRecipes(file, { dbPath })).toEqual({ added: [SODA.title, 'Colcannon'], replaced: [], skipped: [] });
    expect(await importRecipes(file, { dbPath })).toEqual({ added: [], replaced: [], skipped: [SODA.title, 'Colcannon'] });
    expect((await importRecipes(file, { dbPath, replace: true })).replaced).toEqual([SODA.title, 'Colcannon']);
    writeFileSync(file, JSON.stringify([{ title: 'Fine' }, { title: 'Bad', kinds: ['soup'] }]));
    await expect(importRecipes(file, { dbPath })).rejects.toThrow(/recipe 2 \(Bad\)/);
  });
});
