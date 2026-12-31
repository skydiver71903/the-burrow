import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentPerson } from '../../actor.ts';
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { maskGuest, guestVisible } from '../../lib/guests.ts';
import { isDemoMode } from '../../demo/index.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { now, rid } from '../../lib/ids.ts';
import { encodeMarker } from '../../lib/marker.ts';
import { refusePatHouseToken } from '../../lib/pat.ts';
import { completeFolder, exactKeys, fileText, folderEntries, markerRowsByLine, nonBlank, nonBlankTextOrNull, nullable, remapUser, validIso } from '../../lib/restore.ts';
import type {
  BurrowModule,
  Ctx,
  ExportFile,
  PanelApiCtx,
  RestorePeople,
  ViewCtx,
} from '../../module.ts';
import { kickAnyList, startAnyList } from './anylist.ts';
import { changeList, listSettings, mainList, pickList, shownLists } from './lists.ts';
import { DINNER_FILE, dinnerRoutes, exportDinners, insertDinners, panelDinner, readDinners } from './dinner.ts';

const PANEL_ACTOR = {
  kind: 'agent',
  id: 'panel',
  name: 'Kitchen panel',
  scopes: [],
} as const satisfies Actor;

type GroceryPanelItem = {
  id: string;
  name: string;
  qty_note: string | null;
};

export function norm(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, ' ');
}

/** Shared parent/member intake. The caller's audit participates in the same transaction. */
export function addGroceryItem(db: DB, userId: string, input: { name: unknown; qty_note?: unknown; list?: unknown },
  recordAudit: (action: string, id: string, meta: { user: string }) => void) {
  const name = itemName(input.name), normName = norm(name), note = qtyNote(input.qty_note), createdAt = now();
  const list = pickList(db, input.list);
  return db.transaction(() => {
    const existing = db.query<{ id: string }, [string, string]>(
      `SELECT id FROM grocery_items WHERE state='active' AND list=? AND norm_name=? ORDER BY created_at,id LIMIT 1`,
    ).get(list, normName);
    if (existing) {
      db.query(`INSERT INTO grocery_item_requests(item_id,user_id,created_at) VALUES(?,?,?)
        ON CONFLICT(item_id,user_id) DO NOTHING`).run(existing.id, userId, createdAt);
      recordAudit('grocery.item.bump', existing.id, { user: userId });
      return intakeItem(db, existing.id, userId)!;
    }
    const id = rid('gri');
    db.query(`INSERT INTO grocery_items(id,name,norm_name,qty_note,state,added_by,created_at,resolved_at,list)
      VALUES(?,?,?,?,'active',?,?,NULL,?)`).run(id, name, normName, note, userId, createdAt, list);
    recordAudit('grocery.item.add', id, { user: userId });
    return intakeItem(db, id, userId)!;
  }).immediate();
}

/**
 * THE DÉISE (Dec 28): put a thing on the list from elsewhere in the house (the freezer's "+ Groceries"), by a
 * family member or the wall (addedBy null). An item already on the list is left as it is. AnyList hears at once.
 */
export function putOnGroceries(db: DB, rawName: string, addedBy: string | null,
  recordAudit: (action: string, id: string, meta: Record<string, unknown>) => void): { id: string; name: string; already: boolean } {
  const name = itemName(rawName), normName = norm(name), createdAt = now();
  const list = mainList(db);
  const result = db.transaction(() => {
    const existing = db.query<{ id: string }, [string, string]>(
      `SELECT id FROM grocery_items WHERE state='active' AND list=? AND norm_name=? ORDER BY created_at,id LIMIT 1`,
    ).get(list, normName);
    if (existing) return { id: existing.id, name, already: true };
    const id = rid('gri');
    db.query(`INSERT INTO grocery_items(id,name,norm_name,qty_note,state,added_by,created_at,resolved_at,list)
      VALUES(?,?,?,NULL,'active',?,?,NULL,?)`).run(id, name, normName, addedBy, createdAt, list);
    recordAudit('grocery.item.add', id, { from: 'freezer' });
    return { id, name, already: false };
  }).immediate();
  if (!result.already) kickAnyList(db);
  return result;
}

function personFor(ctx: Ctx): string {
  return ctx.actor.kind === 'user'
    ? ctx.actor.user.id
    : agentPerson(ctx.db, ctx.actor, null);
}

function objectValue(
  value: unknown,
  message = 'a grocery item is required',
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest(message);
  }
  return value as Record<string, unknown>;
}

