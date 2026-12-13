/**
 * Rows in, contract out.
 *
 * Every surface — `/state`, `/events`, `/today`, the home widget and the wall
 * panel — is built from the four functions here, so the day the family sees on
 * the panel is the same day the phone sees, computed once.
 */

import type { DB } from '../../db.ts';
import { badRequest } from '../../lib/http.ts';
import {
  STALE_AFTER_MS,
  anyStale,
  ensureFeeds,
  forFamily,
  syncedAt,
  viewFeeds,
  familyWorkLabel,
} from './feeds.ts';
import { buildPill } from './pill.ts';
import * as wallEvents from './wall-events.ts';
import { allDayDays, clockLabel, dayOf, shiftDay, startOfDay, timedDays, tz } from './time.ts';
import { demoCalendarEventRecords, demoCalendarFeeds, isCalendarDemo } from '../../demo/index.ts';
import type {
  CalendarDayView,
  CalendarEvent,
  CalendarFeedId,
  CalendarRange,
  CalendarState,
} from './types.ts';

/** Two months either side is the most a range request may ask for. */
export const MAX_RANGE_DAYS = 62;

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

type EventRecord = {
  id: string;
  feed_id: CalendarFeedId;
  title: string;
  location: string | null;
  all_day: number;
  start_at: number | null;
  end_at: number | null;
  start_date: string | null;
  end_date: string | null;
};

const EVENT_COLUMNS =
  'id, feed_id, title, location, all_day, start_at, end_at, start_date, end_date';

/** One stored row as the contract's event, with its local days worked out. */
export function toEvent(row: EventRecord, zone = tz()): CalendarEvent {
  if (row.all_day === 1) {
    const startDate = row.start_date!;
    const endDate = row.end_date!;
    return {
      id: row.id,
      feed: row.feed_id,
      title: row.title,
      location: row.location,
      all_day: true,
      start: null,
      end: null,
      start_date: startDate,
      end_date: endDate,
      days: allDayDays(startDate, endDate),
      start_label: null,
      end_label: null,
    };
  }
  const startAt = row.start_at!;
  const endAt = row.end_at!;
  return {
    id: row.id,
    feed: row.feed_id,
    title: row.title,
    location: row.location,
    all_day: false,
    start: new Date(startAt).toISOString(),
    end: new Date(endAt).toISOString(),
    start_date: null,
    end_date: null,
    days: timedDays(startAt, endAt, zone),
    start_label: clockLabel(startAt, zone),
    end_label: clockLabel(endAt, zone),
  };
}

