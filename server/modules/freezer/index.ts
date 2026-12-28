/**
 * THE DÉISE (Erik, 2026-12-28: "Let's build the freezer portion. And a search feature in there as well"):
 * what's in the freezer, shared by the house. Mockup approved: var/freezer mockup (Freezer-mockup.png).
 *
 * One row per thing, with a count (null = not counted) and a unit ("bag", "lbs"). − takes one out; at zero the
 * thing is "ran out" (kept, crossed off) until someone puts more in, removes it, or sends it to Groceries (which
 * takes it off here and onto the shopping list, so AnyList too). "+ Put something in" adds a new thing, or more
 * of one already here. Changed from the phone (any family member) and the kitchen wall (inside
 * BURROW_WALL_NETS); every write is audited. Search is the screen's own: the list is small.
 */
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { exactKeys, fileText, remapUser, validIso } from '../../lib/restore.ts';
import { putOnGroceries } from '../grocery/index.ts';
import type { BurrowModule, Ctx, ExportFile, PanelApiCtx, RestorePeople, ViewCtx } from '../../module.ts';

const PANEL_ACTOR = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;

/** The shelves, in the order they're shown, with the names people see. */
export const FREEZER_CATEGORIES = [
  { id: 'beef', label: 'Beef' },
  { id: 'pork', label: 'Pork & Sausage' },
  { id: 'chicken', label: 'Chicken' },
  { id: 'fish', label: 'Fish' },
  { id: 'veg', label: 'Vegetables' },
  { id: 'potatoes', label: 'Potatoes' },
  { id: 'snacks', label: 'Appetizers & Snacks' },
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'desserts', label: 'Desserts' },
  { id: 'other', label: 'Other' },
] as const;
export type FreezerCategory = (typeof FREEZER_CATEGORIES)[number]['id'];
const CATEGORY_IDS = new Set<string>(FREEZER_CATEGORIES.map((c) => c.id));

const NAME_MAX = 80;
const UNIT_MAX = 20;
const NOTE_MAX = 120;
const QTY_MAX = 999;

export type FreezerItem = {
  id: string;
  name: string;
  category: FreezerCategory;
  /** How many; null = not counted. 0 = ran out. */
  qty: number | null;
  unit: string;
  note: string;
  updated_at: string;
};
export type FreezerState = { items: FreezerItem[]; categories: typeof FREEZER_CATEGORIES };

type Row = FreezerItem & { norm_name: string; created_by: string | null; created_at: string };

export function normName(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

const ORDER_SQL = `CASE category ${FREEZER_CATEGORIES.map((c, i) => `WHEN '${c.id}' THEN ${i}`).join(' ')} ELSE 99 END`;

export function freezerItems(db: DB): FreezerItem[] {
  return db
    .query<FreezerItem, []>(
      `SELECT id, name, category, qty, unit, note, updated_at FROM freezer_items ORDER BY ${ORDER_SQL}, norm_name, id`,
    )
    .all();
}

function state(db: DB): FreezerState {
  return { items: freezerItems(db), categories: FREEZER_CATEGORIES };
}

function row(db: DB, id: string): Row {
  const found = db
    .query<Row, [string]>(
      'SELECT id, name, norm_name, category, qty, unit, note, created_by, created_at, updated_at FROM freezer_items WHERE id = ?',
    )
    .get(id);
  if (!found) throw notFound('that is not in the freezer');
  return found;
}

function publicItem(r: Row): FreezerItem {
  return { id: r.id, name: r.name, category: r.category, qty: r.qty, unit: r.unit, note: r.note, updated_at: r.updated_at };
}

function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('say what goes in the freezer');
  return value as Record<string, unknown>;
}

function itemName(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('say what it is');
  const name = value.replace(/\s+/g, ' ').trim();
  if (!name) throw badRequest('say what it is');
  if (name.length > NAME_MAX) throw badRequest(`a name is at most ${NAME_MAX} letters`);
  return name;
}

function category(value: unknown): FreezerCategory {
  if (value === undefined || value === null || value === '') return 'other';
  if (typeof value !== 'string' || !CATEGORY_IDS.has(value)) throw badRequest('that is not one of the freezer shelves');
  return value as FreezerCategory;
}

