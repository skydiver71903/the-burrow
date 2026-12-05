/**
 * THE DÉISE: an iCalendar (.ics / webcal) reader, with no package behind it.
 *
 * Reads the VEVENTs of a calendar file (iCloud's published calendars, a
 * team's schedule feed) and answers every instance that touches a window,
 * with repeats worked out:
 *
 * - times in UTC (Z), in a named zone (TZID, IANA or the common Windows
 *   names), or floating (read in the house's zone); all-day dates;
 * - DTEND or DURATION, or neither (an all-day event lasts its day, a timed
 *   one is a moment);
 * - RRULE: FREQ DAILY / WEEKLY / MONTHLY / YEARLY, INTERVAL, COUNT, UNTIL,
 *   BYDAY (with ordinals such as 1MO or -1FR), BYMONTHDAY (negative too),
 *   BYMONTH, BYSETPOS, WKST;
 * - EXDATE (one or many, any form); RECURRENCE-ID overrides that move,
 *   rename or cancel one instance; STATUS:CANCELLED.
 *
 * Repeats are stepped in the event's own wall-clock time and each instance
 * converted to an instant afterwards, so a 7 PM weekly event stays 7 PM
 * across the change to and from daylight saving time.
 */

export type IcsInstance = {
  /** Stable per instance: the event's UID and the instance's original start. */
  key: string;
  title: string;
  location: string | null;
  allDay: boolean;
  /** Timed: epoch ms. */
  startAt: number | null;
  endAt: number | null;
  /** All-day: YYYY-MM-DD, end exclusive. */
  startDate: string | null;
  endDate: string | null;
};

type Prop = { name: string; params: Record<string, string>; value: string };
type Wall = { y: number; m: number; d: number; h: number; mi: number; s: number };
type When = { allDay: boolean; wall: Wall; zone: string | null; utc: boolean };

const MAX_INSTANCES_PER_EVENT = 2000;
const MAX_STEPS = 20000;

// ---------------------------------------------------------------- lines

export function unfold(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

export function parseLine(line: string): Prop | null {
  let quoted = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (c === ':' && !quoted) { colon = i; break; }
  }
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts: string[] = [];
  let cur = '';
  quoted = false;
  for (const c of head) {
    if (c === '"') { quoted = !quoted; continue; }
    if (c === ';' && !quoted) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  parts.push(cur);
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1);
  }
  return { name: parts[0]!.toUpperCase(), params, value };
}

export function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c)).trim();
}

// ---------------------------------------------------------------- time

const WINDOWS_ZONES: Record<string, string> = {
  'eastern standard time': 'America/New_York', 'central standard time': 'America/Chicago',
  'mountain standard time': 'America/Denver', 'pacific standard time': 'America/Los_Angeles',
  'gmt standard time': 'Europe/London', 'irish standard time': 'Europe/Dublin', 'utc': 'UTC',
  'us eastern standard time': 'America/Indiana/Indianapolis', 'atlantic standard time': 'America/Halifax',
};

const zoneCache = new Map<string, string | null>();
export function ianaZone(tzid: string | undefined, fallback: string): string {
  if (!tzid) return fallback;
  if (zoneCache.has(tzid)) return zoneCache.get(tzid) ?? fallback;
  let found: string | null = null;
  const candidates = [tzid, tzid.replace(/^\/+/, ''), WINDOWS_ZONES[tzid.toLowerCase()] ?? ''];
  // Some writers prefix a path: "/mozilla.org/20050126_1/America/New_York".
  const tail = tzid.match(/([A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)$/)?.[1];
  if (tail) candidates.push(tail);
  for (const c of candidates) {
    if (!c) continue;
    try { new Intl.DateTimeFormat('en-US', { timeZone: c }); found = c; break; } catch { /* next */ }
  }
  zoneCache.set(tzid, found);
  return found ?? fallback;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function offsetMs(zone: string, at: number): number {
  let f = fmtCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    fmtCache.set(zone, f);
  }
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(at))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour === 24 ? 0 : p.hour!, p.minute!, p.second!);
  return asUtc - Math.floor(at / 1000) * 1000;
}

