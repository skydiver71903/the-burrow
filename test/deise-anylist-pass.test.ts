/** THE DÉISE (2026-12-31): one AnyList list that fails must not stop the others. A pretend Home Assistant. */
import { expect, mock, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const real = await import('../server/demo/index.ts');
let lists: { entity_id: string; name: string }[] = [];
const ha = {
  deiseAnyLists: async () => lists,
  deiseTodoItems: async (id: string) => {
    if (id === 'todo.store') throw new Error('The list answered with no items');
    return [{ uid: 'u1', summary: 'Tape', status: 'needs_action', description: null }];
  },
  deiseTodo: async () => {},
};
mock.module('../server/demo/index.ts', () => ({ ...real, sharedMapHomeAssistant: async () => ha }));

test('Store failing leaves Grab This in step, and finding no lists is asked again next time', async () => {
  process.env.BURROW_ANYLIST_TODO = 'todo.store';
  const { createApp } = await import('../server/app.ts');
  const { pass } = await import('../server/modules/grocery/anylist.ts');
  const db = createApp(join(mkdtempSync(join(tmpdir(), 'deise-pass-')), 'a.sqlite')).db;
  await pass(db);
  expect(db.query('SELECT * FROM grocery_lists').all().length).toBe(0);
  lists = [{ entity_id: 'todo.store', name: 'Store' }, { entity_id: 'todo.grab_this', name: 'Grab This' }];
  await pass(db);
  expect(db.query<{ name: string; list: string }, []>('SELECT name, list FROM grocery_items').all()).toEqual([{ name: 'Tape', list: 'todo.grab_this' }]);
  delete process.env.BURROW_ANYLIST_TODO;
});

test("the lists are found under Home Assistant's own name for the integration, any_list", async () => {
  const { HomeAssistantClient } = await import('../server/ha.ts');
  const client = Object.create(HomeAssistantClient.prototype);
  client.registryRequest = async () => ({ entities: [
    { ei: 'todo.store', pl: 'any_list' }, { ei: 'todo.wish', pl: 'anylist' }, { ei: 'todo.shopping_list', pl: 'shopping_list' }, { ei: 'sensor.x', pl: 'any_list' },
  ] });
  client.getState = (id: string) => (id === 'todo.store' ? { attributes: { friendly_name: 'Store' } } : undefined);
  expect(await client.deiseAnyLists()).toEqual([{ entity_id: 'todo.store', name: 'Store' }, { entity_id: 'todo.wish', name: 'wish' }]);
});