/**
 * THE DÉISE (Erik, Dec 31: "can i edit things once they get added?"): change an item still on the list, its name,
 * its amount or both, from the phone or the wall. A new name the list already has elsewhere is refused, so the
 * list never holds the same thing twice. AnyList hears about it on the next pass (kickAnyList).
 */
export function editGroceryItem(db: DB, id: string, body: Record<string, unknown>,
  record: (action: string, id: string, meta: Record<string, unknown>) => void): GroceryPanelItem {
  if (Object.keys(body).some((key) => key !== 'name' && key !== 'qty_note')) throw badRequest('Only the name and the amount can be changed.');
  if (body.name === undefined && body.qty_note === undefined) throw badRequest('Nothing to change.');
  const edited = db.transaction(() => {
    const row = db.query<{ name: string; qty_note: string | null; list: string }, [string]>(
      "SELECT name, qty_note, list FROM grocery_items WHERE id = ? AND state = 'active'").get(id);
    if (!row) throw notFound('That item is not on the list any more.');
    const name = body.name === undefined ? row.name : itemName(body.name).slice(0, 120);
    const note = body.qty_note === undefined ? row.qty_note : qtyNote(body.qty_note)?.slice(0, 80) ?? null;
    const normName = norm(name);
    const twin = db.query<{ id: string }, [string, string, string]>(
      "SELECT id FROM grocery_items WHERE state = 'active' AND list = ? AND norm_name = ? AND id <> ? LIMIT 1").get(row.list, normName, id);
    if (twin) throw badRequest(`${name} is already on the list.`);
    db.query('UPDATE grocery_items SET name = ?, norm_name = ?, qty_note = ? WHERE id = ?').run(name, normName, note, id);
    record('grocery.item.edit', id, { renamed: name !== row.name, amount: note !== row.qty_note });
    return { id, name, qty_note: note };
  }).immediate();
  kickAnyList(db);
  return edited as GroceryPanelItem;
}

function itemName(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('name is required');
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) throw badRequest('name is required');
  return name;
}

function qtyNote(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw badRequest('qty_note must be text');
  return value.trim() || null;
}

type IntakeRow = {
  id: string;
  name: string;
  qty_note: string | null;
  added_by_name: string | null;
  added_by: string | null;
  created_at: string;
};

function withRequesters(db: DB, item: IntakeRow, viewerId: string) {
  const { added_by, ...shared } = item;
  return {
    ...shared,
    added_by_name: maskGuest(db, { id: added_by, name: item.added_by_name }, viewerId, 'the house').name ?? 'the house',
    requesters: db
      // guests: filtered by helper: guest identities are visible only to their own viewer
      .query<{ id: string; name: string }, [string]>(
        `SELECT u.id, u.name FROM grocery_item_requests r
          JOIN users u ON u.id = r.user_id
         WHERE r.item_id = ? ORDER BY u.sort, u.name`,
      )
      .all(item.id)
      .filter((person) => guestVisible(db, person.id, viewerId))
      .map((person) => maskGuest(db, person, viewerId).name),
  };
}

function intakeItem(db: DB, id: string, viewerId: string) {
  const item = db
    // guests: filtered by helper: guest identities are visible only to their own viewer
    .query<IntakeRow, [string]>(
      `SELECT i.id, i.name, i.qty_note, adder.name AS added_by_name, i.created_at, i.added_by
         FROM grocery_items i
         LEFT JOIN users adder ON adder.id = i.added_by
        WHERE i.id = ? AND i.state = 'active'`,
    )
    .get(id);
  return item ? withRequesters(db, item, viewerId) : null;
}

function intake(db: DB, viewerId: string, list: string) {
  return db
    // guests: filtered by helper: guest identities are visible only to their own viewer
    .query<IntakeRow, [string]>(
      `SELECT i.id, i.name, i.qty_note, adder.name AS added_by_name, i.created_at, i.added_by
         FROM grocery_items i
         LEFT JOIN users adder ON adder.id = i.added_by
        WHERE i.state = 'active' AND i.list = ?
        ORDER BY i.created_at, i.id`,
    )
    .all(list)
    .map((item) => withRequesters(db, item, viewerId));
}

function historyNames(db: DB): string[] {
  const rows = db
    .query<{ norm_name: string }, []>(
      `SELECT norm_name FROM grocery_items
        WHERE resolved_at IS NOT NULL
        ORDER BY resolved_at DESC`,
    )
    .all();
  return [...new Set(rows.map(({ norm_name }) => norm_name))].slice(0, 50);
}

