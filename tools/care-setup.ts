#!/usr/bin/env bun
/**
 * THE DÉISE (Dec 30): put an animal's meals and medicines in, once.
 *   bun run care-setup '<json>'
 * The JSON is { "name", "pronoun"?, "kind"?, "birthday"?, "url"?, "items": [{ "kind", "name", "unit", "strength", "what",
 * "morning", "evening" }] }. The animal is found by name, or added. If it already has a list, nothing is changed.
 */
import type { Actor } from '../server/auth.ts';
import { audit } from '../server/audit.ts';
import { openDb } from '../server/db.ts';
import { now, rid } from '../server/lib/ids.ts';
import { allMigrations } from '../server/modules/index.ts';
import { addItem, homeUrl } from '../server/modules/petcare/index.ts';

const SETUP = { kind: 'agent', id: 'care-setup', name: 'Care setup', scopes: [] } as const satisfies Actor;

export function careSetup(text: string, dbPath?: string): string {
  const b = JSON.parse(text) as Record<string, unknown>;
  if (typeof b.name !== 'string' || !b.name.trim() || !Array.isArray(b.items) || !b.items.length) throw new Error('It needs a name and a list of items.');
  const name = b.name.trim();
  const db = openDb(dbPath, allMigrations());
  try {
    return db.transaction(() => {
      const url = homeUrl(b.url);
      let pet = db.query<{ id: string }, [string]>('SELECT id FROM deise_pets WHERE lower(name) = lower(?)').get(name)?.id;
      const added = !pet;
      if (!pet) {
        pet = rid('pet');
        const sort = (db.query<{ n: number | null }, []>('SELECT MAX(sort) AS n FROM deise_pets').get()?.n ?? 90) + 10;
        const birthday = typeof b.birthday === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.birthday) ? b.birthday : null;
        db.query('INSERT INTO deise_pets (id, name, kind, pronoun, birthday, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(pet, name, b.kind === 'cat' ? 'cat' : 'dog', b.pronoun === 'she' ? 'she' : 'he', birthday, sort, now());
        audit(db, SETUP, 'family.pet.add', pet, {});
      }
      if (db.query('SELECT 1 FROM petcare_items WHERE pet_id = ?').get(pet)) return `${name} already has a list. Nothing was changed; change it on the phone.`;
      db.query('INSERT OR IGNORE INTO petcare_plans (pet_id, home_url) VALUES (?, ?)').run(pet, url);
      for (const item of b.items as Record<string, unknown>[]) addItem(db, pet, item, (action, id, meta) => audit(db, SETUP, action, id, meta));
      return `${name} is set up${added ? ' and added to the animals' : ''}: ${(b.items as { name: string }[]).map((i) => i.name).join(', ')}.`;
    }).immediate();
  } finally { db.close(); }
}

if (import.meta.main) {
  const text = process.argv[2];
  if (!text) { console.error("Usage: bun run care-setup '<json>'"); process.exit(1); }
  console.log(careSetup(text));
}
