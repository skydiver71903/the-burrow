/**
 * THE DÉISE (Erik, 2026-12-30): the dog's meals and medicines. "a section for his meds and what they are and when he
 * needs them… also something that maybe pops up at 630-7am and pm that reminds everyone he needs his meds and food".
 *
 * A plan per animal (the animals themselves are the calendar module's `deise_pets`): when his morning and evening
 * start, and what he gets, food and medicines, with how many each time. Giving something writes one row per thing
 * per day per time, with who gave it (one of the family, or a guest, such as the neighbour), so the wall and every
 * phone agree and nobody gives a dose twice. Undo takes the rows back. Reminders go up on the wall (the panel's
 * `due`) and out to the phones (alerts.ts); his picture is one of the album's, found by spotter.ts.
 *
 * What he takes lives only in the house's own database, its backup and its export, never in the public code.
 * Changed from the phone (any family member) and ticked on the kitchen wall (inside BURROW_WALL_NETS); every
 * write is audited.
 */
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { exactKeys, fileText, remapUser, validIso } from '../../lib/restore.ts';
import { supplyOf, type CareSupply } from '../../../shared/petcare.ts';
import { dayOf, tz } from '../calendar/time.ts';
import { addTodo } from '../todo/index.ts';
import { icloudIds } from '../pensieve/icloud.ts';
import type { BurrowModule, Ctx, ExportFile, PanelApiCtx, RestorePeople } from '../../module.ts';
import { phoneList, setPhone, snooze, snoozedUntil, startAlerts, kickAlerts } from './alerts.ts';
import { DOG_SCORE, startSpotter } from './spotter.ts';

const PANEL_ACTOR = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;

export type Slot = 'morning' | 'evening';
export const SLOTS: readonly Slot[] = ['morning', 'evening'];
/** How long after its start a time is still asked about; after that the page only says it wasn't marked. */
export const DUE_MINUTES = 4 * 60;
/** Photos handed to a screen at once; it picks one. */
const PHOTOS_SENT = 24;

export type CareItem = {
  id: string;
  kind: 'food' | 'med';
  name: string;
  /** "pill", "cup": one of it. */
  unit: string;
  /** "5 mg each, 20 mg in all." */
  strength: string;
  /** "Calms his immune system." */
  what: string;
  /** How many each time; null = not at that time. */
  morning: number | null;
  evening: number | null;
  /** How many are in the bottle; null = not counted. Giving takes them out, undo puts them back. */
  stock: number | null;
  /** When the refill was put on To Do; null = not since the last new bottle. */
  refill_at: string | null;
};
export type CareItemView = CareItem & { supply: CareSupply | null };
export type CareGiven = { slot: Slot; item_id: string; by: string; guest: boolean; at: string };
export type CarePhoto = { id: string; x: number; y: number };
export type CarePet = {
  id: string; name: string; pronoun: 'he' | 'she'; day: string;
  morning: string; evening: string; alerts: boolean;
  /** How many days before a bottle runs out it is called low. */
  warn_days: number;
  items: CareItemView[]; given: CareGiven[];
  /** The time being asked about now, with something still to give; null when nothing is. */
  due: Slot | null;
  /** When the reminder was put off to, while it is. */
  snoozed: string | null;
  photos: CarePhoto[];
};
export type CareState = { at: number; pets: CarePet[]; people: { id: string; name: string }[] };

type PlanRow = { pet_id: string; morning: string; evening: string; alerts: number; home_url: string | null; warn_days: number };
type PetRow = { id: string; name: string; pronoun: 'he' | 'she'; kind: string };
export type CareAudit = (action: string, id: string, meta: Record<string, unknown>) => void;

export function plans(db: DB): (PlanRow & PetRow)[] {
  return db.query<PlanRow & PetRow, []>(
    `SELECT p.pet_id, p.morning, p.evening, p.alerts, p.home_url, p.warn_days, d.id, d.name, d.pronoun, d.kind
       FROM petcare_plans p JOIN deise_pets d ON d.id = p.pet_id ORDER BY d.sort, d.name`,
  ).all();
}

export function itemsOf(db: DB, petId: string): CareItem[] {
  return db.query<CareItem, [string]>(
    `SELECT id, kind, name, unit, strength, what, morning, evening, stock, refill_at FROM petcare_items
      WHERE pet_id = ? AND removed_at IS NULL ORDER BY (kind = 'med'), sort, name, id`,
  ).all(petId);
}

