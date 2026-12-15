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
