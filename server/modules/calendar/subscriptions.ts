/**
 * THE DÉISE: the calendars the family subscribes to, in place of the Google
 * mirror.
 *
 * Six calendars, each with its own colour on every surface:
 *   erik, fionna, max, family  iCloud calendars shared as Public Calendar links
 *   yankee                     every Yankees home game (MLB's free schedule
 *                              data), and with a SeatGeek client ID every
 *                              other event at Yankee Stadium
 *   ppl                        calendar links whose events are at PPL Center
 *                              (the Phantoms' schedule feed keeps only home
 *                              games), and with a SeatGeek client ID PPL
 *                              Center's ticketed events
 *
 * Venue events came from Ticketmaster first; Ticketmaster stopped approving
 * personal developer accounts (Erik, 2026-12-09), so SeatGeek reads them now.
 *
 * The links are private (anyone holding one can read that calendar), so they
 * live in data/calendars.local.json, which git ignores; see
 * data/calendars.example.json. Each calendar is read every READ_EVERY_MS
 * (venues every VENUE_EVERY_MS) and its instances for the window replace the
 * last read's in `deise_cal_events`: a copy, re-read in minutes after a
 * restart, so it is named in NOT_IN_THE_EXPORT.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DB } from '../../db.ts';
import type { CalendarFeed } from './types.ts';
import { readCalendar, type IcsInstance } from './ics.ts';
import { tz } from './time.ts';

export const DEISE_FEED_IDS = ['erik', 'fionna', 'max', 'family', 'yankee', 'ppl'] as const;
export type DeiseFeedId = (typeof DEISE_FEED_IDS)[number];

const LABELS: Record<DeiseFeedId, string> = {
  erik: 'Erik', fionna: 'Fionna', max: 'Max', family: 'Family', yankee: 'Yankee Stadium', ppl: 'PPL Center',
};
/** The family member a person's calendar belongs to, by username. */
const PERSON: Partial<Record<DeiseFeedId, string>> = { erik: 'erik', fionna: 'fionna', max: 'max' };
/** Calendars whose events must be at the venue: a team feed lists away games too. */
const ONLY_AT: Partial<Record<DeiseFeedId, RegExp>> = { ppl: /ppl\s*cent(er|re)/i, yankee: /yankee\s*stadium/i };

export const READ_EVERY_MS = 15 * 60_000;
export const VENUE_EVERY_MS = 6 * 60 * 60_000;
const FETCH_TIMEOUT_MS = 30_000;
const STALE_AFTER_MS = 2 * 60 * 60_000;
const BACK_MS = 35 * 86_400_000;
/** About two years ahead (Erik, 2026-12-04: "a year in advance, but wouldn't mind more"). */
const AHEAD_MS = 2 * 366 * 86_400_000;

export type DeiseCalendarConfig = {
  calendars: Partial<Record<DeiseFeedId, string[]>>;
  /** Free from seatgeek.com/build; with it, Yankee Stadium and PPL Center show every ticketed event. */
  seatgeekClientId?: string;
  /** Yankees home games from MLB's schedule (default on). */
  yankees?: boolean;
};

const CONFIG_PATH = join(import.meta.dir, '../../../data/calendars.local.json');