export function givenOn(db: DB, petId: string, day: string): CareGiven[] {
  return db.query<{ slot: Slot; item_id: string; name: string | null; guest: number; at: string }, [string, string]>(
    // guests: names who in the family gave it; a visitor is the `guest` mark, never a guest account
    `SELECT g.slot, g.item_id, u.name, g.guest, g.at FROM petcare_given g LEFT JOIN users u ON u.id = g.by_user
      WHERE g.pet_id = ? AND g.day = ? ORDER BY g.at, g.item_id`,
  ).all(petId, day).map((g) => ({ slot: g.slot, item_id: g.item_id, by: g.guest ? 'a guest' : g.name ?? 'someone', guest: !!g.guest, at: g.at }));
}

/** Minutes past midnight, house time. */
export function minuteOf(at: number): number {
  const [h, m] = new Date(at).toLocaleTimeString('en-GB', { timeZone: tz(), hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number);
  return (h! % 24) * 60 + m!;
}
export const minutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** Each thing with how long its bottle lasts. */
export function withSupply(items: readonly CareItem[], given: readonly CareGiven[], day: string, warnDays: number): CareItemView[] {
  return items.map((i) => ({ ...i, supply: i.stock === null ? null : supplyOf(i, i.stock, SLOTS.filter((s) => given.some((g) => g.slot === s && g.item_id === i.id)), day, warnDays) }));
}

/** What is still to give at one time today. */
export function leftToGive(items: readonly CareItem[], given: readonly CareGiven[], slot: Slot): CareItem[] {
  return items.filter((i) => i[slot] !== null && !given.some((g) => g.slot === slot && g.item_id === i.id));
}

/** The time being asked about at this minute, if anything is still to give. */
export function dueSlot(plan: { morning: string; evening: string }, items: readonly CareItem[], given: readonly CareGiven[], minute: number): Slot | null {
  for (const slot of SLOTS) {
    const since = minute - minutes(plan[slot]);
    if (since >= 0 && since < DUE_MINUTES && leftToGive(items, given, slot).length) return slot;
  }
  return null;
}

/** His photos: the ones the spotter found and nobody took out, and the ones somebody put in; still in the album. */
export function photosOf(db: DB, petId: string, kind: string): CarePhoto[] {
  const album = new Set(icloudIds());
  if (!album.size) return [];
  return db.query<CarePhoto, [string, number, string]>(
    `SELECT s.photo_id AS id, COALESCE(s.x, 50) AS x, COALESCE(s.y, 50) AS y
       FROM (SELECT photo_id, x, y, score FROM petcare_scan
             UNION ALL SELECT k.photo_id, 50, 50, 0 FROM petcare_photos k WHERE k.pick = 1 AND NOT EXISTS (SELECT 1 FROM petcare_scan z WHERE z.photo_id = k.photo_id)) s
       LEFT JOIN petcare_photos p ON p.photo_id = s.photo_id AND p.pet_id = ?
      WHERE p.pick = 1 OR (p.pick IS NULL AND s.score >= ? AND ? = 'dog') GROUP BY s.photo_id`,
  ).all(petId, DOG_SCORE, kind).filter((p) => album.has(p.id));
}

function some<T>(list: readonly T[], n: number): T[] {
  const left = [...list];
  const out: T[] = [];
  while (left.length && out.length < n) out.push(left.splice(Math.floor(Math.random() * left.length), 1)[0]!);
  return out;
}

export function people(db: DB): { id: string; name: string }[] {
  return db.query<{ id: string; name: string }, []>(
    // guests: the family's own buttons; a visitor uses the Guest one
    `SELECT id, name FROM users WHERE disabled_at IS NULL AND role != 'guest' ORDER BY sort, created_at, id`,
  ).all();
}

export function state(db: DB, at = Date.now()): CareState {
  const day = dayOf(at, tz());
  return {
    at,
    people: people(db),
    pets: plans(db).map((p) => {
      const items = itemsOf(db, p.id);
      const given = givenOn(db, p.id, day);
      const due = p.alerts ? dueSlot(p, items, given, minuteOf(at)) : null;
      return {
        id: p.id, name: p.name, pronoun: p.pronoun, day, morning: p.morning, evening: p.evening, alerts: !!p.alerts, warn_days: p.warn_days, items: withSupply(items, given, day, p.warn_days), given,
        due, snoozed: due ? snoozedUntil(db, p.id, day, due, at) : null, photos: some(photosOf(db, p.id, p.kind), PHOTOS_SENT),
      };
    }),
  };
}

// ── what people send ─────────────────────────────────────────────────────────

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('say what changed');
  return value as Record<string, unknown>;
}
function words(value: unknown, max: number, what: string, needed = false): string {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw badRequest(`${what} must be words`);
  const text = value.replace(/\s+/g, ' ').trim();
  if (needed && !text) throw badRequest(`${what} is needed`);
  if (text.length > max) throw badRequest(`${what} is at most ${max} letters`);
  return text;
}
function count(value: unknown): number | null {
  if (value === null || value === undefined || value === 0) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 50) throw badRequest('how many is a number up to 50');
  return Math.round(value * 100) / 100;
}
function clock(value: unknown): string {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw badRequest('a time like 06:30');
  return value;
}
function slotOf(value: unknown): Slot {
  if (value !== 'morning' && value !== 'evening') throw badRequest('morning or evening');
  return value;
}
function planOf(db: DB, petId: string): PlanRow & PetRow {
  const plan = plans(db).find((p) => p.id === petId);
  if (!plan) throw notFound('no plan for that animal');
  return plan;
}

