/**
 * THE DÉISE: the iCalendar reader (server/modules/calendar/ics.ts). Repeats,
 * time zones, exceptions and the odd shapes real calendar files take.
 */
import { describe, expect, test } from 'bun:test';
import { readCalendar } from '../server/modules/calendar/ics.ts';

const NY = 'America/New_York';
const win = (from: string, to: string) => ({ from: Date.parse(from), to: Date.parse(to) });
const local = (ms: number | null) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: NY, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .format(new Date(ms!)).replace(',', '');
const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR'].join('\r\n');
const ev = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
const W = win('2026-12-01T05:00:00Z', '2027-04-01T04:00:00Z'); // Dec 1 2026 to Mar 31 2027, New York

describe('single events', () => {
  test('a zoned time reads as that wall time', () => {
    const [e] = readCalendar(cal(ev('UID:a', 'SUMMARY:Dinner', 'DTSTART;TZID=America/New_York:20261210T190000', 'DTEND;TZID=America/New_York:20261210T210000')), W, NY);
    expect(local(e!.startAt)).toBe('2026-12-10 19:00');
    expect(local(e!.endAt)).toBe('2026-12-10 21:00');
    expect(e!.title).toBe('Dinner');
  });

  test('UTC and floating times', () => {
    const out = readCalendar(cal(
      ev('UID:u', 'SUMMARY:UTC', 'DTSTART:20261211T000000Z', 'DURATION:PT1H'),
      ev('UID:f', 'SUMMARY:Floating', 'DTSTART:20261212T090000', 'DTEND:20261212T093000'),
    ), W, NY);
    expect(local(out.find((e) => e.title === 'UTC')!.startAt)).toBe('2026-12-10 19:00');
    const f = out.find((e) => e.title === 'Floating')!;
    expect(local(f.startAt)).toBe('2026-12-12 09:00');
    expect(f.endAt! - f.startAt!).toBe(30 * 60_000);
  });

  test('all-day events, one day and several', () => {
    const out = readCalendar(cal(
      ev('UID:d1', 'SUMMARY:Day off', 'DTSTART;VALUE=DATE:20261218'),
      ev('UID:d3', 'SUMMARY:Trip', 'DTSTART;VALUE=DATE:20261226', 'DTEND;VALUE=DATE:20261229'),
    ), W, NY);
    expect(out.find((e) => e.title === 'Day off')).toMatchObject({ allDay: true, startDate: '2026-12-18', endDate: '2026-12-19' });
    expect(out.find((e) => e.title === 'Trip')).toMatchObject({ startDate: '2026-12-26', endDate: '2026-12-29' });
  });

  test('folded lines, escaped text, alarms and cancelled events', () => {
    const text = cal(
      ['BEGIN:VEVENT', 'UID:x', 'SUMMARY:Shepherd\\, pie \\; and', '  a long name', 'LOCATION:Gran\\nHouse',
        'DTSTART;TZID=America/New_York:20261215T180000', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'SUMMARY:alarm text', 'END:VALARM', 'END:VEVENT'].join('\r\n'),
      ev('UID:c', 'SUMMARY:Called off', 'STATUS:CANCELLED', 'DTSTART;TZID=America/New_York:20261216T180000'),
    );
    const out = readCalendar(text, W, NY);
    expect(out).toHaveLength(1);
    expect(out[0]!.title).toBe('Shepherd, pie ; and a long name');
    expect(out[0]!.location).toBe('Gran\nHouse');
  });

  test('Windows zone names', () => {
    const [e] = readCalendar(cal(ev('UID:w', 'SUMMARY:Meeting', 'DTSTART;TZID="Eastern Standard Time":20261210T080000', 'DTEND;TZID="Eastern Standard Time":20261210T090000')), W, NY);
    expect(local(e!.startAt)).toBe('2026-12-10 08:00');
  });

  test('events outside the window are left out', () => {
    expect(readCalendar(cal(ev('UID:o', 'SUMMARY:Old', 'DTSTART:20250101T120000Z')), W, NY)).toHaveLength(0);
  });
});

