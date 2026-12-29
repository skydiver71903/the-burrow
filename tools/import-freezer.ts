#!/usr/bin/env bun
/**
 * THE DÉISE (Dec 28): load a freezer list into the Freezer.
 *
 *   bun run import-freezer /tmp/freezer-dec28.json
 *
 * The file is a JSON list of things: { "name": "Ground beef", "place": "freezer", "category": "beef", "qty": 5,
 * "unit": "lbs", "note": "" } (place: freezer, fridge or pantry; freezer if left out). `qty` null = not counted. Every entry is checked first, so one bad entry writes nothing. A
 * thing whose name and unit are already in the freezer is skipped, so running it twice changes nothing. Safe to run
 * while the app is running. Each thing written leaves an audit row.
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { audit } from '../server/audit.ts';
import type { Actor } from '../server/auth.ts';
import { defaultDbPath, openDb } from '../server/db.ts';
import { allMigrations } from '../server/modules/index.ts';
import { FREEZER_CATEGORIES, FREEZER_PLACES, normName, putIn } from '../server/modules/freezer/index.ts';

const IMPORTER = { kind: 'agent', id: 'import-freezer', name: 'Freezer import', scopes: [] } as const satisfies Actor;
const SHELVES = new Set<string>(FREEZER_CATEGORIES.map((c) => c.id));
const PLACES = new Set<string>(FREEZER_PLACES.map((p) => p.id));

export function importFreezer(file: string, options: { dbPath?: string } = {}) {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
  if (!Array.isArray(raw)) throw new Error(`${basename(file)} must hold a list of things`);
  const checked = raw.map((entry, n) => {
    const e = entry as Record<string, unknown>;
    if (!e || typeof e !== 'object' || typeof e.name !== 'string' || !e.name.trim()) throw new Error(`entry ${n + 1} has no name`);
    if (typeof e.category !== 'string' || !SHELVES.has(e.category)) throw new Error(`entry ${n + 1} (${e.name}) has no known shelf`);
    if (e.qty !== null && (typeof e.qty !== 'number' || e.qty < 0)) throw new Error(`entry ${n + 1} (${e.name}) has a bad count`);
    if (e.place !== undefined && (typeof e.place !== 'string' || !PLACES.has(e.place))) throw new Error(`entry ${n + 1} (${e.name}) has no known place`);
    return { name: e.name, place: (e.place as string | undefined) ?? 'freezer', category: e.category, qty: e.qty as number | null, unit: typeof e.unit === 'string' ? e.unit : '', note: typeof e.note === 'string' ? e.note : '' };
  });
  const db = openDb(options.dbPath ?? defaultDbPath(), allMigrations());
  const report = { added: [] as string[], skipped: [] as string[] };
  try {
    const key = (name: string, unit: string, where: string) => `${normName(name)}|${unit.toLowerCase()}|${where}`;
    const have = new Set(db.query<{ norm_name: string; unit: string; place: string }, []>('SELECT norm_name, unit, place FROM freezer_items').all().map((r) => `${r.norm_name}|${r.unit.toLowerCase()}|${r.place}`));
    for (const thing of checked) {
      if (have.has(key(thing.name, thing.unit, thing.place))) { report.skipped.push(thing.name); continue; }
      putIn(db, null, thing, (action, id, meta) => audit(db, IMPORTER, action, id, meta));
      have.add(key(thing.name, thing.unit, thing.place));
      report.added.push(thing.name);
    }
  } finally {
    db.close();
  }
  return report;
}

if (import.meta.main) {
  const file = process.argv[2];
  if (!file) { console.error('Usage: bun run import-freezer <file.json>'); process.exit(1); }
  const report = importFreezer(file);
  console.log(`Added ${report.added.length} to the freezer${report.added.length ? `: ${report.added.join(', ')}` : ''}`);
  if (report.skipped.length) console.log(`Already there, skipped ${report.skipped.length}: ${report.skipped.join(', ')}`);
}
