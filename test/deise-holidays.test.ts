import { describe, expect, test } from 'bun:test';
import { holidayRecords } from '../server/modules/calendar/view.ts';

describe('THE DÉISE: federal holidays on the family calendar', () => {
  test('the eleven, on their real dates, for 2026', () => {
    const got = holidayRecords('2026-01-01', '2026-12-31').map((r) => `${r.start_date} ${r.title}`);
    expect(got).toEqual([
      "2026-01-01 New Year's Day", '2026-01-19 Martin Luther King Jr. Day', "2026-02-16 Presidents' Day", "2026-03-17 St. Patrick's Day",
      '2026-05-25 Memorial Day', '2026-06-19 Juneteenth', '2026-07-04 Independence Day', '2026-09-07 Labor Day',
      '2026-10-12 Columbus Day', '2026-11-11 Veterans Day', '2026-11-26 Thanksgiving', '2026-12-25 Christmas Day',
    ]);
  });
  test('only inside the range asked for, all-day, family', () => {
    const got = holidayRecords('2027-11-01', '2027-11-30');
    expect(got.map((r) => r.title)).toEqual(['Veterans Day', 'Thanksgiving']);
    expect(got[1]).toMatchObject({ start_date: '2027-11-25', end_date: '2027-11-26', all_day: 1, feed_id: 'family' });
  });
});