describe('repeats', () => {
  test('weekly on two days keeps 7 PM through the change to daylight time', () => {
    const out = readCalendar(cal(ev('UID:r', 'SUMMARY:Practice', 'DTSTART;TZID=America/New_York:20270302T190000', 'DTEND;TZID=America/New_York:20270302T200000', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=6')), W, NY);
    expect(out.map((e) => local(e.startAt))).toEqual([
      '2027-03-02 19:00', '2027-03-04 19:00', '2027-03-09 19:00', '2027-03-11 19:00', '2027-03-16 19:00', '2027-03-18 19:00',
    ]);
    // Before the change 7 PM is 00:00 UTC; after it, 23:00 UTC.
    expect(new Date(out[0]!.startAt!).getUTCHours()).toBe(0);
    expect(new Date(out[5]!.startAt!).getUTCHours()).toBe(23);
    expect(out.every((e) => e.endAt! - e.startAt! === 3_600_000)).toBe(true);
  });

  test('every other week', () => {
    const out = readCalendar(cal(ev('UID:i', 'SUMMARY:Bins', 'DTSTART;VALUE=DATE:20261202', 'RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270101')), W, NY);
    expect(out.map((e) => e.startDate)).toEqual(['2026-12-02', '2026-12-16', '2026-12-30']);
  });

  test('daily with COUNT and with UNTIL', () => {
    const counted = readCalendar(cal(ev('UID:c', 'SUMMARY:Pills', 'DTSTART;TZID=America/New_York:20261201T080000', 'RRULE:FREQ=DAILY;COUNT=5')), W, NY);
    expect(counted.map((e) => local(e.startAt).slice(0, 10))).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    const until = readCalendar(cal(ev('UID:u', 'SUMMARY:Camp', 'DTSTART;TZID=America/New_York:20261228T090000', 'RRULE:FREQ=DAILY;UNTIL=20261231T140000Z')), W, NY);
    expect(until.map((e) => local(e.startAt).slice(0, 10))).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']);
  });

  test('a daily repeat begun years ago still shows today', () => {
    const out = readCalendar(cal(ev('UID:old', 'SUMMARY:Walk the dog', 'DTSTART;TZID=America/New_York:20150101T070000', 'RRULE:FREQ=DAILY')), win('2026-12-04T05:00:00Z', '2026-12-07T05:00:00Z'), NY);
    expect(out.map((e) => local(e.startAt))).toEqual(['2026-12-04 07:00', '2026-12-05 07:00', '2026-12-06 07:00']);
  });

  test('COUNT counts from the first instance, even before the window', () => {
    const out = readCalendar(cal(ev('UID:c2', 'SUMMARY:Lessons', 'DTSTART;TZID=America/New_York:20261101T100000', 'RRULE:FREQ=WEEKLY;COUNT=6')), W, NY);
    // Nov 1, 8, 15, 22, 29 are before the window; only Dec 6 is left.
    expect(out.map((e) => local(e.startAt).slice(0, 10))).toEqual(['2026-12-06']);
  });

  test('first Monday, last Friday, and the last day of each month', () => {
    const out = readCalendar(cal(
      ev('UID:m1', 'SUMMARY:First Monday', 'DTSTART;TZID=America/New_York:20261207T190000', 'RRULE:FREQ=MONTHLY;BYDAY=1MO'),
      ev('UID:m2', 'SUMMARY:Last Friday', 'DTSTART;TZID=America/New_York:20261225T120000', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR'),
      ev('UID:m3', 'SUMMARY:Pay rent', 'DTSTART;VALUE=DATE:20261231', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1'),
    ), W, NY);
    const days = (t: string) => out.filter((e) => e.title === t).map((e) => e.startDate ?? local(e.startAt).slice(0, 10));
    expect(days('First Monday')).toEqual(['2026-12-07', '2027-01-04', '2027-02-01', '2027-03-01']);
    expect(days('Last Friday')).toEqual(['2026-12-25', '2027-01-29', '2027-02-26', '2027-03-26']);
    expect(days('Pay rent')).toEqual(['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
  });

  test('the 31st skips the shorter months; the last weekday uses BYSETPOS', () => {
    const out = readCalendar(cal(
      ev('UID:31', 'SUMMARY:Thirty-first', 'DTSTART;VALUE=DATE:20261231', 'RRULE:FREQ=MONTHLY'),
      ev('UID:lw', 'SUMMARY:Last weekday', 'DTSTART;VALUE=DATE:20261231', 'RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1'),
    ), W, NY);
    const days = (t: string) => out.filter((e) => e.title === t).map((e) => e.startDate);
    expect(days('Thirty-first')).toEqual(['2026-12-31', '2027-01-31', '2027-03-31']);
    expect(days('Last weekday')).toEqual(['2026-12-31', '2027-01-29', '2027-02-26', '2027-03-31']);
  });

  test('birthdays and Thanksgiving every year', () => {
    const yearWin = win('2026-01-01T05:00:00Z', '2029-01-01T05:00:00Z');
    const out = readCalendar(cal(
      ev('UID:b', 'SUMMARY:Max’s birthday', 'DTSTART;VALUE=DATE:20000615', 'DTEND;VALUE=DATE:20000616', 'RRULE:FREQ=YEARLY'),
      ev('UID:t', 'SUMMARY:Thanksgiving', 'DTSTART;VALUE=DATE:20201126', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=4TH'),
      ev('UID:l', 'SUMMARY:Leap day', 'DTSTART;VALUE=DATE:20240229', 'RRULE:FREQ=YEARLY'),
    ), yearWin, NY);
    const days = (t: string) => out.filter((e) => e.title === t).map((e) => e.startDate);
    expect(days('Max’s birthday')).toEqual(['2026-06-15', '2027-06-15', '2028-06-15']);
    expect(days('Thanksgiving')).toEqual(['2026-11-26', '2027-11-25', '2028-11-23']);
    expect(days('Leap day')).toEqual(['2028-02-29']);
  });
});

describe('exceptions', () => {
  const weekly = [
    'UID:wk', 'SUMMARY:Book club', 'DTSTART;TZID=America/New_York:20261203T190000', 'DTEND;TZID=America/New_York:20261203T210000',
    'RRULE:FREQ=WEEKLY;COUNT=5',
  ];

  test('EXDATE skips an instance, in its own form or in UTC', () => {
    const out = readCalendar(cal(ev(...weekly, 'EXDATE;TZID=America/New_York:20261210T190000', 'EXDATE:20261225T000000Z')), W, NY);
    expect(out.map((e) => local(e.startAt).slice(0, 10))).toEqual(['2026-12-03', '2026-12-17', '2026-12-31']);
  });

  test('an all-day EXDATE list', () => {
    const out = readCalendar(cal(ev('UID:ad', 'SUMMARY:Trash', 'DTSTART;VALUE=DATE:20261201', 'RRULE:FREQ=DAILY;COUNT=5', 'EXDATE;VALUE=DATE:20261202,20261204')), W, NY);
    expect(out.map((e) => e.startDate)).toEqual(['2026-12-01', '2026-12-03', '2026-12-05']);
  });

  test('RECURRENCE-ID moves and renames one instance, and can cancel another', () => {
    const out = readCalendar(cal(
      ev(...weekly),
      ev('UID:wk', 'RECURRENCE-ID;TZID=America/New_York:20261210T190000', 'SUMMARY:Book club (at Sarah’s)',
        'DTSTART;TZID=America/New_York:20261211T180000', 'DTEND;TZID=America/New_York:20261211T200000'),
      ev('UID:wk', 'RECURRENCE-ID;TZID=America/New_York:20261217T190000', 'SUMMARY:Book club', 'STATUS:CANCELLED',
        'DTSTART;TZID=America/New_York:20261217T190000'),
    ), W, NY);
    expect(out.map((e) => `${local(e.startAt)} ${e.title}`)).toEqual([
      '2026-12-03 19:00 Book club',
      '2026-12-11 18:00 Book club (at Sarah’s)',
      '2026-12-24 19:00 Book club',
      '2026-12-31 19:00 Book club',
    ]);
    expect(new Set(out.map((e) => e.key)).size).toBe(4);
  });

  test('instance keys stay the same from one read to the next', () => {
    const a = readCalendar(cal(ev(...weekly)), W, NY).map((e) => e.key);
    const b = readCalendar(cal(ev(...weekly)), W, NY).map((e) => e.key);
    expect(a).toEqual(b);
  });
});

describe('real-world shapes', () => {
  test('an iCloud-style file with a VTIMEZONE block and Apple extras', () => {
    const text = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Apple Inc.//iCloud Calendar//EN', 'X-WR-CALNAME:Erik',
      'BEGIN:VTIMEZONE', 'TZID:America/New_York',
      'BEGIN:DAYLIGHT', 'DTSTART:20070311T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'END:DAYLIGHT',
      'BEGIN:STANDARD', 'DTSTART:20071104T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'END:STANDARD',
      'END:VTIMEZONE',
      'BEGIN:VEVENT', 'UID:ABC-123@icloud', 'DTSTAMP:20261201T120000Z', 'SUMMARY:Dentist', 'X-APPLE-TRAVEL-ADVISORY-BEHAVIOR:AUTOMATIC',
      'DTSTART;TZID=America/New_York:20261207T090000', 'DTEND;TZID=America/New_York:20261207T100000', 'SEQUENCE:0', 'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const out = readCalendar(text, W, NY);
    expect(out).toHaveLength(1);
    expect(local(out[0]!.startAt)).toBe('2026-12-07 09:00');
  });

  test('every other week on Monday and Wednesday', () => {
    const out = readCalendar(cal(ev('UID:mw', 'SUMMARY:Gym', 'DTSTART;TZID=America/New_York:20261207T180000', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=6')), W, NY);
    expect(out.map((e) => local(e.startAt).slice(0, 10))).toEqual(['2026-12-07', '2026-12-09', '2026-12-21', '2026-12-23', '2027-01-04', '2027-01-06']);
  });
});
