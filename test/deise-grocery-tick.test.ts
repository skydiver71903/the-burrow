import { describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { seedUsers } from '../server/seed.ts';
import { withTicked } from '../client/src/wall/views/WallKitchen.tsx';

const PANEL = '/api/panel/m/grocery';
const app = () => { const a = createApp(join(mkdtempSync(join(tmpdir(), 'tick-')), 'b.sqlite')); seedUsers(a.db); return a; };
const post = (a: ReturnType<typeof app>, path: string, body: unknown = {}) =>
  a.fetch(new Request(`http://burrow.local${PANEL}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', host: 'burrow.local' }, body: JSON.stringify(body) }));

describe('ticking off groceries on the wall', () => {
  test('a tap takes it off the list, a second puts it back, and every write is audited', async () => {
    const a = app();
    const milk = await (await post(a, '/items', { name: 'Milk' })).json() as { id: string };
    const off = await post(a, `/items/${milk.id}/done`);
    expect(off.status).toBe(200);
    expect((await off.json() as { needs: number }).needs).toBe(0);
    expect((await post(a, `/items/${milk.id}/done`)).status).toBe(200);
    expect((await (await post(a, `/items/${milk.id}/back`)).json() as { needs: number }).needs).toBe(1);
    await post(a, `/items/${milk.id}/done`);
    await post(a, '/items', { name: 'milk' });
    // Someone added it again meanwhile: putting the old one back never doubles it.
    expect((await (await post(a, `/items/${milk.id}/back`)).json() as { needs: number }).needs).toBe(1);
    expect((await post(a, '/items/nope/done')).status).toBe(404);
    const actions = a.db.query<{ action: string }, []>("SELECT action FROM audit_log WHERE action LIKE 'grocery.panel.item.%' ORDER BY id").all().map((r) => r.action.split('.').pop());
    expect(actions).toEqual(['add', 'done', 'back', 'done', 'add']);
    a.db.close();
  });

  test('a ticked item keeps its place until it settles', () => {
    const it = (id: string) => ({ id, name: id, qty_note: null }) as never;
    const show = (items: string[], ticked: [string, number][]) => withTicked(items.map(it), ticked.map(([id, at]) => ({ item: it(id), at }))).map((r) => `${r.item.id}${r.done ? '*' : ''}`);
    expect(show(['a', 'b', 'c'], [['b', 1]])).toEqual(['a', 'b*', 'c']);
    expect(show(['a', 'c'], [['b', 1]])).toEqual(['a', 'b*', 'c']);
    expect(show([], [['a', 0], ['b', 1]])).toEqual(['a*', 'b*']);
  });
});