function state(ctx: Ctx) {
  const userId = personFor(ctx);
  const list = pickList(ctx.db, ctx.url.searchParams.get('list'));
  return {
    viewer: { user_id: userId },
    items: intake(ctx.db, userId, list),
    history_names: historyNames(ctx.db),
    // THE DÉISE (Dec 31): the family's lists, and which one this is
    list,
    lists: shownLists(ctx.db),
  };
}

function widget(ctx: ViewCtx) {
  const needs = ctx.db
    .query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM grocery_items WHERE state = 'active' AND list = ?")
    .get(mainList(ctx.db))!.n;
  return { needs };
}

const DEMO_GROCERY_ITEMS: GroceryPanelItem[] = [
  { id: 'demo_gri_1', name: 'Organic whole milk', qty_note: '2 gallons' },
  { id: 'demo_gri_2', name: 'Sourdough loaf', qty_note: '1 loaf' },
  { id: 'demo_gri_3', name: 'Honeycrisp apples', qty_note: '6' },
  { id: 'demo_gri_4', name: 'Crispy taco shells', qty_note: '2 boxes' },
];

/** THE DÉISE: how many of the list's names the home board's Groceries card is handed. */
export const PANEL_ITEM_NAMES = 12;

function panel(ctx: ViewCtx) {
  const all = panelItems(ctx.db);
  const needs = all.length;
  // THE DÉISE: the home board's Groceries card shows the list itself (Erik, 2026-12-04), first added first.
  const items = all.slice(0, PANEL_ITEM_NAMES).map(({ id, name, qty_note }) => ({ id, name, qty_note }));
  // Tonight's and the next seven days' dinners (dinner.ts), only when one is set.
  const dinner = panelDinner(ctx);
  return dinner ? { needs, items, dinner } : { needs, items };
}

function panelItems(db: DB, list = mainList(db)): GroceryPanelItem[] {
  const rows = db
    .query<GroceryPanelItem, [string]>(
      `SELECT id, name, qty_note FROM grocery_items
        WHERE state = 'active' AND list = ? ORDER BY created_at, id`,
    )
    .all(list);
  if (rows.length === 0 && isDemoMode()) {
    const anyRow = db.query<{ one: number }, []>('SELECT 1 AS one FROM grocery_items LIMIT 1').get();
    if (!anyRow) return DEMO_GROCERY_ITEMS;
  }
  return rows;
}

function panelState(db: DB, requested?: unknown) {
  const list = pickList(db, requested);
  const items = panelItems(db, list);
  return { needs: items.length, items, list, lists: shownLists(db) };
}

function panelItem(db: DB, id: string): GroceryPanelItem {
  return db
    .query<GroceryPanelItem, [string]>(
      `SELECT id, name, qty_note FROM grocery_items
        WHERE id = ? AND state = 'active'`,
    )
    .get(id)!;
}

function auditPanel(
  db: DB,
  action: string,
  target: string,
  meta: Record<string, unknown>,
): void {
  audit(db, PANEL_ACTOR, action, target, meta);
}

