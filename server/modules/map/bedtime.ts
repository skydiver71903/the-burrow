/**
 * THE DÉISE (Erik, 2027-01-01; mockups "Put the house to bed", "Night sky", "Night clock"): from 10 PM the wall's
 * To Do card, and a card on the phone's Today, offer "Put the house to bed". One tap, from either: every light and
 * plug on the map off but the ones kept on (the master bedroom's Night Stands), the Nest down to its night
 * temperature, the Spotify music paused, and a goodnight look at tomorrow. Then it's gone for the night, everywhere,
 * until 6 AM. It never happens by itself. The wall then shows the night sky or the night clock, as the family picked.
 */
import type { DB } from '../../db.ts';
import type { HomeAssistantClient } from '../../ha.ts';
import { badRequest } from '../../lib/http.ts';
import { now as isoNow } from '../../lib/ids.ts';
import { eventsBetween } from '../calendar/view.ts';
import { tz } from '../calendar/time.ts';

export type NightView = 'sky' | 'clock';
export type BedtimeSettings = { start: string; end: string; night_temp: number; keep: string[]; view: NightView };
export type BedtimeLight = { entity_id: string; name: string };
export type BedtimeTomorrow = {
  day: string;
  label: string;
  events: { time: string | null; title: string }[];
  dinner: string | null;
  pets: { name: string; time: string; items: string[] }[];
};
export type BedtimeState = {
  /** Between the start (10 PM) and the end (6 AM). */
  window: boolean;
  /** The evening this night belongs to (the day it started on). */
  night: string;
  /** Who put the house to bed tonight, and when; null until someone has. */
  done: { at: string; by: string } | null;
  lit: BedtimeLight[];
  /** The lights that stay on, by name. */
  kept: string[];
  nest: { entity_id: string; target: number | null; night: number } | null;
  view: NightView;
  settings: BedtimeSettings;
};
export type BedtimeResult = {
  off: number;
  kept: string[];
  nest: { from: number | null; to: number } | null;
  music: string[];
  problems: string[];
  tomorrow: BedtimeTomorrow;
};

export const BEDTIME_MIGRATION = {
  name: 'map/015_deise_bedtime',
  sql: `CREATE TABLE IF NOT EXISTS map_bedtime_settings (
          id         INTEGER PRIMARY KEY CHECK (id = 1),
          start      TEXT NOT NULL DEFAULT '22:00',
          finish     TEXT NOT NULL DEFAULT '06:00',
          night_temp INTEGER NOT NULL DEFAULT 65,
          keep       TEXT,
          view       TEXT NOT NULL DEFAULT 'sky' CHECK (view IN ('sky', 'clock')),
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS map_bedtime_nights (
          night   TEXT PRIMARY KEY,
          done_at TEXT NOT NULL,
          done_by TEXT NOT NULL
        );`,
};

