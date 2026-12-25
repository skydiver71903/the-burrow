/**
 * THE DÉISE (Erik, 2026-12-25): the house's To Do list, in place of the Burrow's chores, Koin and PINs.
 *
 * One shared list. A job is a line of words and, if someone picked a person, that person; a job with no
 * person is for anyone. Ticking a job off keeps it (done_at) for a few seconds so the wall and the phone
 * can show the tick and offer the undo; after that it is no longer listed, and ticked jobs older than 30
 * days are cleared away. Added, ticked and changed from the phone (any family member) and the kitchen wall
 * (inside BURROW_WALL_NETS). Every write is audited.
 */
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { exactKeys, fileText, remapUser, validIso } from '../../lib/restore.ts';
import { portraitOf } from '../pensieve/faces.ts';
import type { BurrowModule, Ctx, ExportFile, PanelApiCtx, RestorePeople, ViewCtx } from '../../module.ts';

const PANEL_ACTOR = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;

/** How long a ticked job stays listed, so its tick shows and can be undone. */
export const TODO_DONE_SHOWN_MS = 8_000;
/** Ticked jobs older than this are cleared away. */
const TODO_DONE_KEPT_MS = 30 * 24 * 60 * 60 * 1000;
const TEXT_MAX = 120;

export type TodoItem = {
  id: string;
  text: string;
  /** The person it's for, or null for anyone. */
  user_id: string | null;
  done_at: string | null;
  created_at: string;
};
/** A family member a job can be for; `portrait` is their family-card photo's media id, or null. */
export type TodoPerson = { id: string; name: string; portrait: string | null };
export type TodoState = { items: TodoItem[]; people: TodoPerson[] };

type Row = TodoItem & { created_by: string | null; updated_at: string };

function people(db: DB): TodoPerson[] {
  return db
    .query<{ id: string; name: string }, []>(
      // guests: a To Do job is for a member of the family, never a guest
      `SELECT id, name FROM users WHERE disabled_at IS NULL AND role != 'guest' ORDER BY sort, created_at, id`,
    )
    .all()
    .map((person) => ({ ...person, portrait: portraitOf(db, person.id) }));
}

/** The list: open jobs (people's first, by person, then anyone's, oldest first) and jobs ticked moments ago. */
export function todoItems(db: DB, at = Date.now()): TodoItem[] {
  const shownSince = new Date(at - TODO_DONE_SHOWN_MS).toISOString();
  const rows = db
    .query<TodoItem & { sort: number | null }, [string]>(
      `SELECT t.id, t.text, t.user_id, t.done_at, t.created_at, u.sort
         FROM todo_items t LEFT JOIN users u ON u.id = t.user_id
        WHERE t.done_at IS NULL OR t.done_at >= ?
        ORDER BY (t.user_id IS NULL), u.sort, u.created_at, t.user_id, t.created_at, t.id`,
    )
    .all(shownSince);
  return rows.map(({ sort: _sort, ...item }) => item);
}

function state(db: DB): TodoState {
  return { items: todoItems(db), people: people(db) };
}

function prune(db: DB): void {
  db.query('DELETE FROM todo_items WHERE done_at IS NOT NULL AND done_at < ?')
    .run(new Date(Date.now() - TODO_DONE_KEPT_MS).toISOString());
}

function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('say what the job is');
  return value as Record<string, unknown>;
}

function jobText(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('say what the job is');
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) throw badRequest('say what the job is');
  if (text.length > TEXT_MAX) throw badRequest(`a job is at most ${TEXT_MAX} letters`);
  return text;
}

function jobPerson(db: DB, value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !people(db).some((person) => person.id === value)) {
    throw badRequest('that person is not in the family');
  }
  return value;
}

function item(db: DB, id: string): Row {
  const row = db
    .query<Row, [string]>('SELECT id, text, user_id, done_at, created_at, created_by, updated_at FROM todo_items WHERE id = ?')
    .get(id);
  if (!row) throw notFound('no such job');
  return row;
}

function publicItem(row: Row): TodoItem {
  return { id: row.id, text: row.text, user_id: row.user_id, done_at: row.done_at, created_at: row.created_at };
}

/** Writes the audit row for one change, inside the change's own transaction. */
export type TodoAudit = (action: string, id: string, meta: Record<string, unknown>) => void;