function cleanItem(b: Record<string, unknown>, was?: CareItem): Omit<CareItem, 'id' | 'stock' | 'refill_at'> {
  const pick = (key: string, old: unknown) => (key in b ? b[key] : old);
  const kind = pick('kind', was?.kind ?? 'med');
  if (kind !== 'food' && kind !== 'med') throw badRequest('food or a medicine');
  const item = {
    kind: kind as 'food' | 'med',
    name: words(pick('name', was?.name), 40, 'a name', true),
    unit: words(pick('unit', was?.unit ?? (kind === 'food' ? 'cup' : 'pill')), 16, 'the unit', true),
    strength: words(pick('strength', was?.strength), 60, 'the strength'),
    what: words(pick('what', was?.what), 80, 'what it is for'),
    morning: count(pick('morning', was?.morning)),
    evening: count(pick('evening', was?.evening)),
  };
  if (item.morning === null && item.evening === null) throw badRequest('say how many, in the morning or the evening');
  return item;
}

export function addItem(db: DB, petId: string, body: Record<string, unknown>, record: CareAudit): string {
  const item = cleanItem(body);
  return db.transaction(() => {
    planOf(db, petId);
    const id = rid('care');
    const sort = (db.query<{ n: number | null }, [string]>('SELECT MAX(sort) AS n FROM petcare_items WHERE pet_id = ?').get(petId)?.n ?? 0) + 10;
    db.query(`INSERT INTO petcare_items (id, pet_id, kind, name, unit, strength, what, morning, evening, sort, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, petId, item.kind, item.name, item.unit, item.strength, item.what, item.morning, item.evening, sort, now(), now());
    record('petcare.item.add', id, { kind: item.kind });
    return id;
  }).immediate();
}

function changeItem(db: DB, petId: string, id: string, body: Record<string, unknown>, record: CareAudit): void {
  db.transaction(() => {
    const was = itemsOf(db, petId).find((i) => i.id === id);
    if (!was) throw notFound('that is not on the list');
    const item = cleanItem(body, was);
    db.query('UPDATE petcare_items SET kind = ?, name = ?, unit = ?, strength = ?, what = ?, morning = ?, evening = ?, updated_at = ? WHERE id = ?')
      .run(item.kind, item.name, item.unit, item.strength, item.what, item.morning, item.evening, now(), id);
    record('petcare.item.change', id, { fields: Object.keys(body).sort() });
  }).immediate();
}

/** Off the list; its row stays so that what was given on past days keeps its name. */
function removeItem(db: DB, petId: string, id: string, record: CareAudit): void {
  db.transaction(() => {
    if (!db.query('UPDATE petcare_items SET removed_at = ? WHERE id = ? AND pet_id = ? AND removed_at IS NULL').run(now(), id, petId).changes) throw notFound('that is not on the list');
    record('petcare.item.remove', id, {});
  }).immediate();
}

export type Giver = { user: string | null; guest: boolean };

/**
 * He got these. No list = everything still to give then. Something already marked stays as it was, with who gave it,
 * and is not written again: `new` is how many were.
 */
export function give(db: DB, petId: string, slot: Slot, only: readonly string[] | null, by: Giver, record: CareAudit, at = Date.now()): { new: number } {
  const wrote = db.transaction(() => {
    planOf(db, petId);
    const day = dayOf(at, tz());
    const items = itemsOf(db, petId);
    const left = leftToGive(items, givenOn(db, petId, day), slot);
    if (only) for (const id of only) if (!items.some((i) => i.id === id && i[slot] !== null)) throw badRequest('that is not on the list then');
    const these = only ? left.filter((i) => only.includes(i.id)) : left;
    for (const i of these) {
      // What came out of the bottle is kept with the dose, so an undo puts back exactly that.
      const took = i.stock === null ? null : Math.min(i.stock, i[slot]!);
      if (took) db.query('UPDATE petcare_items SET stock = stock - ? WHERE id = ?').run(took, i.id);
      db.query('INSERT INTO petcare_given (pet_id, day, slot, item_id, by_user, guest, at, took) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(petId, day, slot, i.id, by.guest ? null : by.user, by.guest ? 1 : 0, new Date(at).toISOString(), took);
    }
    if (these.length) record('petcare.given', petId, { slot, items: these.length, guest: by.guest, user: by.guest ? null : by.user });
    return these.length;
  }).immediate();
  if (wrote) kickAlerts(db, by.guest ? { petId, slot } : undefined);
  return { new: wrote };
}

/** Not right: today's marks for that time come off. */
function undo(db: DB, petId: string, slot: Slot, record: CareAudit): void {
  db.transaction(() => {
    planOf(db, petId);
    db.query(`UPDATE petcare_items SET stock = stock + (SELECT g.took FROM petcare_given g WHERE g.item_id = petcare_items.id AND g.pet_id = ?1 AND g.day = ?2 AND g.slot = ?3)
      WHERE stock IS NOT NULL AND id IN (SELECT item_id FROM petcare_given WHERE pet_id = ?1 AND day = ?2 AND slot = ?3 AND took IS NOT NULL)`).run(petId, dayOf(Date.now(), tz()), slot);
    const gone = db.query('DELETE FROM petcare_given WHERE pet_id = ? AND day = ? AND slot = ?').run(petId, dayOf(Date.now(), tz()), slot).changes;
    record('petcare.undo', petId, { slot, items: gone });
  }).immediate();
}

/** A new bottle ({ add }), the count put right ({ set }), or no longer counted ({ set: null }). */
export function restock(db: DB, petId: string, id: string, body: Record<string, unknown>, record: CareAudit): void {
  const adding = 'add' in body;
  const n = adding ? body.add : body.set;
  if (!(n === null && !adding) && (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 5000)) throw badRequest('how many is a number up to 5000');
  db.transaction(() => {
    const item = itemsOf(db, petId).find((i) => i.id === id);
    if (!item) throw notFound('that is not on the list');
    const stock = n === null ? null : Math.round(((adding ? item.stock ?? 0 : 0) + (n as number)) * 100) / 100;
    db.query('UPDATE petcare_items SET stock = ?, refill_at = NULL, low_told = NULL, updated_at = ? WHERE id = ?').run(stock, now(), id);
    record('petcare.stock', id, { [adding ? 'add' : 'set']: n });
  }).immediate();
}

/** The refill goes on the house's To Do, once per bottle. */
function refillToDo(db: DB, petId: string, id: string, by: string | null, record: CareAudit): void {
  db.transaction(() => {
    const plan = planOf(db, petId);
    const item = itemsOf(db, petId).find((i) => i.id === id);
    if (!item) throw notFound('that is not on the list');
    if (item.refill_at) return;
    db.query('UPDATE petcare_items SET refill_at = ? WHERE id = ?').run(now(), id);
    record('petcare.refill', id, {});
    addTodo(db, by, { text: `Refill ${plan.name}'s ${item.name}` }, record);
  }).immediate();
}

function idList(value: unknown): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || !value.length || value.length > 40 || value.some((v) => typeof v !== 'string')) throw badRequest('say which he got');
  return value as string[];
}

