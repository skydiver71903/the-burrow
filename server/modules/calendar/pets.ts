/**
 * THE DÉISE (Erik, 2026-12-12: "He's a huge part of the family… I want him to have a card"): the family's animals,
 * Whiskey and the cats. Family without logins: a card on Family Cards, and with a birthday, "<name>'s birthday"
 * on the calendar every year. A parent adds, changes and removes them (Admin → People & secrets → The animals).
 * Their names live only in the house's own database (and its export), never in the public code.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit } from '../../audit.ts';
import { actorPerson, isAdmin, keeperPerson } from '../../actor.ts';
import type { DB, Migration } from '../../db.ts';
import { badRequest, forbidden, notFound } from '../../lib/http.ts';
import { rid } from '../../lib/ids.ts';
import { fileText } from '../../lib/restore.ts';
import type { TextNormalization } from '../../lib/text.ts';
import type { ExportFile, RestorePeople, Route } from '../../module.ts';

const now = () => new Date().toISOString();

export const READY: boolean = true;

export const MIGRATIONS: Migration[] = [
  { name: 'calendar/091_deise_pets.sql', sql: readFileSync(join(import.meta.dir, '090_deise_pets.sql'), 'utf8') },
  { name: 'calendar/092_deise_portraits.sql', sql: readFileSync(join(import.meta.dir, '092_deise_portraits.sql'), 'utf8') },
];

const FILE = 'calendar/pets.json';
export const FILES: readonly string[] = [FILE];
const KINDS = ['dog', 'cat', 'other'] as const;
const PRONOUNS = ['he', 'she'] as const;

export type Pet = { id: string; name: string; kind: (typeof KINDS)[number]; pronoun: (typeof PRONOUNS)[number]; birthday: string | null; sort: number; photo: string | null };

export function listPets(db: DB): Pet[] {
  return db.query<Pet, []>('SELECT id, name, kind, pronoun, birthday, sort, photo FROM deise_pets ORDER BY sort, name').all();
}

/** Each person's family-card photo: user id → media id. */
export function listPortraits(db: DB): Record<string, string> {
  return Object.fromEntries(db.query<{ user_id: string; media_id: string }, []>('SELECT user_id, media_id FROM deise_portraits').all().map((r) => [r.user_id, r.media_id]));
}

function photoOf(db: DB, value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw badRequest('photo must be a picture id');
  const row = db.query<{ kind: string }, [string]>('SELECT kind FROM media WHERE id = ?').get(value);
  if (!row) throw badRequest('that picture is not in the house');
  if (row.kind !== 'image') throw badRequest('a family card photo must be a picture');
  return value;
}

