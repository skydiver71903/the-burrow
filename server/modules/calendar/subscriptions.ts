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
 *                              games), and everything else on the arena's own
 *                              events list at pplcenter.com (no key needed;
 *                              Erik, 2026-12-12: "the arena schedule is crazy")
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
import { instantOf, shiftDay, tz } from './time.ts';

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
  /** Every event on pplcenter.com's own events list (default on). */
  pplWebsite?: boolean;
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
    return { calendars, seatgeekClientId: key.includes('PASTE') ? '' : key, yankees: raw.yankees !== false, pplWebsite: raw.pplWebsite !== false };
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
    || (id === 'ppl' && (config.pplWebsite !== false || !!config.seatgeekClientId)));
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
// Not events to go to: parking, suites and the like. ("Tour" alone is a concert's name: only stadium tours go.)
const VENUE_SKIP = /parking|suite|premium|stadium tour|ballpark tour|membership|gift card|upgrade/i;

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


// ---------------------------------------------------------------- PPL Center's own website

const PPL_SITE = 'https://www.pplcenter.com';
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const decode = (text: string) => text
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/\s+/g, ' ').trim();
const two = (n: number) => String(n).padStart(2, '0');

/**
 * The days an event's date line names: "Saturday | Dec. 12th , 2026", "Jan. 8th - 9th , 2027",
 * "Dec. 30th - Jan. 2nd , 2027". First and last day (YYYY-MM-DD), or null.
 */
export function pplDays(line: string): { first: string; last: string } | null {
  const text = decode(line).replace(/^[A-Za-z]+\s*\|\s*/, '');
  const year = Number(/(\d{4})\s*$/.exec(text)?.[1]);
  if (!year) return null;
  const parts = [...text.replace(/,?\s*\d{4}\s*$/, '').matchAll(/(?:([A-Za-z]{3})[a-z]*\.?\s*)?(\d{1,2})(?:st|nd|rd|th)?/g)]
    .filter((m) => Number(m[2]) >= 1 && Number(m[2]) <= 31);
  if (!parts.length) return null;
  const firstMonth = MONTHS[(parts[0]![1] ?? '').toLowerCase()];
  if (!firstMonth) return null;
  const lastPart = parts[parts.length - 1]!;
  const lastMonth = MONTHS[(lastPart[1] ?? '').toLowerCase()] ?? firstMonth;
  // The year printed is the last day's; a range over New Year starts the year before.
  const firstYear = lastMonth < firstMonth ? year - 1 : year;
  return {
    first: `${firstYear}-${two(firstMonth)}-${two(Number(parts[0]![2]))}`,
    last: `${year}-${two(lastMonth)}-${two(Number(lastPart[2]))}`,
  };
}

/**
 * One page of pplcenter.com's events list (the page itself, or a "Load More" answer) as calendar
 * instances. Exported for the test. `skip` drops what comes from elsewhere (the Phantoms' own feed).
 */
