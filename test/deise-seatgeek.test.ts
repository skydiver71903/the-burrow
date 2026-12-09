import { describe, expect, test } from 'bun:test';
import { seatGeekFrom } from '../server/modules/calendar/subscriptions.ts';

describe('SeatGeek venue events', () => {
  const page = {
    events: [
      { id: 1, title: 'Bad Bunny', datetime_utc: '2027-06-12T00:00:00', datetime_local: '2027-06-11T20:00:00' },
      { id: 2, title: 'New York Yankees vs. Boston Red Sox', datetime_utc: '2027-04-10T17:05:00', datetime_local: '2027-04-10T13:05:00' },
      { id: 3, title: 'Parking Passes Only - Concert', datetime_utc: '2027-06-12T00:00:00', datetime_local: '2027-06-11T20:00:00' },
      { id: 4, title: 'Monster Jam', time_tbd: true, datetime_utc: '2027-03-01T08:00:00', datetime_local: '2027-03-01T03:30:00' },
      { id: 5, title: 'Someday Show', date_tbd: true, datetime_utc: '2027-12-31T08:00:00', datetime_local: '2027-12-31T03:30:00' },
      { id: 6, title: 'Cancelled Show', status: 'cancelled', datetime_utc: '2027-05-01T23:00:00', datetime_local: '2027-05-01T19:00:00' },
    ],
  };

  test('keeps real events, skips the team the house already follows, parking and cancelled ones', () => {
    const out = seatGeekFrom(page, 'Yankee Stadium', /yankees/i);
    expect(out.map((e) => e.title)).toEqual(['Bad Bunny', 'Monster Jam (TBA)']);
    const show = out[0]!;
    expect(show.allDay).toBe(false);
    expect(show.startAt).toBe(Date.parse('2027-06-12T00:00:00Z'));
    expect(show.location).toBe('Yankee Stadium');
    expect(show.key).toBe('sg-1');
  });

  test('an event with no time yet shows on its own day', () => {
    const tba = seatGeekFrom(page, 'PPL Center').find((e) => e.key === 'sg-4')!;
    expect(tba.allDay).toBe(true);
    expect(tba.startDate).toBe('2027-03-01');
    expect(tba.endDate).toBe('2027-03-02');
  });

  test('without a skip rule the team game stays', () => {
    expect(seatGeekFrom(page, 'Yankee Stadium').some((e) => /Yankees/.test(e.title))).toBe(true);
  });
});