/** A wall-clock time in `zone` as an instant. Times that do not exist (the spring-forward hour) move forward. */
export function wallToInstant(w: Wall, zone: string): number {
  const guess = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
  const first = guess - offsetMs(zone, guess);
  const second = guess - offsetMs(zone, first);
  return offsetMs(zone, second) === offsetMs(zone, first) ? second : Math.max(first, second);
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
export const dateKey = (w: Pick<Wall, 'y' | 'm' | 'd'>) => `${pad(w.y, 4)}-${pad(w.m)}-${pad(w.d)}`;

function parseWhen(prop: Prop, houseZone: string): When | null {
  const v = prop.value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const allDay = prop.params.VALUE === 'DATE' || m[4] === undefined;
  const wall = { y: +m[1]!, m: +m[2]!, d: +m[3]!, h: allDay ? 0 : +m[4]!, mi: allDay ? 0 : +m[5]!, s: allDay ? 0 : +(m[6] ?? 0) };
  const utc = m[7] === 'Z';
  return { allDay, wall, utc, zone: allDay || utc ? null : ianaZone(prop.params.TZID, houseZone) };
}

function whenList(prop: Prop, houseZone: string): When[] {
  return prop.value.split(',').map((value) => parseWhen({ ...prop, value }, houseZone)).filter((w): w is When => w !== null);
}

/** The wall time an instant reads in `zone`. */
function instantToWall(at: number, zone: string): Wall {
  const shifted = at + offsetMs(zone, at);
  const d = new Date(shifted);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() };
}

