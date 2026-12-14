import { describe, expect, test } from 'bun:test';
import { saverDue } from '../client/src/wall/front/calendar-saver.ts';

const base = { at: 600_000, quietSince: 0, idleMs: 600_000, pat: false, held: false, ringing: false, timers: '' };
describe('THE DÉISE: the month calendar screensaver', () => {
  test('ten quiet minutes on the board bring it up', () => {
    expect(saverDue(base)).toBe(true);
    expect(saverDue({ ...base, at: 599_999 })).toBe(false);
  });
  test('never over Garvan, a busy sheet, a ringing or running timer', () => {
    for (const hold of [{ pat: true }, { held: true }, { ringing: true }, { timers: 't1' }]) expect(saverDue({ ...base, ...hold })).toBe(false);
  });
});
