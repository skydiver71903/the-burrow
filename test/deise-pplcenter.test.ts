import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pplCenterFrom, pplDays } from '../server/modules/calendar/subscriptions.ts';

// Saved copies of pplcenter.com (Dec 12, 2026): the events page and one "Load More" answer.
const page = readFileSync(join(import.meta.dir, 'fixtures/pplcenter-events.html'), 'utf8');
const more = JSON.parse(readFileSync(join(import.meta.dir, 'fixtures/pplcenter-more.json'), 'utf8')) as string;
const zone = 'America/New_York';

describe("PPL Center's own events list", () => {
  test('reads the date lines, ranges and New Year included', () => {
    expect(pplDays('<span>Saturday | </span><span>Dec. </span><span>12<sup>th</sup> </span><span>, 2026</span>')).toEqual({ first: '2026-12-12', last: '2026-12-12' });
    expect(pplDays('Jan. 8th - 9th , 2027')).toEqual({ first: '2027-01-08', last: '2027-01-09' });
    expect(pplDays('Dec. 30th - Jan. 2nd , 2027')).toEqual({ first: '2026-12-30', last: '2027-01-02' });
    expect(pplDays('Sept. 5th , 2027')).toEqual({ first: '2027-09-05', last: '2027-09-05' });
  });

  test('every event on the page, timed in New York time, ranges as all-day', () => {
    const out = pplCenterFrom(page, zone);
    expect(out.length).toBe(12);
    const spirits = out.find((e) => e.title === 'Lehigh Valley Spirits vs Kansas City Comets')!;
    expect(spirits.allDay).toBe(false);
    expect(new Date(spirits.startAt!).toISOString()).toBe('2026-12-19T22:05:00.000Z'); // 5:05 PM EST
    const racing = out.find((e) => e.title === 'Indoor Auto Racing')!;
    expect(racing).toMatchObject({ allDay: true, startDate: '2027-01-08', endDate: '2027-01-10' });
    expect(out.every((e) => e.location === 'PPL Center' && e.key.startsWith('ppl-site-'))).toBe(true);
  });

  test("the Phantoms' games are left to their own feed when it's set", () => {
    const out = pplCenterFrom(page, zone, /phantoms/i);
    expect(out.some((e) => /Phantoms/.test(e.title))).toBe(false);
    expect(out.some((e) => /Spirits/.test(e.title))).toBe(true);
  });

  test('a "Load More" page reads the same way, tours and all', () => {
    const out = pplCenterFrom(more, zone);
    expect(out.length).toBe(12);
    expect(out.map((e) => e.title)).toContain('Nickelback: Everything Under the Sun Tour');
    expect(out.map((e) => e.title)).toContain('The Harlem Globetrotters: The Rivalry Tour');
  });

  test('a page with nothing recognisable gives nothing', () => {
    expect(pplCenterFrom('<html><body>Just a moment…</body></html>', zone)).toEqual([]);
  });
});
