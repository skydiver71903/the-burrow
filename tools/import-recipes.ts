#!/usr/bin/env bun
/**
 * THE DÉISE: load a batch of recipes into the family recipe book.
 *
 *   bun run import-recipes data/recipes-import/batch-1.json
 *
 * The file is a JSON list of recipes, each as the phone's form saves one:
 *   { "title": "Colcannon", "source": "Nana's card", "kinds": ["sides"],
 *     "time_note": "40 min", "serves": "4",
 *     "ingredients": [{ "qty": "2 lb", "item": "floury potatoes" }],
 *     "steps": ["Boil the potatoes until soft.", "..."], "notes": null,
 *     "photo_file": "IMG_1234.jpg" }
 * `photo_file` is optional: a picture of the card, in the same folder as the
 * JSON file, kept with the recipe. Every recipe is checked exactly as the app
 * checks one, before any is written; a recipe whose title is already in the
 * book is skipped (pass --replace to write over it). Safe to run while the
 * app is running. Each recipe written leaves an audit row.
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { audit } from '../server/audit.ts';
import type { Actor } from '../server/auth.ts';
import { defaultDbPath, openDb } from '../server/db.ts';
import { rid, now } from '../server/lib/ids.ts';
import { storeMedia } from '../server/media.ts';
import { allMigrations } from '../server/modules/index.ts';
import { fieldsOf } from '../server/modules/recipes/index.ts';

const IMPORTER = { kind: 'agent', id: 'import-recipes', name: 'Recipe import', scopes: [] } as const satisfies Actor;

export async function importRecipes(file: string, options: { replace?: boolean; dbPath?: string } = {}) {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
  const list = Array.isArray(raw) ? raw : (raw as { recipes?: unknown[] })?.recipes;
  if (!Array.isArray(list)) throw new Error(`${basename(file)} must hold a list of recipes`);
  const db = openDb(options.dbPath ?? defaultDbPath(), allMigrations());
  const folder = dirname(file);
  const report = { added: [] as string[], replaced: [] as string[], skipped: [] as string[] };
  try {
    // Check every recipe first, so one bad entry writes nothing.
    const checked = list.map((entry, n) => {
      if (!entry || typeof entry !== 'object') throw new Error(`recipe ${n + 1} is not a recipe`);
      const { photo_file: photoFile, ...rest } = entry as Record<string, unknown>;
      try {
        const fields = fieldsOf(db, { ...rest, photo: null });
        if (photoFile !== undefined && photoFile !== null && (typeof photoFile !== 'string' || !existsSync(join(folder, photoFile)))) {
          throw new Error(`its photo_file ${String(photoFile)} is not in ${folder}`);
        }
        return { fields, photoFile: typeof photoFile === 'string' ? photoFile : null };
      } catch (error) {
        throw new Error(`recipe ${n + 1} (${String((entry as Record<string, unknown>).title ?? 'no title')}): ${error instanceof Error ? error.message : error}`);
      }
    });
    for (const { fields, photoFile } of checked) {
      let photo: string | null = null;
      if (photoFile) {
        const bytes = readFileSync(join(folder, photoFile));
        photo = (await storeMedia(db, new File([bytes], photoFile), null)).id;
      }
      const existing = db.query<{ id: string }, [string]>('SELECT id FROM recipes WHERE title = ? COLLATE NOCASE LIMIT 1').get(fields.title);
      if (existing && !options.replace) { report.skipped.push(fields.title); continue; }
      const at = now();
      db.transaction(() => {
        if (existing) {
          db.query(`UPDATE recipes SET source = ?, kinds = ?, time_note = ?, serves = ?, ingredients = ?, steps = ?, notes = ?, photo = COALESCE(?, photo), updated_at = ? WHERE id = ?`)
            .run(fields.source, JSON.stringify(fields.kinds), fields.time_note, fields.serves, JSON.stringify(fields.ingredients), JSON.stringify(fields.steps), fields.notes, photo, at, existing.id);
          audit(db, IMPORTER, 'recipes.import.replace', existing.id, { title: fields.title });
        } else {
          const id = rid('rcp');
          db.query(`INSERT INTO recipes (id, title, source, kinds, time_note, serves, ingredients, steps, notes, photo, added_by, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`).run(id, fields.title, fields.source, JSON.stringify(fields.kinds), fields.time_note, fields.serves,
            JSON.stringify(fields.ingredients), JSON.stringify(fields.steps), fields.notes, photo, at, at);
          audit(db, IMPORTER, 'recipes.import.add', id, { title: fields.title });
        }
      }).immediate();
      (existing ? report.replaced : report.added).push(fields.title);
    }
  } finally {
    db.close();
  }
  return report;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) {
    console.error('Usage: bun run import-recipes <file.json> [--replace]');
    process.exit(1);
  }
  try {
    const report = await importRecipes(file, { replace: args.includes('--replace') });
    console.log(`Added ${report.added.length}${report.replaced.length ? `, replaced ${report.replaced.length}` : ''}${report.skipped.length ? `, skipped ${report.skipped.length} already in the book (--replace to write over them)` : ''}.`);
    for (const title of report.added) console.log(`  + ${title}`);
    for (const title of report.replaced) console.log(`  ~ ${title}`);
    for (const title of report.skipped) console.log(`  = ${title}`);
  } catch (error) {
    console.error(`Nothing was added: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}