function qty(value: unknown, fallback: number | null): number | null {
  if (value === undefined) return fallback;
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > QTY_MAX) {
    throw badRequest(`a count is a number from 0 to ${QTY_MAX}`);
  }
  return Math.round(value * 100) / 100;
}

function shortText(value: unknown, max: number, what: string): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw badRequest(`${what} must be words`);
  const text = value.replace(/\s+/g, ' ').trim();
  if (text.length > max) throw badRequest(`${what} is at most ${max} letters`);
  return text;
}

/** Writes the audit row for one change, inside the change's own transaction. */
export type FreezerAudit = (action: string, id: string, meta: Record<string, unknown>) => void;

/**
 * Put something in. The same thing in the same unit already here gets the count added to it (a thing that
 * ran out comes back); anything else is a new row.
 */
export function putIn(db: DB, by: string | null, body: Record<string, unknown>, record: FreezerAudit): FreezerItem {
  const name = itemName(body.name);
  const cat = category(body.category);
  const count = qty(body.qty, 1);
  const unit = shortText(body.unit, UNIT_MAX, 'a unit');
  const note = shortText(body.note, NOTE_MAX, 'a note');
  return db.transaction(() => {
    const at = now();
    const same = db
      .query<Row, [string, string]>(
        `SELECT id, name, norm_name, category, qty, unit, note, created_by, created_at, updated_at
           FROM freezer_items WHERE norm_name = ? AND lower(unit) = lower(?) ORDER BY created_at, id LIMIT 1`,
      )
      .get(normName(name), unit);
    if (same) {
      const next = same.qty === null || count === null ? (count ?? same.qty) : Math.min(QTY_MAX, same.qty + count);
      db.query('UPDATE freezer_items SET qty = ?, updated_at = ? WHERE id = ?').run(next, at, same.id);
      record('freezer.more', same.id, { qty: next });
      return publicItem(row(db, same.id));
    }
    const id = rid('frz');
    db.query(
      `INSERT INTO freezer_items (id, name, norm_name, category, qty, unit, note, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, name, normName(name), cat, count, unit, note, by, at, at);
    record('freezer.add', id, { category: cat, qty: count });
    return publicItem(row(db, id));
  }).immediate();
}

/** − or + one. A thing not counted becomes 0 on − (ran out) or 1 on +. Never below 0. */
export function step(db: DB, id: string, by: -1 | 1, record: FreezerAudit): FreezerItem {
  return db.transaction(() => {
    const current = row(db, id);
    const next = current.qty === null ? (by < 0 ? 0 : 1) : Math.max(0, Math.min(QTY_MAX, Math.round((current.qty + by) * 100) / 100));
    db.query('UPDATE freezer_items SET qty = ?, updated_at = ? WHERE id = ?').run(next, now(), id);
    record(by < 0 ? 'freezer.use' : 'freezer.more', id, { qty: next });
    return publicItem(row(db, id));
  }).immediate();
}

export function changeItem(db: DB, id: string, body: Record<string, unknown>, record: FreezerAudit): FreezerItem {
  const allowed = new Set(['name', 'category', 'qty', 'unit', 'note']);
  const unknown = Object.keys(body).find((key) => !allowed.has(key));
  if (unknown) throw badRequest(`${unknown} cannot be changed here`);
  if (!Object.keys(body).length) throw badRequest('say what should change');
  return db.transaction(() => {
    const current = row(db, id);
    const name = 'name' in body ? itemName(body.name) : current.name;
    const cat = 'category' in body ? category(body.category) : current.category;
    const count = 'qty' in body ? qty(body.qty, current.qty) : current.qty;
    const unit = 'unit' in body ? shortText(body.unit, UNIT_MAX, 'a unit') : current.unit;
    const note = 'note' in body ? shortText(body.note, NOTE_MAX, 'a note') : current.note;
    db.query('UPDATE freezer_items SET name = ?, norm_name = ?, category = ?, qty = ?, unit = ?, note = ?, updated_at = ? WHERE id = ?')
      .run(name, normName(name), cat, count, unit, note, now(), id);
    record('freezer.change', id, { fields: Object.keys(body).sort() });
    return publicItem(row(db, id));
  }).immediate();
}

export function takeOff(db: DB, id: string, record: FreezerAudit): { ok: true } {
  db.transaction(() => {
    row(db, id);
    db.query('DELETE FROM freezer_items WHERE id = ?').run(id);
    record('freezer.remove', id, {});
  }).immediate();
  return { ok: true };
}

/** A thing that ran out goes onto the shopping list and off the freezer list. */
export function toGroceries(db: DB, id: string, by: string | null, record: FreezerAudit): { ok: true; grocery: string; already: boolean } {
  const current = row(db, id);
  const put = putOnGroceries(db, current.name, by, record);
  db.transaction(() => {
    db.query('DELETE FROM freezer_items WHERE id = ?').run(id);
    record('freezer.to_groceries', id, { grocery: put.id });
  }).immediate();
  return { ok: true, grocery: put.id, already: put.already };
}

function personOf(ctx: Ctx): string | null {
  return ctx.actor.kind === 'user' ? ctx.actor.user.id : null;
}

// ── the wall ─────────────────────────────────────────────────────────────────

function wallOnly(ctx: PanelApiCtx): void {
  if (!inNets(ctx.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1')) throw notFound();
}

const ITEM_PATH = /^\/items\/([A-Za-z0-9_-]{1,80})(\/use|\/more|\/groceries)?$/;

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  const record: FreezerAudit = (action, id, meta) => audit(ctx.db, PANEL_ACTOR, action, id, meta);
  if (ctx.method === 'GET' && ctx.subPath === '/state') return json(state(ctx.db));
  if (ctx.method === 'POST' && ctx.subPath === '/items') {
    wallOnly(ctx);
    return json(putIn(ctx.db, null, objectBody(await ctx.body()), (action, id, meta) => audit(ctx.db, PANEL_ACTOR, action, id, meta)));
  }
  const match = ITEM_PATH.exec(ctx.subPath);
  if (!match) return null;
  const id = match[1]!;
  if (ctx.method === 'POST' && match[2] === '/use') { wallOnly(ctx); return json(step(ctx.db, id, -1, (action, target, meta) => audit(ctx.db, PANEL_ACTOR, action, target, meta))); }
  if (ctx.method === 'POST' && match[2] === '/more') { wallOnly(ctx); return json(step(ctx.db, id, 1, (action, target, meta) => audit(ctx.db, PANEL_ACTOR, action, target, meta))); }
  if (ctx.method === 'POST' && match[2] === '/groceries') { wallOnly(ctx); return json(toGroceries(ctx.db, id, null, (action, target, meta) => audit(ctx.db, PANEL_ACTOR, action, target, meta))); }
  if (ctx.method === 'DELETE' && !match[2]) { wallOnly(ctx); return json(takeOff(ctx.db, id, record)); }
  return null;
}

// ── export / restore ─────────────────────────────────────────────────────────

type ExportedItem = {
  id: string;
  name: string;
  category: string;
  qty: number | null;
  unit: string;
  note: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

function exportFreezer(db: DB): ExportFile[] {
  const rows = db
    .query<ExportedItem, []>(
      // guests: export/restore/migration: people by name, as every module's export names them
      `SELECT f.id, f.name, f.category, f.qty, f.unit, f.note, c.name AS created_by, f.created_at, f.updated_at
         FROM freezer_items f LEFT JOIN users c ON c.id = f.created_by
        ORDER BY ${ORDER_SQL.replace(/category/g, 'f.category')}, f.norm_name, f.id`,
    )
    .all();
  const lines = ['# The freezer', ''];
  for (const cat of FREEZER_CATEGORIES) {
    const here = rows.filter((r) => r.category === cat.id);
    if (!here.length) continue;
    lines.push(`## ${cat.label}`, '');
    for (const r of here) {
      const count = r.qty === null ? 'not counted' : r.qty === 0 ? 'ran out' : `${r.qty}${r.unit ? ` ${r.unit}` : ''}`;
      lines.push(`- ${r.name}: ${count}${r.note ? ` (${r.note})` : ''}`);
    }
    lines.push('');
  }
  if (!rows.length) lines.push('Nothing in the freezer.', '');
  return [
    { path: 'freezer/list.md', content: lines.join('\n') },
    { path: 'freezer/items.json', content: JSON.stringify(rows, null, 2) + '\n' },
  ];
}

function restoreFreezer(db: DB, files: readonly ExportFile[], people: RestorePeople): void {
  const content = fileText(files, 'freezer/items.json');
  if (content === undefined) return;
  const parsed: unknown = JSON.parse(content);
  if (!Array.isArray(parsed)) throw new Error('freezer/items.json must hold a list');
  db.transaction(() => {
    for (const [i, value] of parsed.entries()) {
      const r = value as Record<string, unknown>;
      const malformed = `freezer/items.json row ${i} is malformed`;
      if (
        !r || typeof r !== 'object' || Array.isArray(r)
        || !exactKeys(r, ['category', 'created_at', 'created_by', 'id', 'name', 'note', 'qty', 'unit', 'updated_at'])
        || typeof r.id !== 'string' || !r.id
        || typeof r.name !== 'string' || !r.name.trim() || r.name.length > NAME_MAX
        || typeof r.category !== 'string' || !CATEGORY_IDS.has(r.category)
        || (r.qty !== null && (typeof r.qty !== 'number' || r.qty < 0 || r.qty > QTY_MAX))
        || typeof r.unit !== 'string' || r.unit.length > UNIT_MAX
        || typeof r.note !== 'string' || r.note.length > NOTE_MAX
        || !validIso(r.created_at) || !validIso(r.updated_at)
      ) throw new Error(malformed);
      const createdBy = remapUser(people, r.created_by, malformed);
      db.query(
        `INSERT INTO freezer_items (id, name, norm_name, category, qty, unit, note, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(r.id, r.name, normName(r.name), r.category, r.qty as number | null, r.unit, r.note, createdBy, r.created_at as string, r.updated_at as string);
    }
  }).immediate();
}

export const freezer: BurrowModule = {
  id: 'freezer',
  title: 'Freezer',
  nav: { label: 'Freezer', glyph: '❄', href: '/freezer', order: 47 },
  migrations: [
    {
      name: 'freezer/001_freezer.sql',
      sql: `CREATE TABLE freezer_items (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND ${NAME_MAX}),
              norm_name TEXT NOT NULL,
              category TEXT NOT NULL CHECK (category IN (${FREEZER_CATEGORIES.map((c) => `'${c.id}'`).join(', ')})),
              qty REAL CHECK (qty IS NULL OR (qty >= 0 AND qty <= ${QTY_MAX})),
              unit TEXT NOT NULL DEFAULT '' CHECK (length(unit) <= ${UNIT_MAX}),
              note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= ${NOTE_MAX}),
              created_by TEXT REFERENCES users(id),
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );
            CREATE INDEX freezer_items_name ON freezer_items (norm_name);`,
    },
  ],
  routes: [
    { method: 'GET', path: '/', scope: 'freezer:read', handler: (ctx) => state(ctx.db) },
    {
      method: 'POST',
      path: '/items',
      scope: 'freezer:write',
      handler: async (ctx) => putIn(ctx.db, personOf(ctx), objectBody(await ctx.body<unknown>()),
        (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta)),
    },
    {
      method: 'POST',
      path: '/items/:id/use',
      scope: 'freezer:write',
      handler: (ctx) => step(ctx.db, ctx.params.id!, -1, (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta)),
    },
    {
      method: 'POST',
      path: '/items/:id/more',
      scope: 'freezer:write',
      handler: (ctx) => step(ctx.db, ctx.params.id!, 1, (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta)),
    },
    {
      method: 'POST',
      path: '/items/:id/groceries',
      scope: 'freezer:write',
      handler: (ctx) => toGroceries(ctx.db, ctx.params.id!, personOf(ctx), (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta)),
    },
    {
      method: 'PATCH',
      path: '/items/:id',
      scope: 'freezer:write',
      handler: async (ctx) => changeItem(ctx.db, ctx.params.id!, objectBody(await ctx.body<unknown>()),
        (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta)),
    },
    {
      method: 'DELETE',
      path: '/items/:id',
      scope: 'freezer:write',
      handler: (ctx) => takeOff(ctx.db, ctx.params.id!, (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta)),
    },
  ],
  widget: (ctx: ViewCtx) => {
    const items = freezerItems(ctx.db);
    return { things: items.filter((i) => i.qty !== 0).length, ranOut: items.filter((i) => i.qty === 0).length };
  },
  panel: (ctx: ViewCtx) => state(ctx.db),
  panelApi,
  exportContent: exportFreezer,
  restore: restoreFreezer,
};