export function pplCenterFrom(html: string, zone: string, skip?: RegExp): IcsInstance[] {
  const out: IcsInstance[] = [];
  const blocks = html.split(/<div class="m-eventItem\b/).slice(1);
  for (const block of blocks) {
    const title = decode(/m-eventItem__title[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/.exec(block)?.[1] ?? '');
    const slug = /\/events\/detail\/([a-z0-9-]+)/i.exec(block)?.[1];
    const dateLine = /m-eventItem__date[^>]*>([\s\S]*?)<\/div>/.exec(block)?.[1];
    if (!title || !slug || !dateLine || VENUE_SKIP.test(title) || (skip && skip.test(title))) continue;
    if (/cancel+ed|postponed/i.test(title)) continue;
    const days = pplDays(dateLine);
    if (!days) continue;
    const time = /m-eventItem__start">\s*(\d{1,2}):(\d{2})\s*([AP])M/i.exec(block);
    const key = `ppl-site-${slug}`;
    if (time && days.first === days.last) {
      let hour = Number(time[1]) % 12;
      if (time[3]!.toUpperCase() === 'P') hour += 12;
      const at = instantOf(days.first, `${two(hour)}:${time[2]}:00`, zone);
      out.push({ key, title, location: 'PPL Center', allDay: false, startAt: at, endAt: at + 3 * 3_600_000, startDate: null, endDate: null });
    } else {
      out.push({ key, title, location: 'PPL Center', allDay: true, startAt: null, endAt: null, startDate: days.first, endDate: shiftDay(days.last, 1) });
    }
  }
  return out;
}

/** The whole events list: the page, then "Load More" twelve at a time until it runs out. */
async function readPplCenterSite(zone: string, skip?: RegExp): Promise<IcsInstance[]> {
  const headers = {
    'user-agent': 'Mozilla/5.0 (compatible; TheDeise/1.0; family kitchen wall)',
    accept: 'text/html, application/json, */*;q=0.5',
  };
  const get = async (url: string, ajax = false) => {
    const res = await fetch(url, { headers: ajax ? { ...headers, 'x-requested-with': 'XMLHttpRequest' } : headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: 'follow' });
    if (!res.ok) throw new Error(`answered ${res.status}`);
    return res.text();
  };
  const first = await get(`${PPL_SITE}/events`);
  const out = pplCenterFrom(first, zone, skip);
  if (!out.length) throw new Error('showed no events (its page may have changed)');
  for (let offset = 12; offset <= 12 * 25; offset += 12) {
    await new Promise((r) => setTimeout(r, 400));
    const raw = await get(`${PPL_SITE}/events/events_ajax/${offset}?category=0&venue=0&team=0&exclude=&per_page=12&came_from_page=event-list-page`, true);
    let page = raw;
    try { const parsed = JSON.parse(raw) as unknown; if (typeof parsed === 'string') page = parsed; } catch { /* plain HTML */ }
    const more = pplCenterFrom(page, zone, skip);
    if (!more.length) break;
    out.push(...more);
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
  let pplSiteOk = false;
  if (feed === 'ppl' && config.pplWebsite !== false) {
    try {
      // The Phantoms come from their own schedule feed when it's set: skip the site's copies of their games.
      all.push(...(await readPplCenterSite(zone, (config.calendars.ppl?.length ?? 0) > 0 ? /phantoms/i : undefined)));
      pplSiteOk = true;
    } catch (error) {
      problems.push(`pplcenter.com ${error instanceof Error ? error.message : 'did not answer'}`);
    }
  }
  // With the arena's own list read, SeatGeek would only add the same events twice.
  if (config.seatgeekClientId && (feed === 'yankee' || (feed === 'ppl' && !pplSiteOk))) {
    try {
      // The Yankees and the Phantoms already come from their own schedules; skip SeatGeek's copies.
      all.push(...(feed === 'yankee'
        ? await readSeatGeek(config.seatgeekClientId, 'Yankee Stadium', 'NY', at, config.yankees !== false ? /yankees/i : undefined)
        : await readSeatGeek(config.seatgeekClientId, 'PPL Center', 'PA', at, (config.calendars.ppl?.length ?? 0) > 0 ? /phantoms/i : undefined)));
    } catch (error) {
      problems.push(`SeatGeek ${error instanceof Error ? error.message : 'did not answer'}`);
    }
  }

  const tried = (config.calendars[feed]?.length ?? 0) + (feed === 'yankee' && config.yankees !== false ? 1 : 0)
    + (feed === 'ppl' && config.pplWebsite !== false ? 1 : 0)
    + (config.seatgeekClientId && (feed === 'yankee' || (feed === 'ppl' && !pplSiteOk)) ? 1 : 0);
  if (feed === 'ppl' && config.pplWebsite !== false && !pplSiteOk) {
    // The arena's site didn't answer (or changed): keep the events it gave last time.
    const kept = db.query<{ id: string; title: string; location: string | null; all_day: number; start_at: number | null; end_at: number | null; start_date: string | null; end_date: string | null }, []>(
      "SELECT id, title, location, all_day, start_at, end_at, start_date, end_date FROM deise_cal_events WHERE feed_id = 'ppl' AND id LIKE 'ppl:ppl-site-%'",
    ).all();
    for (const k of kept) all.push({ key: k.id.slice('ppl:'.length), title: k.title, location: k.location, allDay: k.all_day === 1, startAt: k.start_at, endAt: k.end_at, startDate: k.start_date, endDate: k.end_date });
  }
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
