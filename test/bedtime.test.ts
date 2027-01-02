/**
 * THE DÉISE (2027-01-01): putting the house to bed (server/modules/map/bedtime.ts) and the night's moon
 * (client/src/bedtime/store.ts). The house here is made up.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import type { HAState, HomeAssistantClient } from '../server/ha.ts';
import { rid } from '../server/lib/ids.ts';
import { bedtimeSettings, bedtimeState, changeBedtimeSettings, nightOf, putHouseToBed } from '../server/modules/map/bedtime.ts';
import { litWords, moonPath, moonTonight } from '../client/src/bedtime/store.ts';

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'deise-bed-')); process.env.BURROW_TZ = 'America/New_York'; });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const at = (iso: string) => Date.parse(iso);

function house() {
  const db = createApp(join(tmp, `${rid('bed')}.sqlite`)).db;
  const put = db.query(`INSERT INTO map_entities (entity_id, room, floor, x, y, kind, display_name, hidden, updated_at) VALUES (?, 'office', 2, 1, 1, ?, ?, 0, '2027-01-01T00:00:00Z')`);
  put.run('light.office', 'light', 'Office'); put.run('switch.christmas_tree', 'switch', 'Christmas tree'); put.run('light.night_stands', 'light', 'Night Stands'); put.run('climate.nest', 'temp', 'Thermostat');
  const states = new Map<string, HAState>();
  const st = (id: string, state: string, attributes: Record<string, unknown> = {}) => states.set(id, { entity_id: id, state, attributes, last_changed: '', last_updated: '' } as HAState);
  st('light.office', 'on'); st('switch.christmas_tree', 'on'); st('light.night_stands', 'on'); st('climate.nest', 'heat', { temperature: 70 });
  st('media_player.spotify_wookie', 'playing', { source: 'Kitchen' });
  const calls: string[] = [];
  const ha = {
    getState: (id: string) => states.get(id), getStates: () => [...states.values()], getSync: () => ({ fresh: true }),
    callService: async (_a: string, id: string, domain: string, service: string) => { calls.push(`${domain}.${service} ${id}`); st(id, service === 'turn_off' ? 'off' : 'paused'); return { ok: true, state: states.get(id) }; },
    deiseThermostat: async (id: string, data: { temperature?: number }) => { calls.push(`climate ${id} ${data.temperature}`); st(id, 'heat', { temperature: data.temperature }); return states.get(id); },
  } as unknown as HomeAssistantClient;
  return { db, ha, calls };
}

test('the night runs 10 PM to 6 AM by default, and the small hours belong to the evening before', () => {
  const s = { start: '22:00', end: '06:00', night_temp: 65, keep: [], view: 'sky' as const };
  expect(nightOf(at('2027-01-02T02:59:00Z'), s)).toEqual({ night: '2027-01-01', window: false }); // 9:59 PM
  expect(nightOf(at('2027-01-02T03:01:00Z'), s)).toEqual({ night: '2027-01-01', window: true }); // 10:01 PM
  expect(nightOf(at('2027-01-02T08:00:00Z'), s)).toEqual({ night: '2027-01-01', window: true }); // 3 AM
  expect(nightOf(at('2027-01-02T11:01:00Z'), s)).toEqual({ night: '2027-01-02', window: false }); // 6:01 AM
});

test('one tap: every candle off but the Night Stands, the Nest to 65°, Spotify paused, and then it\'s done for the night', async () => {
  const { db, ha, calls } = house();
  expect(bedtimeSettings(db).keep).toEqual(['light.night_stands']);
  const night = at('2027-01-02T03:30:00Z');
  const before = bedtimeState(db, ha, night);
  expect([before.window, before.done]).toEqual([true, null]);
  expect(before.lit.map((l) => l.name).sort()).toEqual(['Christmas tree', 'Office']);
  expect(before.kept).toEqual(['Night Stands']);
  const result = await putHouseToBed(db, ha, 'test', 'Erik', night);
  expect(result.off).toBe(2);
  expect(result.nest).toEqual({ from: 70, to: 65 });
  expect(result.music).toEqual(['Kitchen']);
  expect(calls).not.toContain('light.turn_off light.night_stands');
  expect(result.state.done?.by).toBe('Erik');
  expect(bedtimeState(db, ha, at('2027-01-02T11:30:00Z')).done).toBe(null); // the next morning, a new day
  await expect(putHouseToBed(db, ha, 'test', 'Erik', at('2027-01-02T18:00:00Z'))).rejects.toThrow(); // 1 PM: not bedtime
});

test('settings: the time, the night temperature and the night view, checked', () => {
  const { db } = house();
  expect(changeBedtimeSettings(db, { view: 'clock', night_temp: 64, start: '22:30' })).toMatchObject({ view: 'clock', night_temp: 64, start: '22:30' });
  expect(() => changeBedtimeSettings(db, { night_temp: 90 })).toThrow();
  expect(() => changeBedtimeSettings(db, { view: 'disco' })).toThrow();
  expect(() => changeBedtimeSettings(db, { start: '25:00' })).toThrow();
});

test('tonight\'s moon, and the words on the card', () => {
  const m = moonTonight(at('2027-01-02T03:00:00Z'));
  expect(m.name).toBe('Waning crescent');
  expect(Math.round(m.lit * 100)).toBe(34);
  expect(moonPath(0.34, false)).toBe('M50 1 A49 49 0 0 0 50 99 A15.68 49 0 0 1 50 1Z');
  expect(moonPath(0.8, true)).toBe('M50 1 A49 49 0 0 1 50 99 A29.40 49 0 0 1 50 1Z');
  expect([litWords(0), litWords(1), litWords(4)]).toEqual(['Every candle is out', '1 candle still lit', '4 candles still lit']);
});