export function readConfig(path = CONFIG_PATH): DeiseCalendarConfig | null {
  if (!existsSync(path)) return null;
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<DeiseCalendarConfig>;
    const calendars: DeiseCalendarConfig['calendars'] = {};
    for (const id of DEISE_FEED_IDS) {
      const list = raw.calendars?.[id];
      const urls = (Array.isArray(list) ? list : typeof list === 'string' ? [list] : [])
        .filter((u): u is string => typeof u === 'string' && u.trim() !== '' && !u.includes('PASTE'))
        .map((u) => u.trim().replace(/^webcals?:\/\//i, 'https://'));
      if (urls.length) calendars[id] = urls;
    }
    const key = typeof raw.seatgeekClientId === 'string' ? raw.seatgeekClientId.trim() : '';
    return { calendars, seatgeekClientId: key.includes('PASTE') ? '' : key, yankees: raw.yankees !== false };
  } catch (error) {
    console.warn(`[calendars] data/calendars.local.json could not be read: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

/** True once the family has set up their calendars; the Google mirror and the demo calendar step aside. */
export function hasDeiseCalendars(): boolean {
  return readConfig() !== null;
}

/** Which of the six calendars this house shows. */
export function activeFeeds(config: DeiseCalendarConfig | null): DeiseFeedId[] {
  if (!config) return [];
  return DEISE_FEED_IDS.filter((id) =>
    (config.calendars[id]?.length ?? 0) > 0
    || (id === 'yankee' && (config.yankees !== false || !!config.seatgeekClientId))
    || (id === 'ppl' && !!config.seatgeekClientId));
}

// ---------------------------------------------------------------- state

type FeedStatus = { lastOk: number | null; lastTry: number | null; error: string | null };
const status = new Map<DeiseFeedId, FeedStatus>();

export function feedStatuses(db: DB, at = Date.now()): CalendarFeed[] {
  const config = readConfig();
  return activeFeeds(config).map((id) => {
    const s = status.get(id) ?? { lastOk: null, lastTry: null, error: null };
    const username = PERSON[id];
    const person = username
      ? db.query<{ id: string; name: string }, [string]>('SELECT id, name FROM users WHERE username = ? AND disabled_at IS NULL').get(username) ?? null
      : null;
    return {
      id,
      label: LABELS[id],
      person,
      state: s.error && !s.lastOk ? 'disconnected' : 'connected',
      account_email: null,
      last_synced_at: s.lastOk ? new Date(s.lastOk).toISOString() : null,
      last_error: s.error,
      stale: !s.lastOk || at - s.lastOk > STALE_AFTER_MS,
    } satisfies CalendarFeed;
  });
}

// ---------------------------------------------------------------- sources

async function getText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'user-agent': 'TheDeise/1.0 (family kitchen wall)', accept: 'text/calendar, application/json, */*;q=0.5' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return res.text();
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

type MlbGame = {
  gamePk?: number; gameDate?: string; officialDate?: string; venue?: { id?: number; name?: string };
  status?: { detailedState?: string; startTimeTBD?: boolean };
  teams?: { away?: { team?: { name?: string; teamName?: string } }; home?: { team?: { id?: number } } };
};

/** Yankees home games at Yankee Stadium, from MLB's public schedule data. Exported for the test. */
export function yankeesFrom(json: unknown, from: number, to: number): IcsInstance[] {
  const out: IcsInstance[] = [];
  for (const date of (json as { dates?: { games?: MlbGame[] }[] }).dates ?? []) {
    for (const g of date.games ?? []) {
      if (g.teams?.home?.team?.id !== 147) continue;
      if (g.venue?.id !== 3313 && !/yankee stadium/i.test(g.venue?.name ?? '')) continue;
      if (/postponed|cancel/i.test(g.status?.detailedState ?? '')) continue;
      const start = Date.parse(g.gameDate ?? '');
      if (!Number.isFinite(start) || start < from || start > to) continue;
      const away = g.teams?.away?.team;
      const title = `Yankees vs. ${away?.teamName ?? away?.name ?? 'TBA'}`;
      // MLB parks a game whose time is not set yet at 3:33 AM Eastern; show it on its day, time to come.
      if (g.status?.startTimeTBD) {
        const d = /^\d{4}-\d{2}-\d{2}$/.test(g.officialDate ?? '') ? g.officialDate! : new Date(start).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
        const next = new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
        out.push({ key: `mlb-${g.gamePk ?? start}`, title: `${title} (TBA)`, location: 'Yankee Stadium', allDay: true, startAt: null, endAt: null, startDate: d, endDate: next });
        continue;
      }
      out.push({
        key: `mlb-${g.gamePk ?? start}`,
        title,
        location: 'Yankee Stadium',
        allDay: false,
        startAt: start,
        endAt: start + 3 * 3_600_000,
        startDate: null,
        endDate: null,
      });
    }
  }
  return out;
}

async function readYankees(from: number, to: number): Promise<IcsInstance[]> {
  const url = `https://statsapi.mlb.com/api/v1/schedule?sportId=1&teamId=147&startDate=${day(from)}&endDate=${day(to)}&hydrate=team`;
  return yankeesFrom(JSON.parse(await getText(url)), from, to);
}

type SgEvent = {
  id?: number; title?: string; datetime_utc?: string; datetime_local?: string;
  date_tbd?: boolean; time_tbd?: boolean; datetime_tbd?: boolean; status?: string;
};
const VENUE_SKIP = /parking|suite|premium|tour|membership|gift card|upgrade/i;

/** One page of SeatGeek's events at a venue, as calendar instances. Exported for the test. */
export function seatGeekFrom(json: unknown, venue: string, skip?: RegExp): IcsInstance[] {
  const out: IcsInstance[] = [];
  for (const e of (json as { events?: SgEvent[] }).events ?? []) {
    const name = (e.title ?? '').trim();
    if (!name || VENUE_SKIP.test(name) || (skip && skip.test(name))) continue;
    if (/cancel|postpone/i.test(e.status ?? '') || e.date_tbd) continue;
    const key = `sg-${e.id ?? name}`;
    const localDay = /^\d{4}-\d{2}-\d{2}/.test(e.datetime_local ?? '') ? e.datetime_local!.slice(0, 10) : null;
    // No time yet: show it on its day, time to come.
    if ((e.time_tbd || e.datetime_tbd) && localDay) {
      const next = new Date(Date.parse(`${localDay}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      out.push({ key, title: `${name} (TBA)`, location: venue, allDay: true, startAt: null, endAt: null, startDate: localDay, endDate: next });
      continue;
    }
    const utc = e.datetime_utc ?? '';
    const at = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(utc) ? utc : `${utc}Z`);
    if (!Number.isFinite(at)) continue;
    out.push({ key, title: name, location: venue, allDay: false, startAt: at, endAt: at + 3 * 3_600_000, startDate: null, endDate: null });
  }
  return out;
}

async function readSeatGeek(clientId: string, venue: string, state: string, from: number, skip?: RegExp): Promise<IcsInstance[]> {
  const base = 'https://api.seatgeek.com/2';
  const id = encodeURIComponent(clientId);
  const venues = JSON.parse(await getText(`${base}/venues?client_id=${id}&q=${encodeURIComponent(venue)}&state=${state}&per_page=10`)) as {
    venues?: { id?: number; name?: string }[];
  };
  const found = venues.venues?.find((v) => new RegExp(venue, 'i').test(v.name ?? ''));
  if (!found?.id) throw new Error(`SeatGeek has no venue named ${venue}`);
  const out: IcsInstance[] = [];
  const since = new Date(from).toISOString().slice(0, 19);
  for (let page = 1; page <= 3; page++) {
    const json = JSON.parse(await getText(`${base}/events?client_id=${id}&venue.id=${found.id}&per_page=100&page=${page}&sort=datetime_utc.asc&datetime_utc.gte=${since}`)) as {
      events?: SgEvent[]; meta?: { total?: number; per_page?: number };
    };
    out.push(...seatGeekFrom(json, venue, skip));
    const total = json.meta?.total ?? 0;
    if (page * (json.meta?.per_page ?? 100) >= total || !(json.events?.length)) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  return out;
}

// ---------------------------------------------------------------- reading and storing

function store(db: DB, feed: DeiseFeedId, instances: IcsInstance[], at: number): void {
  const now = new Date(at).toISOString();
  const seen = new Set<string>();
  db.transaction(() => {
    db.run('DELETE FROM deise_cal_events WHERE feed_id = ?', [feed]);
    const insert = db.prepare(`INSERT INTO deise_cal_events (id, feed_id, title, location, all_day, start_at, end_at, start_date, end_date, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const i of instances) {
      const id = `${feed}:${i.key}`.slice(0, 400);
      if (seen.has(id)) continue;
      seen.add(id);
      insert.run(id, feed, i.title.slice(0, 300), i.location?.slice(0, 300) ?? null, i.allDay ? 1 : 0, i.startAt, i.endAt, i.startDate, i.endDate, now);
    }
  })();
}

async function readFeed(db: DB, config: DeiseCalendarConfig, feed: DeiseFeedId, at: number): Promise<void> {
  const from = at - BACK_MS;
  const to = at + AHEAD_MS;
  const s: FeedStatus = status.get(feed) ?? { lastOk: null, lastTry: null, error: null };
  s.lastTry = at;
  status.set(feed, s);
  const problems: string[] = [];
  const all: IcsInstance[] = [];
  const zone = tz();

  for (const url of config.calendars[feed] ?? []) {
    try {
      let list = readCalendar(await getText(url), { from, to }, zone);
      const only = ONLY_AT[feed];
      if (only) list = list.filter((i) => only.test(`${i.location ?? ''} ${i.title}`));
      all.push(...list);
    } catch (error) {
      problems.push(`a calendar link ${error instanceof Error ? error.message : 'did not answer'}`);
    }
  }
  if (feed === 'yankee' && config.yankees !== false) {
    try { all.push(...(await readYankees(from, to))); } catch (error) { problems.push(`MLB's schedule ${error instanceof Error ? error.message : 'did not answer'}`); }
  }
  if (config.seatgeekClientId && (feed === 'yankee' || feed === 'ppl')) {
    try {
      // The Yankees and the Phantoms already come from their own schedules; skip SeatGeek's copies.
      all.push(...(feed === 'yankee'
        ? await readSeatGeek(config.seatgeekClientId, 'Yankee Stadium', 'NY', at, config.yankees !== false ? /yankees/i : undefined)
        : await readSeatGeek(config.seatgeekClientId, 'PPL Center', 'PA', at, (config.calendars.ppl?.length ?? 0) > 0 ? /phantoms/i : undefined)));
    } catch (error) {
      problems.push(`SeatGeek ${error instanceof Error ? error.message : 'did not answer'}`);
    }
  }

  const tried = (config.calendars[feed]?.length ?? 0) + (feed === 'yankee' && config.yankees !== false ? 1 : 0) + (config.seatgeekClientId && (feed === 'yankee' || feed === 'ppl') ? 1 : 0);
  if (problems.length < tried || (tried === 0)) {
    // At least one source answered: keep what came, even if another failed.
    store(db, feed, all, at);
    s.lastOk = at;
  }
  s.error = problems.length ? `${LABELS[feed]}: ${problems.join('; ')}` : null;
  if (s.error) console.warn(`[calendars] ${s.error}`);
}

export async function refreshCalendars(db: DB, venues: boolean, at = Date.now()): Promise<void> {
  const config = readConfig();
  if (!config) return;
  const feeds = activeFeeds(config).filter((id) => venues || (id !== 'yankee' && id !== 'ppl'));
  await Promise.all(feeds.map((id) => readFeed(db, config, id, at)));
  // A calendar taken out of the file takes its events with it.
  const keep = activeFeeds(config);
  db.run(`DELETE FROM deise_cal_events WHERE feed_id NOT IN (${keep.map(() => '?').join(',') || "''"})`, keep);
}

export function startDeiseCalendars(db: DB): boolean {
  const config = readConfig();
  if (!config) return false;
  const feeds = activeFeeds(config);
  console.log(`The Déise's calendars: ${feeds.map((id) => LABELS[id]).join(', ') || 'none set yet'}`);
  void refreshCalendars(db, true);
  const people = setInterval(() => void refreshCalendars(db, false), READ_EVERY_MS);
  const venues = setInterval(() => void refreshCalendars(db, true), VENUE_EVERY_MS);
  (people as unknown as { unref?: () => void }).unref?.();
  (venues as unknown as { unref?: () => void }).unref?.();
  return true;
}