export function addTodo(db: DB, by: string | null, body: Record<string, unknown>, record: TodoAudit): TodoItem {
  const text = jobText(body.text);
  const userId = jobPerson(db, body.user_id);
  return db.transaction(() => {
    const id = rid('todo');
    const at = now();
    db.query(
      `INSERT INTO todo_items (id, text, user_id, done_at, created_by, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?)`,
    ).run(id, text, userId, by, at, at);
    record('todo.add', id, { user: userId });
    prune(db);
    return publicItem(item(db, id));
  }).immediate();
}

export function changeTodo(db: DB, id: string, body: Record<string, unknown>, record: TodoAudit): TodoItem {
  const allowed = new Set(['text', 'user_id', 'done']);
  const unknown = Object.keys(body).find((key) => !allowed.has(key));
  if (unknown) throw badRequest(`${unknown} cannot be changed here`);
  if (!Object.keys(body).length) throw badRequest('say what should change');
  return db.transaction(() => {
    const current = item(db, id);
    const text = 'text' in body ? jobText(body.text) : current.text;
    const userId = 'user_id' in body ? jobPerson(db, body.user_id) : current.user_id;
    let doneAt = current.done_at;
    if ('done' in body) {
      if (typeof body.done !== 'boolean') throw badRequest('done must be true or false');
      doneAt = body.done ? (current.done_at ?? now()) : null;
    }
    db.query('UPDATE todo_items SET text = ?, user_id = ?, done_at = ?, updated_at = ? WHERE id = ?')
      .run(text, userId, doneAt, now(), id);
    record('done' in body ? (body.done ? 'todo.done' : 'todo.undone') : 'todo.change', id, {
      ...('text' in body ? { text: true } : {}),
      ...('user_id' in body ? { user: userId } : {}),
    });
    return publicItem(item(db, id));
  }).immediate();
}

function removeTodo(db: DB, id: string, record: TodoAudit): { ok: true } {
  db.transaction(() => {
    item(db, id);
    db.query('DELETE FROM todo_items WHERE id = ?').run(id);
    record('todo.remove', id, {});
  }).immediate();
  return { ok: true };
}

function personOf(ctx: Ctx): string | null {
  return ctx.actor.kind === 'user' ? ctx.actor.user.id : null;
}

// ── the wall ─────────────────────────────────────────────────────────────────