/** Kept on when nobody has said otherwise: a light named for the night stands (Erik, Jan 1). */
const KEEP_BY_NAME = /^night\s*stands?$/i;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function local(at: number): { day: string; minutes: number; weekday: string; label: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'long',
  }).formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute), weekday: parts.weekday!, label: '' };
}
const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
function shift(day: string, by: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

export function bedtimeSettings(db: DB): BedtimeSettings {
  const row = db.query<{ start: string; finish: string; night_temp: number; keep: string | null; view: string }, []>(
    'SELECT start, finish, night_temp, keep, view FROM map_bedtime_settings WHERE id = 1').get();
  let keep: string[] | null = null;
  try { keep = row?.keep ? (JSON.parse(row.keep) as unknown[]).filter((v): v is string => typeof v === 'string') : null; } catch { keep = null; }
  if (!keep) {
    keep = db.query<{ entity_id: string; display_name: string }, []>("SELECT entity_id, display_name FROM map_entities WHERE kind IN ('light', 'switch')").all()
      .filter((r) => KEEP_BY_NAME.test(r.display_name.trim())).map((r) => r.entity_id);
  }
  return { start: row?.start ?? '22:00', end: row?.finish ?? '06:00', night_temp: row?.night_temp ?? 65, keep, view: row?.view === 'clock' ? 'clock' : 'sky' };
}

export function changeBedtimeSettings(db: DB, body: Record<string, unknown>): BedtimeSettings {
  if (Object.keys(body).some((k) => !['start', 'end', 'night_temp', 'keep', 'view'].includes(k))) throw badRequest('That bedtime setting is not available.');
  const was = bedtimeSettings(db);
  const next = { ...was };
  if (body.start !== undefined) { if (typeof body.start !== 'string' || !HHMM.test(body.start)) throw badRequest('start must be HH:MM'); next.start = body.start; }
  if (body.end !== undefined) { if (typeof body.end !== 'string' || !HHMM.test(body.end)) throw badRequest('end must be HH:MM'); next.end = body.end; }
  if (body.night_temp !== undefined) {
    if (!Number.isInteger(body.night_temp) || Number(body.night_temp) < 55 || Number(body.night_temp) > 80) throw badRequest('night_temp must be 55 to 80');
    next.night_temp = Number(body.night_temp);
  }
  if (body.keep !== undefined) {
    if (!Array.isArray(body.keep) || body.keep.length > 20 || body.keep.some((id) => typeof id !== 'string' || !/^(light|switch)\.[a-z0-9_]{1,120}$/.test(id))) throw badRequest('keep must be a list of lights');
    next.keep = [...new Set(body.keep as string[])];
  }
  if (body.view !== undefined) { if (body.view !== 'sky' && body.view !== 'clock') throw badRequest('view must be sky or clock'); next.view = body.view; }
  db.query(`INSERT INTO map_bedtime_settings (id, start, finish, night_temp, keep, view, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET start = excluded.start, finish = excluded.finish, night_temp = excluded.night_temp,
      keep = excluded.keep, view = excluded.view, updated_at = excluded.updated_at`)
    .run(next.start, next.end, next.night_temp, JSON.stringify(next.keep), next.view, isoNow());
  return next;
}

/** The night a moment belongs to, and whether it's inside the bedtime window. */
export function nightOf(at: number, s: BedtimeSettings): { night: string; window: boolean } {
  const l = local(at);
  const start = mins(s.start), end = mins(s.end);
  const late = l.minutes >= start;
  const early = l.minutes < end;
  return { night: early && start > end ? shift(l.day, -1) : l.day, window: start > end ? late || early : late && early };
}

function shown(db: DB): { entity_id: string; display_name: string; kind: string }[] {
  return db.query<{ entity_id: string; display_name: string; kind: string }, []>(
    `SELECT entity_id, display_name, kind FROM map_entities
      WHERE hidden = 0 AND room IS NOT NULL AND floor IS NOT NULL AND x IS NOT NULL AND y IS NOT NULL`).all();
}

function thermostat(db: DB, ha: HomeAssistantClient | null): { entity_id: string; target: number | null } | null {
  const row = shown(db).find((r) => r.entity_id.startsWith('climate.'))
    ?? db.query<{ entity_id: string }, []>("SELECT entity_id FROM map_entities WHERE entity_id LIKE 'climate.%' LIMIT 1").get();
  if (!row || !ha) return null;
  const state = ha.getState(row.entity_id);
  if (!state || ['unavailable', 'unknown', 'off'].includes(state.state)) return null;
  const t = state.attributes.temperature;
  return { entity_id: row.entity_id, target: typeof t === 'number' ? t : null };
}

export function bedtimeState(db: DB, ha: HomeAssistantClient | null, at = Date.now()): BedtimeState {
  const settings = bedtimeSettings(db);
  const { night, window } = nightOf(at, settings);
  const done = db.query<{ done_at: string; done_by: string }, [string]>('SELECT done_at, done_by FROM map_bedtime_nights WHERE night = ?').get(night);
  const keep = new Set(settings.keep);
  const rows = shown(db).filter((r) => r.kind === 'light' || r.kind === 'switch');
  const lit = ha ? rows.filter((r) => !keep.has(r.entity_id) && ha.getState(r.entity_id)?.state === 'on').map((r) => ({ entity_id: r.entity_id, name: r.display_name })) : [];
  const kept = db.query<{ entity_id: string; display_name: string }, []>("SELECT entity_id, display_name FROM map_entities WHERE kind IN ('light', 'switch')").all()
    .filter((r) => keep.has(r.entity_id)).map((r) => r.display_name);
  const nest = thermostat(db, ha);
  return {
    window, night, done: done ? { at: done.done_at, by: done.done_by } : null, lit, kept,
    nest: nest ? { ...nest, night: settings.night_temp } : null, view: settings.view, settings,
  };
}

/** What tomorrow holds, for the goodnight screen: its events, its dinner, and the animals' morning. */
export function tomorrowFor(db: DB, at = Date.now()): BedtimeTomorrow {
  const settings = bedtimeSettings(db);
  const { night } = nightOf(at, settings);
  const day = shift(night, 1);
  const label = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${day}T12:00:00Z`));
  let events: BedtimeTomorrow['events'] = [];
  try {
    events = eventsBetween(db, day, day).filter((e) => e.days.includes(day)).slice(0, 5)
      .map((e) => ({ time: e.all_day ? null : e.start_label, title: e.title.slice(0, 80) }));
  } catch { /* no calendar here */ }
  let dinner: string | null = null;
  try { dinner = db.query<{ dish: string }, [string]>('SELECT dish FROM grocery_dinners WHERE day = ?').get(day)?.dish ?? null; } catch { /* no dinners table */ }
  let pets: BedtimeTomorrow['pets'] = [];
  try {
    pets = db.query<{ pet_id: string; morning: string; name: string }, []>(
      'SELECT p.pet_id, p.morning, d.name FROM petcare_plans p JOIN deise_pets d ON d.id = p.pet_id ORDER BY d.sort, d.name').all()
      .map((p) => ({
        name: p.name,
        time: p.morning,
        items: db.query<{ name: string; unit: string; morning: number | null; kind: string }, [string]>(
          'SELECT name, unit, morning, kind FROM petcare_items WHERE pet_id = ? AND morning IS NOT NULL AND removed_at IS NULL ORDER BY sort, name').all(p.pet_id)
          .map((i) => `${i.morning} ${i.kind === 'food' ? `${i.unit}${i.morning === 1 ? '' : 's'} ${i.name.toLowerCase()}` : i.name}`),
      }))
      .filter((p) => p.items.length);
  } catch { /* no animals' care here */ }
  return { day, label, events, dinner, pets };
}

/**
 * Put the house to bed, once a night. Every light and plug on the map that's on goes off (the kept ones stay), the
 * Nest goes to its night temperature, and Spotify is paused. A second tap the same night does nothing new.
 */
export async function putHouseToBed(db: DB, ha: HomeAssistantClient, actor: string, by: string, at = Date.now()): Promise<BedtimeResult & { state: BedtimeState }> {
  const before = bedtimeState(db, ha, at);
  if (!before.window) throw badRequest('It is not bedtime yet.');
  const problems: string[] = [];
  let off = 0;
  for (const light of before.lit) {
    try {
      const domain = light.entity_id.split('.')[0]!;
      const result = await ha.callService(actor, light.entity_id, domain, 'turn_off', { desiredState: 'off' });
      if (result.ok) off += 1; else problems.push(light.name);
    } catch { problems.push(light.name); }
  }
  let nest: BedtimeResult['nest'] = null;
  if (before.nest && before.nest.target !== null && before.nest.target !== before.nest.night) {
    try {
      await ha.deiseThermostat(before.nest.entity_id, { temperature: before.nest.night });
      nest = { from: before.nest.target, to: before.nest.night };
    } catch { problems.push('the thermostat'); }
  } else if (before.nest) nest = { from: before.nest.target, to: before.nest.night };
  const music: string[] = [];
  for (const player of ha.getStates().filter((s) => /^media_player\.spotify/.test(s.entity_id) && s.state === 'playing')) {
    try {
      const result = await ha.callService(actor, player.entity_id, 'media_player', 'media_pause');
      const source = player.attributes.source;
      if (result.ok) music.push(typeof source === 'string' && source.trim() ? source.trim().slice(0, 40) : 'Spotify');
    } catch { problems.push('the music'); }
  }
  db.query('INSERT OR IGNORE INTO map_bedtime_nights (night, done_at, done_by) VALUES (?, ?, ?)').run(before.night, new Date(at).toISOString(), by.slice(0, 40));
  return { off, kept: before.kept, nest, music, problems, tomorrow: tomorrowFor(db, at), state: bedtimeState(db, ha, at) };
}