/** All-day banners first, then by start; ties broken by title then id so the order never wobbles. */
export function sortEvents(events: CalendarEvent[]): CalendarEvent[] {
  return [...events].sort((a, b) => {
    if (a.all_day !== b.all_day) return a.all_day ? -1 : 1;
    const aKey = a.all_day ? a.start_date! : a.start!;
    const bKey = b.all_day ? b.start_date! : b.start!;
    if (aKey !== bKey) return aKey < bKey ? -1 : 1;
    if (a.title !== b.title) return a.title < b.title ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

const BIRTHDAY_FEEDS = new Set(['erik', 'fionna', 'max']);

/**
 * THE DÉISE: the family's birthdays (People & secrets) as all-day events from `from` to `to`.
 * Made on each read, never stored, so a birthday changed in /admin moves at once. A person's
 * own calendar colour when they have one (by username), else the family's. 29 February falls
 * on the 28th in other years. Countdowns read without these: they count birthdays themselves.
 */
export function birthdayRecords(db: DB, from: string, to: string): EventRecord[] {
  const people = [
    ...db.query<{ id: string; name: string; slug: string; birthday: string | null }, []>(
      "SELECT id, name, slug, birthday FROM users WHERE role <> 'guest' AND disabled_at IS NULL AND birthday IS NOT NULL",
    ).all(),
    // THE DÉISE: the family's animals too (Whiskey and the cats), on the family calendar.
    ...db.query<{ id: string; name: string; slug: string; birthday: string | null }, []>(
      "SELECT id, name, 'family' AS slug, birthday FROM deise_pets WHERE birthday IS NOT NULL",
    ).all(),
  ];
  const out: EventRecord[] = [];
  const first = Number(from.slice(0, 4));
  const last = Number(to.slice(0, 4));
  for (const person of people) {
    const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(person.birthday ?? '');
    if (!m) continue;
    for (let year = first; year <= last; year++) {
      const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
      const day = m[1] === '02' && m[2] === '29' && !leap ? `${year}-02-28` : `${year}-${m[1]}-${m[2]}`;
      if (day < from || day > to) continue;
      out.push({
        id: `deise-birthday-${person.id}-${year}`,
        feed_id: (BIRTHDAY_FEEDS.has(person.slug) ? person.slug : 'family') as CalendarFeedId,
        title: `${person.name}'s birthday`, location: null, all_day: 1, start_at: null, end_at: null,
        start_date: day, end_date: shiftDay(day, 1),
      });
    }
  }
  return out;
}

/**
 * THE DÉISE: the eleven US federal holidays, and St. Patrick's Day, (Erik, Dec 13: "major federal holidays? can we add those to the
 * calendar?"), worked out by rule for each year from `from` to `to`, on the family calendar. Made on each
 * read like the birthdays, never stored. Each falls on its real date (the observed weekday off is not added).
 */
export function holidayRecords(from: string, to: string): EventRecord[] {
  const pad = (n: number) => String(n).padStart(2, '0');
  const nth = (year: number, month: number, weekday: number, n: number) => {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return `${year}-${pad(month)}-${pad(1 + ((weekday - first + 7) % 7) + (n - 1) * 7)}`;
  };
  const last = (year: number, month: number, weekday: number) => {
    const end = new Date(Date.UTC(year, month, 0));
    return `${year}-${pad(month)}-${pad(end.getUTCDate() - ((end.getUTCDay() - weekday + 7) % 7))}`;
  };
  const out: EventRecord[] = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year++) {
    const days: [string, string][] = [
      [`${year}-01-01`, "New Year's Day"],
      [nth(year, 1, 1, 3), 'Martin Luther King Jr. Day'],
      [nth(year, 2, 1, 3), "Presidents' Day"],
      [`${year}-03-17`, "St. Patrick's Day"], // not federal, but the best one of them all (Erik, Dec 13)
      [last(year, 5, 1), 'Memorial Day'],
      [`${year}-06-19`, 'Juneteenth'],
      [`${year}-07-04`, 'Independence Day'],
      [nth(year, 9, 1, 1), 'Labor Day'],
      [nth(year, 10, 1, 2), 'Columbus Day'],
      [`${year}-11-11`, 'Veterans Day'],
      [nth(year, 11, 4, 4), 'Thanksgiving'],
      [`${year}-12-25`, 'Christmas Day'],
    ];
    for (const [day, title] of days) {
      if (day < from || day > to) continue;
      out.push({
        id: `deise-holiday-${day}`, feed_id: 'family' as CalendarFeedId, title, location: null,
        all_day: 1, start_at: null, end_at: null, start_date: day, end_date: shiftDay(day, 1),
      });
    }
  }
  return out;
}

/**
 * `2026-02-30` does NOT fail to parse — JavaScript rolls it forward to March 2
 * and hands back a perfectly good instant. A shape check alone therefore
 * accepts days that do not exist and then answers about a different one, so the
 * date is formatted back and compared to what was asked for.
 */
export function validDay(value: unknown, field: string): string {
  if (typeof value !== 'string' || !DAY_KEY.test(value)) {
    throw badRequest(`${field} must be a date like 2026-08-29`);
  }
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed) || new Date(parsed).toISOString().slice(0, 10) !== value) {
    throw badRequest(`${field} must be a real date`);
  }
  return value;
}

/**
 * Events touching any day from `from` to `to`, inclusive.
 *
 * SQL narrows generously and the DAYS decide. The grid places by `days`, so
 * letting anything else be the authority on membership is how a row ends up
 * fetched but unplaceable, or placed on a day the query said it wasn't in.
 *
 * Every surface's events pass through here, so this is where an event the wall
 * added gains `added_by`, named for `viewerId` (lane H's `wall-events.ts`; off,
 * it returns the events untouched).
 */