export function parseDuration(value: string): number | null {
  const m = value.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return null;
  const ms = (((+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 24 + +(m[4] ?? 0)) * 60 + +(m[5] ?? 0)) * 60_000 + +(m[6] ?? 0) * 1000;
  return m[1] === '-' ? -ms : ms;
}

// ---------------------------------------------------------------- calendar arithmetic (wall dates as UTC days)

const dayNum = (y: number, m: number, d: number) => Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
function fromDayNum(n: number): { y: number; m: number; d: number } {
  const t = new Date(n * 86_400_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
const weekday = (n: number) => (n + 4) % 7; // 0 = Sunday (1970-01-01 was a Thursday)
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const WD: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

type Rule = {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count: number | null;
  until: When | null;
  byDay: { n: number; wd: number }[];
  byMonthDay: number[];
  byMonth: number[];
  bySetPos: number[];
  wkst: number;
};

export function parseRule(value: string, houseZone: string): Rule | null {
  const parts: Record<string, string> = {};
  for (const kv of value.split(';')) {
    const eq = kv.indexOf('=');
    if (eq > 0) parts[kv.slice(0, eq).toUpperCase()] = kv.slice(eq + 1);
  }
  const freq = parts.FREQ?.toUpperCase();
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') return null;
  const nums = (s: string | undefined) => (s ? s.split(',').map(Number).filter((n) => Number.isFinite(n) && n !== 0) : []);
  return {
    freq,
    interval: Math.max(1, Number(parts.INTERVAL) || 1),
    count: parts.COUNT ? Math.max(0, Number(parts.COUNT) || 0) : null,
    until: parts.UNTIL ? parseWhen({ name: 'UNTIL', params: {}, value: parts.UNTIL }, houseZone) : null,
    byDay: (parts.BYDAY ? parts.BYDAY.split(',') : [])
      .map((s) => s.trim().toUpperCase().match(/^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => ({ n: m[1] ? Number(m[1]) : 0, wd: WD[m[2]!]! })),
    byMonthDay: nums(parts.BYMONTHDAY),
    byMonth: nums(parts.BYMONTH),
    bySetPos: nums(parts.BYSETPOS),
    wkst: WD[(parts.WKST ?? 'MO').toUpperCase()] ?? 1,
  };
}

/** The days (as day numbers) one month contributes, before BYSETPOS. */
function monthDays(y: number, m: number, rule: Rule, startDay: number): number[] {
  const len = daysInMonth(y, m);
  const first = dayNum(y, m, 1);
  let days: number[];
  if (rule.byMonthDay.length) {
    days = rule.byMonthDay.map((md) => (md > 0 ? md : len + md + 1)).filter((md) => md >= 1 && md <= len).map((md) => first + md - 1);
  } else if (rule.byDay.length) {
    days = [];
    for (let i = 0; i < len; i++) days.push(first + i);
  } else {
    const d = fromDayNum(startDay).d;
    days = d <= len ? [first + d - 1] : [];
  }
  if (rule.byDay.length) {
    days = days.filter((day) => rule.byDay.some(({ n, wd }) => {
      if (weekday(day) !== wd) return false;
      if (n === 0) return true;
      const dom = day - first + 1;
      const nth = n > 0 ? Math.ceil(dom / 7) : -Math.ceil((len - dom + 1) / 7);
      return nth === n;
    }));
  }
  return days;
}

function setPos(days: number[], rule: Rule): number[] {
  if (!rule.bySetPos.length) return days;
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  return rule.bySetPos.map((p) => (p > 0 ? sorted[p - 1] : sorted[sorted.length + p])).filter((d): d is number => d !== undefined).sort((a, b) => a - b);
}

/**
 * The start days of a rule's instances, in order, from the event's first day.
 * `stop(day)` answers true once a day is past what anyone needs.
 */
export function ruleDays(rule: Rule, startDay: number, stop: (day: number) => boolean, skipBefore = -Infinity): number[] {
  const out: number[] = [];
  const start = fromDayNum(startDay);
  let steps = 0;
  let made = 0; // every instance the rule makes, for COUNT, kept or not
  const emit = (days: number[]): boolean => {
    for (const day of days) {
      if (day < startDay) continue;
      if (stop(day)) return true;
      made++;
      if (day >= skipBefore) out.push(day);
      if ((rule.count !== null && made >= rule.count) || out.length >= MAX_INSTANCES_PER_EVENT) return true;
    }
    return false;
  };
  const inMonths = (m: number) => !rule.byMonth.length || rule.byMonth.includes(m);

  for (let k = 0; steps < MAX_STEPS; k++, steps++) {
    let days: number[] = [];
    if (rule.freq === 'DAILY') {
      const day = startDay + k * rule.interval;
      const w = fromDayNum(day);
      const ok = inMonths(w.m)
        && (!rule.byMonthDay.length || rule.byMonthDay.some((md) => (md > 0 ? md : daysInMonth(w.y, w.m) + md + 1) === w.d))
        && (!rule.byDay.length || rule.byDay.some(({ wd }) => wd === weekday(day)));
      if (ok) days = [day];
      else if (stop(day)) break;
    } else if (rule.freq === 'WEEKLY') {
      const weekStart = startDay - ((weekday(startDay) - rule.wkst + 7) % 7) + k * 7 * rule.interval;
      const wds = rule.byDay.length ? rule.byDay.map((b) => b.wd) : [weekday(startDay)];
      days = [...new Set(wds)].map((wd) => weekStart + ((wd - rule.wkst + 7) % 7)).sort((a, b) => a - b).filter((day) => inMonths(fromDayNum(day).m));
      days = setPos(days, rule);
      if (!days.length && stop(weekStart)) break;
    } else if (rule.freq === 'MONTHLY') {
      const total = start.m - 1 + k * rule.interval;
      const y = start.y + Math.floor(total / 12);
      const m = (total % 12) + 1;
      if (inMonths(m)) days = setPos(monthDays(y, m, rule, startDay), rule);
      if (!days.length && stop(dayNum(y, m, 1))) break;
    } else {
      const y = start.y + k * rule.interval;
      const months = rule.byMonth.length ? [...rule.byMonth].sort((a, b) => a - b) : [start.m];
      if (!rule.byMonth.length && rule.byDay.some((b) => b.n !== 0) && !rule.byMonthDay.length) {
        // nth weekday of the year (rare): count through the year.
        const first = dayNum(y, 1, 1);
        const len = dayNum(y + 1, 1, 1) - first;
        for (let i = 0; i < len; i++) {
          const day = first + i;
          if (rule.byDay.some(({ n, wd }) => weekday(day) === wd && (n === 0 || (n > 0 ? Math.ceil((i + 1) / 7) === n : -Math.ceil((len - i) / 7) === n)))) days.push(day);
        }
      } else {
        for (const m of months) {
          if (rule.byDay.length || rule.byMonthDay.length) days.push(...monthDays(y, m, rule, startDay));
          else {
            const d = start.d;
            if (d <= daysInMonth(y, m)) days.push(dayNum(y, m, d));
          }
        }
      }
      days = setPos(days.sort((a, b) => a - b), rule);
      if (!days.length && stop(dayNum(y, 1, 1))) break;
    }
    if (emit(days)) break;
  }
  return out;
}

// ---------------------------------------------------------------- events

type Vevent = { props: Prop[] };
const first = (e: Vevent, name: string) => e.props.find((p) => p.name === name);
const all = (e: Vevent, name: string) => e.props.filter((p) => p.name === name);

function vevents(lines: string[]): Vevent[] {
  const out: Vevent[] = [];
  let cur: Vevent | null = null;
  let depth = 0; // nested components (VALARM) inside a VEVENT are skipped
  for (const line of lines) {
    const prop = parseLine(line);
    if (!prop) continue;
    if (prop.name === 'BEGIN') {
      if (prop.value.toUpperCase() === 'VEVENT' && !cur) { cur = { props: [] }; depth = 0; continue; }
      if (cur) depth++;
      continue;
    }
    if (prop.name === 'END') {
      if (cur && depth === 0 && prop.value.toUpperCase() === 'VEVENT') { out.push(cur); cur = null; continue; }
      if (cur && depth > 0) depth--;
      continue;
    }
    if (cur && depth === 0) cur.props.push(prop);
  }
  return out;
}

/** An instance's identity for matching EXDATE and RECURRENCE-ID: its start as an instant, or its date. */
function instanceId(w: When, houseZone: string): string {
  if (w.allDay) return dateKey(w.wall);
  return String(w.utc ? Date.UTC(w.wall.y, w.wall.m - 1, w.wall.d, w.wall.h, w.wall.mi, w.wall.s) : wallToInstant(w.wall, w.zone ?? houseZone));
}

export type IcsWindow = { from: number; to: number };

/**
 * Every instance of every event in `text` that overlaps [from, to) (epoch ms).
 * All-day instances are matched by their dates read in `houseZone`.
 */
export function readCalendar(text: string, window: IcsWindow, houseZone: string): IcsInstance[] {
  const events = vevents(unfold(text));
  const fromDay = dateKey(instantToWall(window.from, houseZone));
  const toDay = dateKey(instantToWall(window.to, houseZone));

  // Overrides by UID and original instance.
  const overrides = new Map<string, Map<string, Vevent>>();
  const masters: Vevent[] = [];
  for (const e of events) {
    const rid = first(e, 'RECURRENCE-ID');
    const uid = first(e, 'UID')?.value ?? '';
    if (rid) {
      const when = parseWhen(rid, houseZone);
      if (!when) continue;
      if (!overrides.has(uid)) overrides.set(uid, new Map());
      overrides.get(uid)!.set(instanceId(when, houseZone), e);
    } else masters.push(e);
  }

  const out: IcsInstance[] = [];
  const seenKeys = new Set<string>();
  const emit = (e: Vevent, uid: string, original: string, start: When, override = false) => {
    if ((first(e, 'STATUS')?.value ?? '').toUpperCase() === 'CANCELLED') return;
    const title = unescapeText(first(e, 'SUMMARY')?.value ?? '') || 'Busy';
    const loc = first(e, 'LOCATION');
    const location = loc ? unescapeText(loc.value) || null : null;
    const endProp = first(e, 'DTEND');
    const durProp = first(e, 'DURATION');
    let inst: IcsInstance;
    if (start.allDay) {
      const s = dayNum(start.wall.y, start.wall.m, start.wall.d);
      let spanDays = 1;
      const end = endProp ? parseWhen(endProp, houseZone) : null;
      if (end?.allDay && override === false) {
        const master = parseWhen(first(e, 'DTSTART')!, houseZone)!;
        spanDays = Math.max(1, dayNum(end.wall.y, end.wall.m, end.wall.d) - dayNum(master.wall.y, master.wall.m, master.wall.d));
      } else if (end?.allDay) {
        spanDays = Math.max(1, dayNum(end.wall.y, end.wall.m, end.wall.d) - s);
      } else if (durProp) {
        spanDays = Math.max(1, Math.round((parseDuration(durProp.value) ?? 86_400_000) / 86_400_000));
      }
      const startDate = dateKey(fromDayNum(s));
      const endDate = dateKey(fromDayNum(s + spanDays));
      if (!(startDate <= toDay && endDate > fromDay)) return;
      inst = { key: `${uid}|${original}`, title, location, allDay: true, startAt: null, endAt: null, startDate, endDate };
    } else {
      const startAt = start.utc ? Date.UTC(start.wall.y, start.wall.m - 1, start.wall.d, start.wall.h, start.wall.mi, start.wall.s) : wallToInstant(start.wall, start.zone ?? houseZone);
      let length = 0;
      const masterStart = parseWhen(first(e, 'DTSTART')!, houseZone)!;
      const end = endProp ? parseWhen(endProp, houseZone) : null;
      if (end && !end.allDay) {
        const endAt = end.utc ? Date.UTC(end.wall.y, end.wall.m - 1, end.wall.d, end.wall.h, end.wall.mi, end.wall.s) : wallToInstant(end.wall, end.zone ?? houseZone);
        const msAt = masterStart.utc ? Date.UTC(masterStart.wall.y, masterStart.wall.m - 1, masterStart.wall.d, masterStart.wall.h, masterStart.wall.mi, masterStart.wall.s) : wallToInstant(masterStart.wall, masterStart.zone ?? houseZone);
        length = Math.max(0, endAt - msAt);
      } else if (durProp) length = Math.max(0, parseDuration(durProp.value) ?? 0);
      const endAt = startAt + length;
      if (!(startAt < window.to && (endAt > window.from || (endAt === startAt && startAt >= window.from)))) return;
      inst = { key: `${uid}|${original}`, title, location, allDay: false, startAt, endAt, startDate: null, endDate: null };
    }
    if (seenKeys.has(inst.key)) return;
    seenKeys.add(inst.key);
    out.push(inst);
  };

  for (const e of masters) {
    const dt = first(e, 'DTSTART');
    const start = dt ? parseWhen(dt, houseZone) : null;
    if (!start) continue;
    const uid = first(e, 'UID')?.value ?? `${dt!.value}|${first(e, 'SUMMARY')?.value ?? ''}`;
    const rruleProp = first(e, 'RRULE');
    const rule = rruleProp ? parseRule(rruleProp.value, houseZone) : null;
    const mine = overrides.get(uid);

    if (!rule) {
      emit(e, uid, instanceId(start, houseZone), start);
      continue;
    }

    const excluded = new Set<string>();
    for (const ex of all(e, 'EXDATE')) for (const w of whenList(ex, houseZone)) {
      // An EXDATE written in another form than DTSTART still names the instance on that day and time.
      const asStart: When = start.allDay ? { ...w, allDay: true, zone: null, utc: false } : w;
      excluded.add(instanceId(asStart, houseZone));
      if (start.allDay) excluded.add(dateKey(w.wall));
    }

    // UTC DTSTARTs are stepped in UTC; zoned ones in their zone; floating in the house's.
    const zone = start.utc ? 'UTC' : (start.zone ?? houseZone);
    const startDayN = dayNum(start.wall.y, start.wall.m, start.wall.d);
    const windowEndDay = dayNum(...(toDay.split('-').map(Number) as [number, number, number])) + 1;
    const untilDay = rule.until
      ? rule.until.utc && !start.allDay
        ? (() => { const w = instantToWall(Date.UTC(rule.until!.wall.y, rule.until!.wall.m - 1, rule.until!.wall.d, rule.until!.wall.h, rule.until!.wall.mi, rule.until!.wall.s), zone); return { day: dayNum(w.y, w.m, w.d), wall: w }; })()
        : { day: dayNum(rule.until.wall.y, rule.until.wall.m, rule.until.wall.d), wall: rule.until.wall }
      : null;
    const stop = (day: number) => day > windowEndDay || (untilDay !== null && day > untilDay.day);
    // Instances ending before the window are not needed; a week's margin covers multi-day events.
    const fromDayN = dayNum(...(fromDay.split('-').map(Number) as [number, number, number])) - 8;
    const days = ruleDays(rule, startDayN, stop, fromDayN);

    for (const day of days) {
      const dw = fromDayNum(day);
      const wall: Wall = { ...dw, h: start.wall.h, mi: start.wall.mi, s: start.wall.s };
      if (untilDay && day === untilDay.day && !start.allDay) {
        const t = wall.h * 3600 + wall.mi * 60 + wall.s;
        const u = untilDay.wall.h * 3600 + untilDay.wall.mi * 60 + untilDay.wall.s;
        if (rule.until && !rule.until.allDay && t > u) continue;
      }
      const inst: When = start.allDay ? { allDay: true, wall, zone: null, utc: false } : { allDay: false, wall, zone, utc: false };
      const id = start.allDay ? dateKey(wall) : String(wallToInstant(wall, zone));
      if (excluded.has(id)) continue;
      const moved = mine?.get(id);
      if (moved) {
        const ms = first(moved, 'DTSTART');
        const ws = ms ? parseWhen(ms, houseZone) : null;
        if (ws) emit(moved, uid, id, ws, true);
        continue;
      }
      emit(e, uid, id, inst);
    }
    // Overrides whose original instance the rule no longer makes (or lies outside this window) still show when moved into it.
    if (mine) for (const [id, moved] of mine) {
      if (days.some((d) => {
        const dw = fromDayNum(d);
        return (start.allDay ? dateKey(dw) : String(wallToInstant({ ...dw, h: start.wall.h, mi: start.wall.mi, s: start.wall.s }, zone))) === id;
      })) continue;
      const ms = first(moved, 'DTSTART');
      const ws = ms ? parseWhen(ms, houseZone) : null;
      if (ws) emit(moved, uid, id, ws, true);
    }
  }
  return out;
}