async function panelBody(ctx: PanelApiCtx): Promise<Record<string, unknown>> {
  return objectValue(await ctx.body());
}

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/state') {
    return json(panelState(ctx.db, new URL(ctx.req.url).searchParams.get('list')));
  }

  if (ctx.method === 'POST' && ctx.subPath === '/items') {
    const body = await panelBody(ctx);
    const name = itemName(body.name);
    const normName = norm(name);
    const note = qtyNote(body.qty_note);
    const createdAt = now();
    const list = pickList(ctx.db, body.list);

    const item = ctx.db.transaction(() => {
      const existing = ctx.db
        .query<{ id: string }, [string, string]>(
          `SELECT id FROM grocery_items
            WHERE state = 'active' AND list = ? AND norm_name = ?
            ORDER BY created_at, id LIMIT 1`,
        )
        .get(list, normName);
      if (existing) {
        auditPanel(ctx.db, 'grocery.panel.item.bump', existing.id, {});
        return panelItem(ctx.db, existing.id);
      }

      const id = rid('gri');
      ctx.db.query(
        `INSERT INTO grocery_items
           (id, name, norm_name, qty_note, state, added_by, created_at, resolved_at, list)
         VALUES (?, ?, ?, ?, 'active', NULL, ?, NULL, ?)`,
      ).run(id, name, normName, note, createdAt, list);
      auditPanel(ctx.db, 'grocery.panel.item.add', id, {});
      return panelItem(ctx.db, id);
    }).immediate();
    kickAnyList(ctx.db);

    return json(item);
  }

  // THE DÉISE (Erik, Dec 31): press and hold an item on the wall to change it
  const edit = /^\/items\/([A-Za-z0-9_-]{1,80})\/edit$/.exec(ctx.subPath);
  if (ctx.method === 'POST' && edit) {
    if (!inNets(ctx.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1')) throw notFound();
    const body = await panelBody(ctx);
    editGroceryItem(ctx.db, edit[1]!, body, (action, id, meta) => auditPanel(ctx.db, action.replace('grocery.', 'grocery.panel.'), id, meta));
    const listOf = ctx.db.query<{ list: string }, [string]>('SELECT list FROM grocery_items WHERE id = ?').get(edit[1]!);
    return json(panelState(ctx.db, listOf?.list));
  }

  // THE DÉISE (Erik, Dec 30): a tap on the wall ticks an item off, and a second tap within moments puts it back.
  const tick = /^\/items\/([A-Za-z0-9_-]{1,80})\/(done|back)$/.exec(ctx.subPath);
  if (ctx.method === 'POST' && tick) {
    if (!inNets(ctx.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1')) throw notFound();
    const [, id, what] = tick;
    ctx.db.transaction(() => {
      const row = ctx.db.query<{ state: string; norm_name: string; list: string }, [string]>('SELECT state, norm_name, list FROM grocery_items WHERE id = ?').get(id!);
      if (!row) throw notFound('no such grocery item');
      if (what === 'done' && row.state === 'active') {
        ctx.db.query("UPDATE grocery_items SET state = 'done', resolved_at = ? WHERE id = ?").run(now(), id!);
        auditPanel(ctx.db, 'grocery.panel.item.done', id!, {});
      } else if (what === 'back' && row.state === 'done'
        && !ctx.db.query("SELECT 1 FROM grocery_items WHERE state = 'active' AND list = ? AND norm_name = ?").get(row.list, row.norm_name)) {
        ctx.db.query("UPDATE grocery_items SET state = 'active', resolved_at = NULL WHERE id = ?").run(id!);
        auditPanel(ctx.db, 'grocery.panel.item.back', id!, {});
      }
    }).immediate();
    kickAnyList(ctx.db);
    const listOf = ctx.db.query<{ list: string }, [string]>('SELECT list FROM grocery_items WHERE id = ?').get(id!);
    return json(panelState(ctx.db, listOf?.list));
  }

  return null;
}

function exportGrocery(db: DB): ExportFile[] {
  const inline = (value: string) => value.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim();
  const itemRows = db
    // guests: export/restore/migration: household-readable durable content preserves authors
    .query<
      {
        id: string;
        name: string;
        norm_name: string;
        qty_note: string | null;
        state: 'active' | 'done';
        added_by: string | null;
        created_at: string;
        resolved_at: string | null;
        list?: string;
      },
      []
    >(
      `SELECT i.id, i.name, i.norm_name, i.qty_note, i.state,
              u.name AS added_by, i.created_at, i.resolved_at, i.list
         FROM grocery_items i LEFT JOIN users u ON u.id = i.added_by
        ORDER BY i.created_at, i.id`,
    )
    .all()
    // THE DÉISE (Dec 31): the AnyList list an item is on rides along, when it has one
    .map((row) => { if (!row.list) delete row.list; return row; });
  const requestRows = db
    // guests: export/restore/migration: household-readable durable content preserves authors
    .query<{ item_id: string; user: string; created_at: string }, []>(
      `SELECT r.item_id, u.name AS user, r.created_at
         FROM grocery_item_requests r JOIN users u ON u.id = r.user_id
        ORDER BY r.item_id, u.sort, u.name, u.id`,
    )
    .all();
  const requestsByItem = new Map<string, typeof requestRows>();
  for (const request of requestRows) {
    const requests = requestsByItem.get(request.item_id) ?? [];
    requests.push(request);
    requestsByItem.set(request.item_id, requests);
  }
  const renderItems = (items: typeof itemRows) =>
    items.length === 0
      ? '_Nothing here._'
      : items.map((row) => {
          const requests = requestsByItem.get(row.id) ?? [];
          const requestList = requests.length === 0
            ? '_No additional requesters._'
            : requests.map((request) =>
                `- ${inline(request.user)} · ${request.created_at}\n` +
                `<!-- grocery-request:${encodeMarker(request)} -->`,
              ).join('\n');
          return (
            `## ${inline(row.name)}\n\n` +
            `- State: ${row.state}\n` +
            `- Quantity: ${row.qty_note ? inline(row.qty_note) : '—'}\n` +
            `- Added by: ${row.added_by ? inline(row.added_by) : 'the house'}\n` +
            `- Added: ${row.created_at}\n` +
            `- Resolved: ${row.resolved_at ?? '—'}\n\n` +
            `### Requesters\n\n${requestList}\n\n` +
            `<!-- grocery-item:${encodeMarker(row)} -->`
          );
        }).join('\n\n');
  const activeItems = itemRows.filter(({ state }) => state === 'active');
  const resolvedItems = itemRows.filter(({ state }) => state !== 'active');
  const listMd =
    '# Grocery List\n\nShared household needs, followed by the resolved history.\n\n' +
    `# Active\n\n${renderItems(activeItems)}\n\n` +
    `# Resolved\n\n${renderItems(resolvedItems)}\n`;
  return [{ path: 'grocery/list.md', content: listMd }, ...exportDinners(db)];
}

/**
 * The reader of `exportGrocery`: `grocery/list.md` (with `grocery/dinner.md`
 * once a dinner has been set; dinner.ts reads it), or an older export's
 * five-file set, from before orders, staples, stores and switches were
 * dropped (its items' `store_id`/`order_id` are ignored, and `ordered` or
 * `dismissed` items come back done).
 */
function restoreGrocery(db: DB, files: readonly ExportFile[], people: RestorePeople): void {
  const entries = folderEntries(files, 'grocery');
  if (entries.length === 0) return;

  const current = ['list.md'];
  const withDinner = ['dinner.md', 'list.md'];
  const legacy = ['list.md', 'orders.md', 'staples.md', 'stores.md', 'switches.json'];
  completeFolder('grocery', entries, current, withDinner, legacy);

  const content = fileText(files, 'grocery/list.md')!;
  const markerRows = (label: string) =>
    markerRowsByLine(content, `grocery-${label}`, (index) => `grocery ${label} marker ${index} is malformed`);

  const items = markerRows('item');
  const requests = markerRows('request');
  const dinnerText = fileText(files, DINNER_FILE);
  const dinners = dinnerText === undefined ? [] : readDinners(dinnerText, people);
  const itemKeys = [
    'added_by', 'created_at', 'id', 'name', 'norm_name', 'qty_note', 'resolved_at', 'state',
  ];
  const text = (value: unknown) => value as string;

  db.transaction(() => {
    for (const [index, row] of items.entries()) {
      const item = { ...row };
      if (Object.hasOwn(item, 'store_id')) delete item.store_id;
      if (Object.hasOwn(item, 'order_id')) delete item.order_id;
      const list = Object.hasOwn(item, 'list') ? item.list : '';
      delete item.list;
      if (typeof list !== 'string' || (list !== '' && !/^todo\.[a-z0-9_]+$/.test(list))) throw new Error(`grocery item marker ${index} is malformed`);
      if (!exactKeys(item, itemKeys)
        || !nonBlank(item.id) || !nonBlank(item.name) || !nonBlank(item.norm_name)
        || !nonBlankTextOrNull(item.qty_note)
        || typeof item.state !== 'string'
        || !['active', 'done', 'ordered', 'dismissed'].includes(item.state)
        || !validIso(item.created_at)
        || (item.resolved_at !== null && !validIso(item.resolved_at))) {
        throw new Error(`grocery item marker ${index} is malformed`);
      }
      const addedBy = remapUser(people, item.added_by, `grocery item marker ${index} is malformed`);
      const state = item.state === 'ordered' || item.state === 'dismissed'
        ? 'done'
        : text(item.state);
      db.query(
        `INSERT INTO grocery_items
           (id, name, norm_name, qty_note, state, added_by, created_at, resolved_at, list)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        text(item.id), text(item.name), text(item.norm_name), nullable(item.qty_note),
        state, addedBy, text(item.created_at), nullable(item.resolved_at), list,
      );
    }
    for (const [index, row] of requests.entries()) {
      if (!exactKeys(row, ['created_at', 'item_id', 'user']) || !nonBlank(row.item_id) || !validIso(row.created_at)) {
        throw new Error(`grocery request marker ${index} is malformed`);
      }
      const userId = remapUser(people, row.user, `grocery request marker ${index} is malformed`);
      if (!userId) throw new Error(`grocery request marker ${index} is malformed`);
      db.query('INSERT INTO grocery_item_requests (item_id, user_id, created_at) VALUES (?, ?, ?)')
        .run(text(row.item_id), userId, text(row.created_at));
    }
    insertDinners(db, dinners);
  }).immediate();
}

export const grocery: BurrowModule = {
  id: 'grocery',
  title: 'Groceries',
  nav: { label: 'Groceries', glyph: '🧺', href: '/grocery', order: 74 },
  migrations: [
    {
      name: 'grocery/001_schema.sql',
      sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8'),
    },
    {
      name: 'grocery/002_flatten.sql',
      sql: readFileSync(join(import.meta.dir, '002_flatten.sql'), 'utf8'),
    },
    {
      name: 'grocery/003_dinner.sql',
      sql: readFileSync(join(import.meta.dir, '003_dinner.sql'), 'utf8'),
    },
    {
      name: 'grocery/004_dinner_wall.sql',
      sql: readFileSync(join(import.meta.dir, '004_dinner_wall.sql'), 'utf8'),
    },
    {
      name: 'grocery/005_anylist.sql',
      sql: readFileSync(join(import.meta.dir, '005_anylist.sql'), 'utf8'),
    },
    {
      name: 'grocery/006_anylist_note.sql',
      sql: readFileSync(join(import.meta.dir, '006_anylist_note.sql'), 'utf8'),
    },
    {
      name: 'grocery/007_lists.sql',
      sql: readFileSync(join(import.meta.dir, '007_lists.sql'), 'utf8'),
    },
  ],
  routes: [
    {
      method: 'GET',
      path: '/state',
      scope: 'grocery:read',
      handler: state,
    },
    {
      method: 'POST',
      path: '/items',
      scope: 'grocery:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const body = objectValue(await ctx.body<unknown>());
        const added = addGroceryItem(ctx.db, userId, { name: body.name, qty_note: body.qty_note, list: body.list },
          (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta));
        kickAnyList(ctx.db);
        return added;
      },
    },
    {
      // THE DÉISE (Dec 31): /admin → Groceries: every AnyList list, shown or not, and the main one
      method: 'GET',
      path: '/lists',
      scope: 'grocery:read',
      admin: true,
      handler: (ctx) => ({ lists: listSettings(ctx.db) }),
    },
    {
      method: 'POST',
      path: '/lists/:id',
      scope: 'grocery:write',
      admin: true,
      handler: async (ctx) => {
        const body = objectValue(await ctx.body<unknown>(), 'expected a JSON object');
        const lists = changeList(ctx.db, ctx.params.id!, { shown: body.shown, main: body.main });
        audit(ctx.db, ctx.actor, 'grocery.list.change', ctx.params.id!, { shown: body.shown, main: body.main });
        kickAnyList(ctx.db);
        return { lists };
      },
    },
    {
      // THE DÉISE (Dec 31): change an item's name or amount
      method: 'PATCH',
      path: '/items/:id',
      scope: 'grocery:write',
      handler: async (ctx) => {
        refusePatHouseToken(ctx);
        personFor(ctx);
        const body = objectValue(await ctx.body<unknown>());
        return editGroceryItem(ctx.db, ctx.params.id!, body, (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta));
      },
    },
    {
      method: 'POST',
      path: '/items/:id/done',
      scope: 'grocery:write',
      handler: (ctx) => {
        refusePatHouseToken(ctx);
        const userId = personFor(ctx);
        const id = ctx.params.id!;
        const resolvedAt = now();

        const result = ctx.db.transaction(() => {
          const item = intakeItem(ctx.db, id, userId);
          if (!item) throw notFound('no such active grocery item');
          ctx.db.query(
            "UPDATE grocery_items SET state = 'done', resolved_at = ? WHERE id = ?",
          ).run(resolvedAt, id);
          audit(ctx.db, ctx.actor, 'grocery.item.done', id, { user: userId });
          return { ...item, state: 'done', resolved_at: resolvedAt };
        }).immediate();
        kickAnyList(ctx.db);
        return result;
      },
    },
    // Dinner, one line a day (dinner.ts): read, set and clear on a parent's phone, and Pat's door.
    ...dinnerRoutes,
  ],
  widget,
  panel,
  panelApi,
  exportContent: exportGrocery,
  restore: restoreGrocery,
  // THE DÉISE: the family's AnyList "Store" list, kept in step both ways (anylist.ts), when BURROW_ANYLIST_TODO is set.
  start: startAnyList,
};
