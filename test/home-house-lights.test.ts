/**
 * THE DÉISE (2026-12-30): Today's House card (client/src/screens/HomeHouseLights.tsx) and its widget
 * (houseWidget in server/modules/map/index.ts). The animals here are made up.
 */
import { describe, expect, test } from 'bun:test';
import { darkLines, litLine } from '../client/src/screens/HomeHouseLights.tsx';
import { MOBILE_PINNED_HREFS, BAR_LABELS } from '../client/src/nav.ts';

describe("Today's House card", () => {
  test('lit names: up to three spelled out, then "+N more"', () => {
    expect(litLine(['Office'])).toBe('Office');
    expect(litLine(['Office', 'Christmas tree', 'Arch light'])).toBe('Office · Christmas tree · Arch light');
    expect(litLine(['A', 'B', 'C', 'D', 'E'])).toBe('A · B · +3 more');
  });

  test('all dark: the animals get their own lines, with the right pronoun, and the plain lines stay', () => {
    const lines = darkLines([{ name: 'Rex', pronoun: 'he' }, { name: 'Mittens', pronoun: 'she' }]);
    expect(lines).toContain("Rex's on night watch.");
    expect(lines).toContain('Rex has the house to himself.');
    expect(lines).toContain('Mittens has the house to herself.');
    expect(lines).toContain('Lights out. The house is having a nap.');
    expect(darkLines([]).every((line) => !line.includes("'s on night watch"))).toBe(true);
  });

  test('the phone bar: House in To Do\'s old slot', () => {
    expect([...MOBILE_PINNED_HREFS]).toEqual(['/', '/calendar', '/grocery', '/map']);
    expect(BAR_LABELS['/map']).toBe('House');
  });
});