function wallOnly(ctx: PanelApiCtx): void {
  if (!inNets(ctx.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1')) throw notFound();
}

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/state') return json(state(ctx.db));
  if (ctx.method === 'POST' && ctx.subPath === '/items') {
    wallOnly(ctx);
    const body = objectBody(await ctx.body());
    return json(addTodo(ctx.db, null, body, (action, id, meta) => audit(ctx.db, PANEL_ACTOR, action, id, meta)));
  }
  const done = /^\/items\/([A-Za-z0-9_-]{1,80})\/done$/.exec(ctx.subPath);
  if (ctx.method === 'POST' && done) {
    wallOnly(ctx);
    const body = objectBody(await ctx.body());
    if (typeof body.done !== 'boolean') throw badRequest('done must be true or false');
    return json(changeTodo(ctx.db, done[1]!, { done: body.done }, (action, id, meta) => audit(ctx.db, PANEL_ACTOR, action, id, meta)));
  }
  return null;
}

// ── export / restore ─────────────────────────────────────────────────────────

type ExportedTodo = {
  id: string;
  text: string;
  person: string | null;
  done_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

function exportTodo(db: DB): ExportFile[] {
  const rows = db
    .query<ExportedTodo, []>(
      // guests: export/restore/migration: people by name, as every module's export names them
      `SELECT t.id, t.text, p.name AS person, t.done_at, c.name AS created_by, t.created_at, t.updated_at
         FROM todo_items t
         LEFT JOIN users p ON p.id = t.user_id
         LEFT JOIN users c ON c.id = t.created_by
        ORDER BY t.created_at, t.id`,
    )
    .all();
  const open = rows.filter((row) => row.done_at === null);
  const list = [
    '# To Do',
    '',
    ...(open.length ? open.map((row) => `- [ ] ${row.text}${row.person ? ` (${row.person})` : ''}`) : ['Nothing to do.']),
    '',
  ].join('\n');
  return [
    { path: 'todo/list.md', content: list },
    { path: 'todo/items.json', content: JSON.stringify(rows, null, 2) + '\n' },
  ];
}

function restoreTodo(db: DB, files: readonly ExportFile[], people: RestorePeople): void {
  const content = fileText(files, 'todo/items.json');
  if (content === undefined) return;
  const parsed: unknown = JSON.parse(content);
  if (!Array.isArray(parsed)) throw new Error('todo/items.json must hold a list');
  db.transaction(() => {
    for (const [i, value] of parsed.entries()) {
      const row = value as Record<string, unknown>;
      const malformed = `todo/items.json row ${i} is malformed`;
      if (
        !row || typeof row !== 'object' || Array.isArray(row)
        || !exactKeys(row, ['created_at', 'created_by', 'done_at', 'id', 'person', 'text', 'updated_at'])
        || typeof row.id !== 'string' || !row.id
        || typeof row.text !== 'string' || !row.text.trim() || row.text.length > TEXT_MAX
        || (row.done_at !== null && !validIso(row.done_at))
        || !validIso(row.created_at) || !validIso(row.updated_at)
      ) throw new Error(malformed);
      const userId = remapUser(people, row.person, malformed);
      const createdBy = remapUser(people, row.created_by, malformed);
      db.query(
        `INSERT INTO todo_items (id, text, user_id, done_at, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(row.id, row.text, userId, row.done_at as string | null, createdBy, row.created_at, row.updated_at);
    }
  }).immediate();
}

// The Burrow's chores, Déise Koin, PINs and Zone mode, cleared away (Erik, 2026-12-25: "it wont ever get used").
// Children before parents, so no foreign key stands in the way.
const OLD_TASK_TABLES = [
  'tasks_koin', 'tasks_koin_items', 'tasks_koin_people',
  'tasks_events', 'tasks_pardons', 'tasks_versions',
  'tasks_wall_sessions', 'tasks_pin_attempts', 'tasks_pins',
  'tasks_zone_moments_next', 'tasks_zone_moments', 'tasks_zone_girls', 'tasks_zone_sessions', 'tasks_zone_settings',
  'tasks_people', 'tasks_meta', 'tasks_tasks',
];

export const todo: BurrowModule = {
  id: 'todo',
  title: 'To Do',
  nav: { label: 'To Do', glyph: '✓', href: '/todo', order: 72 },
  migrations: [
    {
      name: 'todo/001_todo.sql',
      sql: `CREATE TABLE todo_items (
              id TEXT PRIMARY KEY,
              text TEXT NOT NULL CHECK (length(trim(text)) BETWEEN 1 AND ${TEXT_MAX}),
              user_id TEXT REFERENCES users(id),
              done_at TEXT,
              created_by TEXT REFERENCES users(id),
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );
            CREATE INDEX todo_items_open ON todo_items (done_at);`,
    },
    {
      name: 'todo/002_drop_old_tasks',
      sql: OLD_TASK_TABLES.map((table) => `DROP TABLE IF EXISTS ${table};`).join('\n'),
    },
  ],
  routes: [
    { method: 'GET', path: '/', scope: 'todo:read', handler: (ctx) => state(ctx.db) },
    {
      method: 'POST',
      path: '/items',
      scope: 'todo:write',
      handler: async (ctx) => addTodo(ctx.db, personOf(ctx), objectBody(await ctx.body<unknown>()),
        (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta)),
    },
    {
      method: 'PATCH',
      path: '/items/:id',
      scope: 'todo:write',
      handler: async (ctx) => changeTodo(ctx.db, ctx.params.id!, objectBody(await ctx.body<unknown>()),
        (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta)),
    },
    {
      method: 'DELETE',
      path: '/items/:id',
      scope: 'todo:write',
      handler: (ctx) => removeTodo(ctx.db, ctx.params.id!, (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta)),
    },
  ],
  widget: (ctx: ViewCtx) => ({ open: todoItems(ctx.db).filter((row) => row.done_at === null).length }),
  panel: (ctx: ViewCtx) => state(ctx.db),
  panelApi,
  exportContent: exportTodo,
  restore: restoreTodo,
};
