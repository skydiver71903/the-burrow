/**
 * THE DÉISE (2026-12-29): a light's panel (server/modules/map/light-panel.ts) and the light group's spot on
 * the map (server/modules/map/seed.ts). The house here is made up: an office light group over two bulbs.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import type { HAState, HomeAssistantClient } from '../server/ha.ts';
import { rid } from '../server/lib/ids.ts';
import { groupMembers, lightPanelView, setLightFromPanel } from '../server/modules/map/light-panel.ts';
import { seedMapEntities } from '../server/modules/map/seed.ts';
import { brightnessOf, hueRgb, percentOf, whiteWord } from '../client/src/lights/LightPanel.tsx';
import { holdable } from '../client/src/lights/hold.ts';

let tmp: string;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'deise-lights-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

const BULB = { supported_color_modes: ['color_temp', 'hs'], min_color_temp_kelvin: 2500, max_color_temp_kelvin: 6500, color_mode: 'color_temp', color_temp_kelvin: 2700, brightness: 200 };
const st = (entity_id: string, state: string, attributes: Record<string, unknown>): HAState =>
  ({ entity_id, state, attributes, last_changed: '', last_updated: '' } as HAState);

function house() {
  const states = new Map<string, HAState>([
    ['light.office_1', st('light.office_1', 'on', { friendly_name: 'Office 1', ...BULB })],
    ['light.office_2', st('light.office_2', 'on', { friendly_name: 'Office 2', ...BULB })],
    ['light.office', st('light.office', 'on', { friendly_name: 'Office', ...BULB, entity_id: ['light.office_1', 'light.office_2'] })],
    ['light.attic', st('light.attic', 'off', { friendly_name: 'Attic', supported_color_modes: ['onoff'] })],
  ]);
  const calls: { entity: string; service: string; data?: Record<string, unknown> }[] = [];
  const ha = {
    getState: (id: string) => states.get(id),
    getStates: () => [...states.values()],
    getSync: () => ({ fresh: true }),
    callService: async (_actor: string, entity: string, _domain: string, service: string, opts?: { data?: Record<string, unknown> }) => {
      calls.push({ entity, service, data: opts?.data });
      const was = states.get(entity)!;
      const next = st(entity, service === 'turn_off' ? 'off' : 'on', { ...was.attributes, ...opts?.data });
      states.set(entity, next);
      return { ok: true as const, state: next };
    },
  } as unknown as HomeAssistantClient;
  return { ha, states, calls };
}

function freshDb() {
  const app = createApp(join(tmp, `${rid('lp')}.sqlite`));
  return app.db;
}

describe('the light panel', () => {
  test('a light group takes the office, and its bulbs hide once, the first time the group is seen', () => {
    const db = freshDb();
    const { ha } = house();
    seedMapEntities(db, ha.getStates(), { areas: [], devices: [], entities: [] } as never);
    const rows = db.query<{ entity_id: string; room: string | null; hidden: number }, []>(
      "SELECT entity_id, room, hidden FROM map_entities WHERE entity_id LIKE 'light.office%' ORDER BY entity_id").all();
    expect(rows).toEqual([
      { entity_id: 'light.office', room: 'office', hidden: 0 },
      { entity_id: 'light.office_1', room: 'office', hidden: 1 },
      { entity_id: 'light.office_2', room: 'office', hidden: 1 },
    ]);
    // a parent shows a bulb again: asking the house again never hides it a second time
    db.query("UPDATE map_entities SET hidden = 0 WHERE entity_id = 'light.office_1'").run();
    seedMapEntities(db, ha.getStates(), { areas: [], devices: [], entities: [] } as never);
    expect(db.query<{ hidden: number }, []>("SELECT hidden FROM map_entities WHERE entity_id = 'light.office_1'").get()!.hidden).toBe(0);
  });

  test('the group shows its bulbs, a bulb shows its group, and a light off the map is not found', () => {
    const db = freshDb();
    const { ha } = house();
    seedMapEntities(db, ha.getStates(), { areas: [], devices: [], entities: [] } as never);
    expect(groupMembers(ha.getState('light.office'))).toEqual(['light.office_1', 'light.office_2']);
    const both = lightPanelView(db, ha, 'light.office');
    expect(both.members.map((m) => m.name)).toEqual(['Office 1', 'Office 2']);
    expect(both.capabilities).toMatchObject({ brightness: true, rgb_color: true, color_temp_kelvin: true });
    const one = lightPanelView(db, ha, 'light.office_1');
    expect(one.group).toEqual({ entity_id: 'light.office', name: 'Office' });
    expect(one.members).toEqual([]);
    expect(() => lightPanelView(db, ha, 'light.attic')).toThrow();
    expect(() => lightPanelView(db, ha, 'switch.office')).toThrow();
  });

  test('a change is checked against what the bulb can do, and a white it cannot reach is the nearest it can', async () => {
    const db = freshDb();
    const { ha, calls } = house();
    seedMapEntities(db, ha.getStates(), { areas: [], devices: [], entities: [] } as never);
    const result = await setLightFromPanel(db, ha, 'test', { entity_id: 'light.office', state: 'on', brightness: 90, color_temp_kelvin: 2200 });
    expect(result.ok).toBe(true);
    expect(calls.at(-1)).toEqual({ entity: 'light.office', service: 'turn_on', data: { brightness: 90, color_temp_kelvin: 2500 } });
    await setLightFromPanel(db, ha, 'test', { entity_id: 'light.office_2', state: 'on', rgb_color: [58, 120, 194] });
    expect(calls.at(-1)).toEqual({ entity: 'light.office_2', service: 'turn_on', data: { rgb_color: [58, 120, 194] } });
    await expect(setLightFromPanel(db, ha, 'test', { entity_id: 'light.office', state: 'off', brightness: 10 })).rejects.toThrow();
    await expect(setLightFromPanel(db, ha, 'test', { entity_id: 'light.office', rgb_color: [1, 2, 3], color_temp_kelvin: 3000 })).rejects.toThrow();
    await expect(setLightFromPanel(db, ha, 'test', { entity_id: 'light.office', brightness: 0 })).rejects.toThrow();
    await expect(setLightFromPanel(db, ha, 'test', { entity_id: 'light.office', effect: 'party' })).rejects.toThrow();
  });

  test('the panel\'s own sums: percent and back, white words, the rainbow, and only real lights hold', () => {
    expect(percentOf(255)).toBe(100);
    expect(percentOf(1)).toBe(1);
    expect(brightnessOf(100)).toBe(255);
    expect(brightnessOf(0)).toBe(1);
    expect([whiteWord(2700), whiteWord(4000), whiteWord(6000)]).toEqual(['warm', 'in between', 'cool']);
    expect(hueRgb(0)).toEqual([255, 0, 0]);
    expect(hueRgb(120)).toEqual([0, 255, 0]);
    expect(holdable({ entity_id: 'light.office', kind: 'light' })).toBe(true);
    expect(holdable({ entity_id: 'switch.side_board_socket', kind: 'switch' })).toBe(false);
  });
});