// ── the wall ─────────────────────────────────────────────────────────────────

const WALL_PATH = /^\/pets\/([A-Za-z0-9_-]{1,80})\/(given|undo|snooze|refill)$/;

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/state') return json(state(ctx.db));
  const match = WALL_PATH.exec(ctx.subPath);
  if (ctx.method !== 'POST' || !match) return null;
  if (!inNets(ctx.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1')) throw notFound();
  const record: CareAudit = (action, id, meta) => audit(ctx.db, PANEL_ACTOR, action, id, meta);
  const b = object(await ctx.body());
  if (match[2] === 'refill') {
    refillToDo(ctx.db, match[1]!, words(b.item, 80, 'which one', true), null, record);
    return json(state(ctx.db));
  }
  const slot = slotOf(b.slot);
  if (match[2] === 'given') {
    // On the wall nobody is signed in, so a name (or Guest) is always tapped.
    const guest = b.guest === true;
    const user = guest ? null : people(ctx.db).find((p) => p.id === b.user_id)?.id;
    if (!guest && !user) throw badRequest('tap who gave them');
    give(ctx.db, match[1]!, slot, idList(b.items), { user: user ?? null, guest }, record);
  } else if (match[2] === 'undo') undo(ctx.db, match[1]!, slot, record);
  else snooze(ctx.db, planOf(ctx.db, match[1]!).id, slot, record);
  return json(state(ctx.db));
}

// ── export / restore ─────────────────────────────────────────────────────────

const PLAN_FILE = 'petcare/plan.json';
const GIVEN_FILE = 'petcare/given.json';

function exportCare(db: DB): ExportFile[] {
  const plan = {
    plans: db.query('SELECT pet_id, morning, evening, alerts, home_url, warn_days FROM petcare_plans ORDER BY pet_id').all(),
    items: db.query('SELECT id, pet_id, kind, name, unit, strength, what, morning, evening, sort, created_at, updated_at, removed_at, stock, refill_at, low_told FROM petcare_items ORDER BY pet_id, sort, id').all(),
    photos: db.query('SELECT pet_id, photo_id, pick FROM petcare_photos ORDER BY pet_id, photo_id').all(),
    phones: db.query(
      // guests: export/restore/migration: people by name, as every module's export names them
      'SELECT p.phone, u.name AS person, p.alerts FROM petcare_phones p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.phone').all(),
  };
  const given = db.query(
    // guests: export/restore/migration: people by name, as every module's export names them
    `SELECT g.pet_id, g.day, g.slot, g.item_id, u.name AS person, g.guest, g.at, g.took FROM petcare_given g LEFT JOIN users u ON u.id = g.by_user
      ORDER BY g.day, g.slot, g.pet_id, g.item_id`).all();
  if (!plan.plans.length && !plan.items.length && !given.length && !plan.phones.length && !plan.photos.length) return [];
  const lines = ['# Meals and medicines', ''];
  for (const p of plans(db)) {
    lines.push(`## ${p.name}`, '');
    for (const slot of SLOTS) {
      lines.push(`### ${slot === 'morning' ? 'Morning' : 'Evening'} (${p[slot]})`, '');
      for (const i of itemsOf(db, p.id)) if (i[slot] !== null) lines.push(`- ${i.name}: ${i[slot]} ${i.unit}${i.strength ? ` (${i.strength})` : ''}`);
      lines.push('');
    }
  }
  return [
    { path: 'petcare/plan.md', content: lines.join('\n') },
    { path: PLAN_FILE, content: `${JSON.stringify(plan, null, 2)}\n` },
    { path: GIVEN_FILE, content: `${JSON.stringify(given, null, 2)}\n` },
  ];
}

function restoreCare(db: DB, files: readonly ExportFile[], who: RestorePeople): void {
  const text = fileText(files, PLAN_FILE);
  if (text === undefined) return;
  const plan = JSON.parse(text) as Record<'plans' | 'items' | 'photos' | 'phones', Record<string, unknown>[]>;
  const given = JSON.parse(fileText(files, GIVEN_FILE) ?? '[]') as Record<string, unknown>[];
  const bad = (what: string) => new Error(`${PLAN_FILE}: ${what} is malformed`);
  for (const key of ['plans', 'items', 'photos', 'phones'] as const) if (!Array.isArray(plan?.[key])) throw bad(key);
  if (!Array.isArray(given)) throw new Error(`${GIVEN_FILE} must hold a list`);
  db.transaction(() => {
    for (const p of plan.plans) {
      if (!(exactKeys(p, ['alerts', 'evening', 'home_url', 'morning', 'pet_id', 'warn_days']) || exactKeys(p, ['alerts', 'evening', 'home_url', 'morning', 'pet_id'])) || typeof p.pet_id !== 'string') throw bad('a plan');
      db.query('INSERT INTO petcare_plans (pet_id, morning, evening, alerts, home_url, warn_days) VALUES (?, ?, ?, ?, ?, ?)')
        .run(p.pet_id, clock(p.morning), clock(p.evening), p.alerts ? 1 : 0, homeUrl(p.home_url), warnDays(p.warn_days ?? 7));
    }
    for (const i of plan.items) {
      if (typeof i.id !== 'string' || typeof i.pet_id !== 'string' || typeof i.sort !== 'number' || !validIso(i.created_at) || !validIso(i.updated_at)
        || (i.removed_at !== null && !validIso(i.removed_at))) throw bad('an item');
      const c = cleanItem(i);
      db.query(`INSERT INTO petcare_items (id, pet_id, kind, name, unit, strength, what, morning, evening, sort, created_at, updated_at, removed_at, stock, refill_at, low_told)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(i.id, i.pet_id, c.kind, c.name, c.unit, c.strength, c.what, c.morning, c.evening, i.sort, i.created_at as string, i.updated_at as string, i.removed_at as string | null,
          typeof i.stock === 'number' && i.stock >= 0 ? i.stock : null, validIso(i.refill_at) ? i.refill_at as string : null, typeof i.low_told === 'string' ? i.low_told : null);
    }
    for (const p of plan.photos) {
      if (typeof p.pet_id !== 'string' || typeof p.photo_id !== 'string') throw bad('a photo');
      db.query('INSERT INTO petcare_photos (pet_id, photo_id, pick) VALUES (?, ?, ?)').run(p.pet_id, p.photo_id, p.pick ? 1 : 0);
    }
    for (const p of plan.phones) {
      if (typeof p.phone !== 'string') throw bad('a phone');
      db.query('INSERT INTO petcare_phones (phone, user_id, alerts) VALUES (?, ?, ?)').run(p.phone, remapUser(who, p.person, `${PLAN_FILE}: a phone is malformed`), p.alerts ? 1 : 0);
    }
    for (const [n, g] of given.entries()) {
      const malformed = `${GIVEN_FILE} row ${n} is malformed`;
      if (typeof g.pet_id !== 'string' || typeof g.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(g.day) || typeof g.item_id !== 'string' || !validIso(g.at)) throw new Error(malformed);
      db.query('INSERT INTO petcare_given (pet_id, day, slot, item_id, by_user, guest, at, took) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(g.pet_id, g.day, slotOf(g.slot), g.item_id, remapUser(who, g.person, malformed), g.guest ? 1 : 0, g.at as string, typeof g.took === 'number' ? g.took : null);
    }
  }).immediate();
}

function warnDays(value: unknown): number {
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 60) throw badRequest('a warning is 1 to 60 days ahead');
  return value as number;
}

/** The Déise's own address, which an alert opens when it is tapped. */
export function homeUrl(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^https?:\/\/[A-Za-z0-9.-]{1,120}(:\d{1,5})?$/.test(value)) throw badRequest('an address like http://10.0.0.5:7780');
  return value;
}

const personOf = (ctx: Ctx): string | null => (ctx.actor.kind === 'user' ? ctx.actor.user.id : null);

export const petcare: BurrowModule = {
  id: 'petcare',
  title: 'Whiskey',
  nav: { label: 'Whiskey', glyph: '🐕', href: '/petcare', order: 48 },
  migrations: [{
    name: 'petcare/001_petcare.sql',
    sql: `CREATE TABLE petcare_plans (
            pet_id TEXT PRIMARY KEY, morning TEXT NOT NULL DEFAULT '06:30', evening TEXT NOT NULL DEFAULT '18:30',
            alerts INTEGER NOT NULL DEFAULT 1 CHECK (alerts IN (0, 1)), home_url TEXT
          );
          CREATE TABLE petcare_items (
            id TEXT PRIMARY KEY, pet_id TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('food', 'med')), name TEXT NOT NULL, unit TEXT NOT NULL,
            strength TEXT NOT NULL DEFAULT '', what TEXT NOT NULL DEFAULT '', morning REAL CHECK (morning > 0), evening REAL CHECK (evening > 0),
            sort INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, removed_at TEXT,
            CHECK (morning IS NOT NULL OR evening IS NOT NULL)
          );
          CREATE TABLE petcare_given (
            pet_id TEXT NOT NULL, day TEXT NOT NULL, slot TEXT NOT NULL CHECK (slot IN ('morning', 'evening')), item_id TEXT NOT NULL,
            by_user TEXT REFERENCES users(id), guest INTEGER NOT NULL DEFAULT 0 CHECK (guest IN (0, 1)), at TEXT NOT NULL,
            PRIMARY KEY (pet_id, day, slot, item_id)
          );
          CREATE TABLE petcare_photos (pet_id TEXT NOT NULL, photo_id TEXT NOT NULL, pick INTEGER NOT NULL CHECK (pick IN (0, 1)), PRIMARY KEY (pet_id, photo_id));
          CREATE TABLE petcare_phones (phone TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id), alerts INTEGER NOT NULL DEFAULT 1 CHECK (alerts IN (0, 1)));
          CREATE TABLE petcare_alerts (
            pet_id TEXT NOT NULL, day TEXT NOT NULL, slot TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0, next_at INTEGER, snoozed_until INTEGER,
            PRIMARY KEY (pet_id, day, slot)
          );
          CREATE TABLE petcare_buttons (code TEXT PRIMARY KEY, phone TEXT NOT NULL, pet_id TEXT NOT NULL, day TEXT NOT NULL, slot TEXT NOT NULL);
          CREATE TABLE petcare_scan (photo_id TEXT PRIMARY KEY, score REAL NOT NULL, x INTEGER, y INTEGER);`,
  }, {
    // Dec 30, later: how many are left in each bottle.
    name: 'petcare/002_supply.sql',
    sql: `ALTER TABLE petcare_items ADD COLUMN stock REAL CHECK (stock >= 0);
          ALTER TABLE petcare_items ADD COLUMN refill_at TEXT;
          ALTER TABLE petcare_items ADD COLUMN low_told TEXT;
          ALTER TABLE petcare_given ADD COLUMN took REAL;
          ALTER TABLE petcare_plans ADD COLUMN warn_days INTEGER NOT NULL DEFAULT 7;`,
  }],
  routes: [
    { method: 'GET', path: '/', scope: 'petcare:read', handler: (ctx) => state(ctx.db) },
    {
      method: 'PATCH', path: '/pets/:id', scope: 'petcare:write',
      handler: async (ctx) => {
        const b = object(await ctx.body<unknown>());
        ctx.db.transaction(() => {
          const was = planOf(ctx.db, ctx.params.id!);
          ctx.db.query('UPDATE petcare_plans SET morning = ?, evening = ?, alerts = ?, home_url = ?, warn_days = ? WHERE pet_id = ?').run(
            'morning' in b ? clock(b.morning) : was.morning, 'evening' in b ? clock(b.evening) : was.evening,
            'alerts' in b ? (b.alerts === true ? 1 : 0) : was.alerts, 'home_url' in b ? homeUrl(b.home_url) : was.home_url,
            'warn_days' in b ? warnDays(b.warn_days) : was.warn_days, was.id);
          audit(ctx.db, ctx.actor, 'petcare.plan.change', was.id, { fields: Object.keys(b).sort() });
        }).immediate();
        return state(ctx.db);
      },
    },
    {
      method: 'POST', path: '/pets/:id/items', scope: 'petcare:write',
      handler: async (ctx) => {
        addItem(ctx.db, ctx.params.id!, object(await ctx.body<unknown>()), (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta));
        return state(ctx.db);
      },
    },
    {
      method: 'PATCH', path: '/pets/:id/items/:item', scope: 'petcare:write',
      handler: async (ctx) => {
        changeItem(ctx.db, ctx.params.id!, ctx.params.item!, object(await ctx.body<unknown>()), (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta));
        return state(ctx.db);
      },
    },
    {
      method: 'POST', path: '/pets/:id/items/:item/stock', scope: 'petcare:write',
      handler: async (ctx) => {
        restock(ctx.db, ctx.params.id!, ctx.params.item!, object(await ctx.body<unknown>()), (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta));
        return state(ctx.db);
      },
    },
    {
      method: 'POST', path: '/pets/:id/refill', scope: 'petcare:write',
      handler: async (ctx) => {
        refillToDo(ctx.db, ctx.params.id!, words(object(await ctx.body<unknown>()).item, 80, 'which one', true), personOf(ctx), (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta));
        return state(ctx.db);
      },
    },
    {
      method: 'DELETE', path: '/pets/:id/items/:item', scope: 'petcare:write',
      handler: (ctx) => {
        removeItem(ctx.db, ctx.params.id!, ctx.params.item!, (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta));
        return state(ctx.db);
      },
    },
    {
      method: 'POST', path: '/pets/:id/given', scope: 'petcare:write',
      handler: async (ctx) => {
        const b = object(await ctx.body<unknown>());
        give(ctx.db, ctx.params.id!, slotOf(b.slot), idList(b.items), { user: personOf(ctx), guest: b.guest === true }, (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta));
        return state(ctx.db);
      },
    },
    {
      method: 'POST', path: '/pets/:id/undo', scope: 'petcare:write',
      handler: async (ctx) => {
        undo(ctx.db, ctx.params.id!, slotOf(object(await ctx.body<unknown>()).slot), (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta));
        return state(ctx.db);
      },
    },
    {
      method: 'POST', path: '/pets/:id/snooze', scope: 'petcare:write',
      handler: async (ctx) => {
        snooze(ctx.db, planOf(ctx.db, ctx.params.id!).id, slotOf(object(await ctx.body<unknown>()).slot), (action, id, meta) => audit(ctx.db, ctx.actor, action, id, meta));
        return state(ctx.db);
      },
    },
    // His photos: what the spotter found, what people took out or put in, and the rest of the album to pick from.
    {
      method: 'GET', path: '/pets/:id/photos', scope: 'petcare:read',
      handler: (ctx) => {
        const plan = planOf(ctx.db, ctx.params.id!);
        const album = icloudIds();
        const his = new Set(photosOf(ctx.db, plan.id, plan.kind).map((p) => p.id));
        const looked = new Set(ctx.db.query<{ photo_id: string }, []>('SELECT photo_id FROM petcare_scan').all().map((r) => r.photo_id));
        return { his: album.filter((id) => his.has(id)), others: album.filter((id) => !his.has(id)), looked: album.filter((id) => looked.has(id)).length, total: album.length };
      },
    },
    {
      method: 'PUT', path: '/pets/:id/photos/:photo', scope: 'petcare:write',
      handler: async (ctx) => {
        const plan = planOf(ctx.db, ctx.params.id!);
        const photo = ctx.params.photo!;
        if (!icloudIds().includes(photo)) throw notFound('that photo is not in the album');
        const his = object(await ctx.body<unknown>()).his === true;
        ctx.db.transaction(() => {
          ctx.db.query('INSERT INTO petcare_photos (pet_id, photo_id, pick) VALUES (?, ?, ?) ON CONFLICT(pet_id, photo_id) DO UPDATE SET pick = excluded.pick').run(plan.id, photo, his ? 1 : 0);
          audit(ctx.db, ctx.actor, his ? 'petcare.photo.add' : 'petcare.photo.remove', plan.id, {});
        }).immediate();
        return { ok: true };
      },
    },
    { method: 'GET', path: '/phones', scope: 'petcare:read', handler: async (ctx) => ({ phones: await phoneList(ctx.db) }) },
    {
      method: 'PUT', path: '/phones/:phone', scope: 'petcare:write',
      handler: async (ctx) => {
        const b = object(await ctx.body<unknown>());
        const user = b.user_id === null || b.user_id === undefined ? null : people(ctx.db).find((p) => p.id === b.user_id)?.id;
        if (user === undefined) throw badRequest('that person is not in the family');
        ctx.db.transaction(() => {
          setPhone(ctx.db, ctx.params.phone!, user, b.alerts !== false);
          audit(ctx.db, ctx.actor, 'petcare.phone', ctx.params.phone!, { user, alerts: b.alerts !== false });
        }).immediate();
        return { phones: await phoneList(ctx.db) };
      },
    },
  ],
  widget: (ctx) => state(ctx.db),
  panel: (ctx) => state(ctx.db),
  panelApi,
  start: (db) => { startAlerts(db); startSpotter(db); },
  exportContent: exportCare,
  restore: restoreCare,
};