function cleanName(v: unknown): string {
  if (typeof v !== 'string') throw badRequest('Give the animal a name.');
  const name = v.replace(/\s+/g, ' ').trim();
  if (!name || name.length > 40) throw badRequest('A name of 1 to 40 letters.');
  return name;
}
function cleanBirthday(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw badRequest('A birthday as YYYY-MM-DD, or none.');
  const d = new Date(`${v}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw badRequest('That day does not exist.');
  return v;
}
function oneOf<T extends string>(v: unknown, list: readonly T[], what: string): T {
  if (typeof v === 'string' && (list as readonly string[]).includes(v)) return v as T;
  throw badRequest(`${what}: one of ${list.join(', ')}.`);
}

export const ROUTES: Route[] = [
  // Everyone signed in sees the animals (Family Cards); only a parent changes them.
  { method: 'GET', path: '/pets', scope: 'calendar:read', handler: (ctx) => ({ pets: listPets(ctx.db) }) },
  {
    method: 'POST', path: '/pets', scope: 'calendar:write', admin: true,
    handler: async (ctx) => {
      keeperPerson(ctx.db, ctx.actor);
      const b = (await ctx.body<Record<string, unknown>>()) ?? {};
      const pet = {
        id: rid('pet'), name: cleanName(b.name), kind: oneOf(b.kind, KINDS, 'Kind'), pronoun: oneOf(b.pronoun, PRONOUNS, 'He or she'),
        birthday: cleanBirthday(b.birthday),
      };
      ctx.db.transaction(() => {
        const sort = (ctx.db.query<{ n: number | null }, []>('SELECT MAX(sort) AS n FROM deise_pets').get()?.n ?? 90) + 10;
        ctx.db.query('INSERT INTO deise_pets (id, name, kind, pronoun, birthday, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(pet.id, pet.name, pet.kind, pet.pronoun, pet.birthday, sort, now());
        audit(ctx.db, ctx.actor, 'family.pet.add', pet.id, { kind: pet.kind });
      }).immediate();
      return { pets: listPets(ctx.db) };
    },
  },
  {
    method: 'PATCH', path: '/pets/:id', scope: 'calendar:write', admin: true,
    handler: async (ctx) => {
      keeperPerson(ctx.db, ctx.actor);
      const id = ctx.params.id ?? '';
      const b = (await ctx.body<Record<string, unknown>>()) ?? {};
      ctx.db.transaction(() => {
        const was = ctx.db.query<Pet, [string]>('SELECT id, name, kind, pronoun, birthday, sort, photo FROM deise_pets WHERE id = ?').get(id);
        if (!was) throw notFound('No animal with that id.');
        const next = {
          name: 'name' in b ? cleanName(b.name) : was.name,
          kind: 'kind' in b ? oneOf(b.kind, KINDS, 'Kind') : was.kind,
          pronoun: 'pronoun' in b ? oneOf(b.pronoun, PRONOUNS, 'He or she') : was.pronoun,
          birthday: 'birthday' in b ? cleanBirthday(b.birthday) : was.birthday,
          photo: 'photo' in b ? photoOf(ctx.db, b.photo) : was.photo,
        };
        ctx.db.query('UPDATE deise_pets SET name = ?, kind = ?, pronoun = ?, birthday = ?, photo = ? WHERE id = ?').run(next.name, next.kind, next.pronoun, next.birthday, next.photo, id);
        audit(ctx.db, ctx.actor, 'family.pet.change', id, { fields: Object.keys(b).filter((k) => ['name', 'kind', 'pronoun', 'birthday', 'photo'].includes(k)) });
      }).immediate();
      return { pets: listPets(ctx.db) };
    },
  },
  {
    method: 'DELETE', path: '/pets/:id', scope: 'calendar:write', admin: true,
    handler: (ctx) => {
      keeperPerson(ctx.db, ctx.actor);
      ctx.db.transaction(() => {
        if (!ctx.db.query('DELETE FROM deise_pets WHERE id = ?').run(ctx.params.id ?? '').changes) throw notFound('No animal with that id.');
        audit(ctx.db, ctx.actor, 'family.pet.remove', ctx.params.id ?? null, {});
      }).immediate();
      return { pets: listPets(ctx.db) };
    },
  },
  // A person's family-card photo: a parent sets anyone's, everyone their own.
  { method: 'GET', path: '/portraits', scope: 'calendar:read', handler: (ctx) => ({ portraits: listPortraits(ctx.db) }) },
  {
    method: 'PUT', path: '/portraits/:userId', scope: 'calendar:write',
    handler: async (ctx) => {
      const userId = ctx.params.userId ?? '';
      if (!isAdmin(ctx.actor) && actorPerson(ctx.actor) !== userId) throw forbidden('a parent sets the others\' photos');
      const b = (await ctx.body<Record<string, unknown>>()) ?? {};
      const media = photoOf(ctx.db, b.photo);
      ctx.db.transaction(() => {
        if (!ctx.db.query<{ id: string }, [string]>('SELECT id FROM users WHERE id = ?').get(userId)) throw notFound('No one with that id.');
        if (media) ctx.db.query('INSERT INTO deise_portraits (user_id, media_id, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET media_id = excluded.media_id, updated_at = excluded.updated_at').run(userId, media, now());
        else ctx.db.query('DELETE FROM deise_portraits WHERE user_id = ?').run(userId);
        audit(ctx.db, ctx.actor, media ? 'family.portrait.set' : 'family.portrait.remove', userId, {});
      }).immediate();
      return { portraits: listPortraits(ctx.db) };
    },
  },
];

export function exportPets(db: DB, _text?: TextNormalization): ExportFile[] {
  const pets = listPets(db);
  // A person's photo goes by username, so a restore into a new house finds the same person.
  const portraits = db.query<{ username: string | null; media: string }, []>(
    'SELECT u.username AS username, p.media_id AS media FROM deise_portraits p JOIN users u ON u.id = p.user_id ORDER BY u.username',
  ).all().filter((r) => r.username);
  if (!pets.length && !portraits.length) return [];
  return [{ path: FILE, content: `${JSON.stringify(portraits.length ? { pets, portraits } : { pets }, null, 2)}\n` }];
}


export function restorePets(db: DB, files: readonly ExportFile[], people: RestorePeople, _text: TextNormalization): void {
  const content = fileText(files, FILE);
  if (content === undefined) return;
  let parsed: unknown;
  try { parsed = JSON.parse(content); }
  catch { throw new Error(`${FILE} must contain valid JSON`); }
  const pets = (parsed as { pets?: unknown })?.pets;
  if (!Array.isArray(pets)) throw new Error(`${FILE} must hold { pets }`);
  for (const raw of pets) {
    const p = raw as Record<string, unknown>;
    if (typeof p.id !== 'string' || typeof p.sort !== 'number') throw new Error(`${FILE}: every animal needs an id and a sort`);
    const photo = typeof p.photo === 'string' && /^[0-9a-f]{64}$/.test(p.photo) ? p.photo : null;
    db.query('INSERT INTO deise_pets (id, name, kind, pronoun, birthday, sort, photo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(p.id, cleanName(p.name), oneOf(p.kind, KINDS, 'Kind'), oneOf(p.pronoun, PRONOUNS, 'He or she'), cleanBirthday(p.birthday), p.sort, photo, now());
  }
  const portraits = (parsed as { portraits?: unknown })?.portraits;
  if (portraits === undefined) return;
  if (!Array.isArray(portraits)) throw new Error(`${FILE}: portraits must be a list`);
  for (const raw of portraits) {
    const r = raw as Record<string, unknown>;
    const userId = people.byUsername(r.username);
    if (!userId || typeof r.media !== 'string' || !/^[0-9a-f]{64}$/.test(r.media)) throw new Error(`${FILE}: each portrait needs a known username and a picture id`);
    db.query('INSERT INTO deise_portraits (user_id, media_id, updated_at) VALUES (?, ?, ?)').run(userId, r.media, now());
  }
}
