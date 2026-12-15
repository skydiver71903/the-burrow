import { describe, expect, test } from 'bun:test';
import { frameFor, newYearOf, ring } from '../client/src/wall/frames/frames.ts';

describe('THE DÉISE: the holiday frames', () => {
  test('each frame on its days, none between', () => {
    expect(frameFor('2026-11-30')).toBeNull();
    expect(frameFor('2026-12-01')).toBe('christmas');
    expect(frameFor('2026-12-26')).toBe('christmas');
    expect(frameFor('2026-12-27')).toBe('newyear');
    expect(frameFor('2027-01-02')).toBe('newyear');
    expect(frameFor('2027-01-03')).toBeNull();
    expect(frameFor('2027-03-09')).toBeNull();
    expect(frameFor('2027-03-10')).toBe('stpatricks');
    expect(frameFor('2027-03-17')).toBe('stpatricks');
    expect(frameFor('2027-03-18')).toBeNull();
    expect(frameFor('2027-07-01')).toBe('july4');
    expect(frameFor('2027-07-05')).toBe('july4');
    expect(frameFor('2027-07-06')).toBeNull();
  });
  test('New Year greets the coming year in December, this year in January', () => {
    expect(newYearOf('2026-12-28')).toBe(2027);
    expect(newYearOf('2027-01-01')).toBe(2027);
  });
  test('the ring stays on the stage', () => {
    for (const p of ring(64, 21)) {
      expect(p.x).toBeGreaterThanOrEqual(21); expect(p.x).toBeLessThanOrEqual(1899);
      expect(p.y).toBeGreaterThanOrEqual(21); expect(p.y).toBeLessThanOrEqual(1059);
    }
  });
});

describe('THE DÉISE: the later frames (Dec 14)', () => {
  test('Memorial Day weekend, Saturday to Monday', () => {
    // 2027: Memorial Day is Monday May 31.
    expect(frameFor('2027-05-28')).toBeNull();
    expect(frameFor('2027-05-29')).toBe('memorial');
    expect(frameFor('2027-05-31')).toBe('memorial');
    expect(frameFor('2027-06-01')).toBeNull();
  });
  test('Halloween week', () => {
    expect(frameFor('2027-10-23')).toBeNull();
    expect(frameFor('2027-10-24')).toBe('halloween');
    expect(frameFor('2027-10-31')).toBe('halloween');
    expect(frameFor('2027-11-01')).toBeNull();
  });
  test('Thanksgiving week, Monday to the Sunday after', () => {
    // 2027: Thanksgiving is Thursday Nov 25; 2026: Nov 26.
    expect(frameFor('2027-11-21')).toBeNull();
    expect(frameFor('2027-11-22')).toBe('thanksgiving');
    expect(frameFor('2027-11-28')).toBe('thanksgiving');
    expect(frameFor('2027-11-29')).toBeNull();
    expect(frameFor('2026-11-29')).toBe('thanksgiving');
    expect(frameFor('2026-11-30')).toBeNull();
  });
});