export function eventsBetween(db: DB, from: string, to: string, zone = tz(), viewerId: string | null = null, birthdays = true): CalendarEvent[] {
  const fromMs = startOfDay(from, zone);
  const toMsExclusive = startOfDay(shiftDay(to, 1), zone);
  const toExclusiveDate = shiftDay(to, 1);

  let rows = db
    .query<EventRecord, [number, number, string, string, number, number, string, string]>(
      `SELECT ${EVENT_COLUMNS} FROM calendar_events
        WHERE (all_day = 0 AND start_at < ? AND (end_at > ? OR end_at = start_at))
           OR (all_day = 1 AND start_date < ? AND end_date > ?)
       UNION ALL
       SELECT ${EVENT_COLUMNS} FROM deise_cal_events
        WHERE (all_day = 0 AND start_at < ? AND (end_at > ? OR end_at = start_at))
           OR (all_day = 1 AND start_date < ? AND end_date > ?)`,
    )
    .all(toMsExclusive, fromMs, toExclusiveDate, from, toMsExclusive, fromMs, toExclusiveDate, from);

  if (rows.length === 0 && isCalendarDemo(db)) {
    rows = demoCalendarEventRecords(Date.now(), zone) as EventRecord[];
  }
  // THE DÉISE: each family member's birthday on the calendar, every year, in their colour (Erik, Dec 9).
  if (birthdays) rows = [...rows, ...birthdayRecords(db, from, to), ...holidayRecords(from, to)];

  const events = sortEvents(
    rows
      .map((row) => toEvent(row, zone))
      .filter((event) => event.days.some((day) => day >= from && day <= to)),
  );
  return wallEvents.READY ? wallEvents.withAddedBy(db, events, viewerId) : events;
}

export function rangeView(db: DB, from: string, to: string, at: number, viewerId: string | null = null): CalendarRange {
  const demo = isCalendarDemo(db);
  if (!demo) ensureFeeds(db, at);
  const zone = tz();
  const feeds = demo ? demoCalendarFeeds(at, familyWorkLabel(db, viewerId)) : forFamily(db, viewFeeds(db, at), viewerId);
  return {
    from,
    to,
    tz: zone,
    events: eventsBetween(db, from, to, zone, viewerId),
    synced_at: syncedAt(feeds),
    stale: anyStale(feeds),
    feeds,
  };
}

/** One day, with the pill that answers the question the day is really about. */
export function dayView(db: DB, day: string, at: number, viewerId: string | null = null): CalendarDayView {
  const demo = isCalendarDemo(db);
  if (!demo) ensureFeeds(db, at);
  const zone = tz();
  const feeds = demo ? demoCalendarFeeds(at, familyWorkLabel(db, viewerId)) : forFamily(db, viewFeeds(db, at), viewerId);
  const events = eventsBetween(db, day, day, zone, viewerId);
  const work = feeds.find((feed) => feed.id === 'work') ?? null;
  return {
    date: day,
    events,
    pill: buildPill({ label: familyWorkLabel(db, viewerId), feed: work, events, now: at }, zone),
    synced_at: syncedAt(feeds),
    stale: anyStale(feeds),
    feeds,
  };
}

export function todayView(db: DB, at: number, viewerId: string | null = null): CalendarDayView {
  return dayView(db, dayOf(at, tz()), at, viewerId);
}

export function stateView(db: DB, at: number, opts: { keeper?: boolean; viewerId?: string | null } = {}): CalendarState {
  const demo = isCalendarDemo(db);
  if (!demo) ensureFeeds(db, at);
  const all = demo ? demoCalendarFeeds(at, familyWorkLabel(db, opts.viewerId ?? null)) : viewFeeds(db, at);
  const feeds = opts.keeper ? all : forFamily(db, all, opts.viewerId);
  return {
    feeds,
    now: new Date(at).toISOString(),
    tz: tz(),
    synced_at: syncedAt(feeds),
    stale: anyStale(feeds),
    stale_after_ms: STALE_AFTER_MS,
  };
}
