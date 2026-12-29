import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DB } from '../../db.ts';
import type { HAState } from './ha.ts';
import { ROOMS, type MapRoom } from './rooms.ts';
import { reprojectMapEntity } from './placement-migration.ts';
import { groupMembers } from './light-panel.ts';

export type MapKind =
  | 'light'
  | 'switch'
  | 'media'
  | 'camera'
  | 'door'
  | 'motion'
  | 'temp';

export type HAAreas = Record<string, readonly string[]>;

export type MapSeedSource = {
  states: HAState[];
  areas: HAAreas;
};

export type MapSeedResult = {
  eligible: number;
  inserted: number;
  existing: number;
  placed: number;
  unsorted: number;
};

type SeedSourceOptions = {
  fromLive?: boolean;
  env?: Record<string, string | undefined>;
  fetch?: (
    input: string | URL | Request,
    init?: RequestInit,
  ) => Promise<Response>;
};

type Placement = {
  room: string;
  floor: 1 | 2;
  x: number;
  y: number;
};

const FIXTURE_STATES = join(import.meta.dir, 'fixtures', 'ha-states.json');
const FIXTURE_AREAS = join(import.meta.dir, 'fixtures', 'ha-areas.json');

const DOOR_CLASSES = new Set([
  'door',
  'garage_door',
  'opening',
  'window',
]);
const MOTION_CLASSES = new Set(['motion', 'occupancy']);

const AREA_ROOMS: Readonly<Record<string, string>> = {
  // THE DÉISE: Home Assistant's areas in this house, by the Map's rooms.
  kitchen: 'kitchen',
  dining_room: 'dining',
  dinning_room: 'dining',
  living_room: 'living',
  grounds: 'yard',
  outside: 'yard',
  yard: 'yard',
  bedroom: 'master',
  master_bedroom: 'master',
  guest_room: 'guest',
  office: 'office',
  bathroom: 'bath',
  closet: 'closet',
  hallway: 'hall',
  hall: 'hall',
};

/**
 * THE DÉISE: where each of the family's devices stands, by its Home Assistant id, as Erik placed
 * them (2026-12-04 mockup and 2026-12-09): x and y in percent of the 1067 px plan canvas. A device
 * here is placed at its spot even when Home Assistant gives it no area; anything else (the child
 * locks, the attic's two sockets until the attic is drawn) waits in the Keeper's unsorted drawer.
 */
export const DEISE_PLACEMENTS: Readonly<Record<string, Placement>> = Object.fromEntries(([
  ['switch.kitchen_kitchen_window_socket', 'kitchen', 1, 556, 82],
  ['switch.side_board_socket', 'dining', 1, 548, 192],
  ['switch.dinning_room_window_socket', 'dining', 1, 655, 252],
  ['switch.dinning_room_piano_socket', 'dining', 1, 339, 262],
  // the Arch light moved upstairs (Erik, Dec 20): the guest room, the middle of its east wall
  ['switch.dinning_room_arch_socket', 'guest', 2, 668, 429],
  ['switch.living_room_corner_light_socket', 'living', 1, 648, 612],
  ['switch.living_room_stairs_socket', 'living', 1, 400, 455],
  ['media_player.family_tv', 'living', 1, 648, 520],
  ['climate.nest_thermostat', 'living', 1, 600, 470],
  ['switch.grounds_garage_socket', 'yard', 1, 785, 470],
  ['switch.outside_channel_1_socket', 'yard', 1, 708, 300],
  ['switch.outside_channel_2_socket', 'yard', 1, 708, 345],
  ['switch.outside_channel_3_socket', 'yard', 1, 708, 390],
  ['switch.bedroom_room_tree_socket', 'master', 2, 662, 82],
  // the Echos (Alexa Devices): kitchen counter left of the window candle, the living room's corner
  // beside the corner candle, the left nightstand in the master, the desk on the office's east wall
  ['media_player.kitchen_kitchen', 'kitchen', 1, 490, 82],
  ['media_player.living_room_living_room', 'living', 1, 584, 612],
  ['media_player.bedroom_bedroom', 'master', 2, 534, 69],
  ['media_player.office_studio', 'office', 2, 665, 584],
] as const).map(([id, room, floor, sx, sy]) => [id, {
  room, floor,
  // the sketch's units to canvas percent, as tools/map/deise-house.ts draws the plan
  x: Number(((200 + (sx - 325) * 1.45) / 1067 * 100).toFixed(2)),
  y: Number(((100 + (sy - 55) * 1.45) / 1067 * 100).toFixed(2)),
}]));

/** The sketch's units to canvas percent, as DEISE_PLACEMENTS spells its spots. */
function sketchSpot(room: string, floor: 1 | 2, sx: number, sy: number): Placement {
  return {
    room, floor,
    x: Number(((200 + (sx - 325) * 1.45) / 1067 * 100).toFixed(2)),
    y: Number(((100 + (sy - 55) * 1.45) / 1067 * 100).toFixed(2)),
  };
}

/**
 * THE DÉISE: spots for devices known by their name, whatever id Home Assistant gives them. The Christmas tree
 * (Erik, Dec 20): in the living room just above the stairs candle, drawn as a tree, a lamp like the rest.
 */
const DEISE_NAMED_PLACEMENTS: readonly { name: RegExp; spot: Placement }[] = [
  { name: /christmas\s*tree/i, spot: sketchSpot('living', 1, 400, 418) },
  // the office's overhead light (Erik, Dec 29): two Tapo bulbs in one fixture, and the Home Assistant light group
  // "Office" that runs both, in the middle of the room; the bulbs either side of it, for when a parent shows them
  { name: /^office$/i, spot: sketchSpot('office', 2, 504, 588) },
  { name: /^office\s*1$/i, spot: sketchSpot('office', 2, 474, 588) },
  { name: /^office\s*2$/i, spot: sketchSpot('office', 2, 534, 588) },
];

function namedPlacement(state: HAState): Placement | undefined {
  const name = typeof state.attributes.friendly_name === 'string' ? state.attributes.friendly_name : state.entity_id.replaceAll('_', ' ');
  return DEISE_NAMED_PLACEMENTS.find((p) => p.name.test(name))?.spot;
}

/** The Arch light's spot after the move upstairs, for the one-time move of the box's own row. */
export const ARCH_LIGHT_ID = 'switch.dinning_room_arch_socket';

const ROOM_BY_ID: ReadonlyMap<string, MapRoom> = new Map(
  ROOMS.map((room) => [room.id, room]),
);

export function deriveMapKind(state: HAState): MapKind | undefined {
  const domain = state.entity_id.split('.', 1)[0];
  const deviceClass = state.attributes.device_class;
  if (domain === 'light' || domain === 'switch' || domain === 'camera') {
    return domain;
  }
  if (domain === 'media_player') return 'media';
  if (domain === 'binary_sensor' && typeof deviceClass === 'string') {
    if (DOOR_CLASSES.has(deviceClass)) return 'door';
    if (MOTION_CLASSES.has(deviceClass)) return 'motion';
  }
  if (domain === 'sensor' && deviceClass === 'temperature') return 'temp';
  // THE DÉISE: the thermostat gives its room a temperature, as a sensor would
  if (domain === 'climate') return 'temp';
  return undefined;
}

function normalizedArea(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '_')
    .replaceAll(/^_+|_+$/g, '');
}

function areaByEntity(areas: HAAreas): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const [areaName, entityIds] of Object.entries(areas)) {
    const area = normalizedArea(areaName);
    for (const entityId of entityIds) {
      if (!out.has(entityId) || out.get(entityId) === area) {
        out.set(entityId, area);
      } else {
        // Conflicting HA assignments are not a placement decision. Leave the
        // entity in the Keeper's unsorted drawer instead of guessing.
        out.set(entityId, null);
      }
    }
  }
  return out;
}

function cameraPlacement(entityId: string): Placement | undefined {
  const objectId = entityId.slice(entityId.indexOf('.') + 1);
  if (objectId === 'starter_porch' || objectId.startsWith('starter_porch_')) {
    return { room: 'porch', floor: 1, x: 52, y: 91 };
  }
  if (objectId === 'backyard' || objectId.startsWith('backyard_')) {
    return { room: 'porch', floor: 1, x: 80, y: 91 };
  }
  if (objectId === 'starter_kitchen' || objectId.startsWith('starter_kitchen_')) {
    return { room: 'kitchen', floor: 1, x: 38, y: 16 };
  }
  if (objectId.startsWith('starter_dining') || objectId.startsWith('dining')) {
    return { room: 'dining', floor: 1, x: 24, y: 32 };
  }
  if (objectId === 'starter_stairs' || objectId.startsWith('starter_stairs_')) {
    return { room: 'stairs1', floor: 1, x: 80, y: 59 };
  }
  if (objectId === 'starter_entry' || objectId.startsWith('starter_entry_')) {
    return { room: 'entry', floor: 1, x: 52, y: 80 };
  }
  if (objectId === 'starter_hallway' || objectId.startsWith('starter_hallway_')) {
    return { room: 'hallway', floor: 2, x: 52, y: 80 };
  }
  if (
    objectId === 'kids_room_1'
    || objectId.startsWith('kids_room_1_')
  ) {
    return { room: 'kids-1', floor: 2, x: 28, y: 48 };
  }
  if (objectId === 'playroom' || objectId.startsWith('playroom_') || objectId === 'study' || objectId.startsWith('study_')) {
    return { room: 'playroom', floor: 2, x: 34, y: 80 };
  }
  return undefined;
}

function stableHash(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}

function stagger(entityId: string, axis: 'x' | 'y'): number {
  const hash = stableHash(`${axis}:${entityId}`);
  return ((hash % 601) - 300) / 100;
}

function bounded(value: number): number {
  return Number(Math.max(1, Math.min(99, value)).toFixed(2));
}

function areaPlacement(area: string | null | undefined, entityId: string): Placement | undefined {
  if (!area) return undefined;
  const roomId = Object.hasOwn(AREA_ROOMS, area)
    ? AREA_ROOMS[area]
    : undefined;
  if (!roomId) return undefined;
  const room = ROOM_BY_ID.get(roomId);
  if (!room) throw new Error(`map seed names unknown room ${roomId}`);
  return {
    room: room.id,
    floor: room.floor,
    x: bounded(room.cx + stagger(entityId, 'x')),
    y: bounded(room.cy + stagger(entityId, 'y')),
  };
}

/** The name the house itself would give this entity, friendly_name first. */
/** THE DÉISE: names Erik gave a device in chat, over Home Assistant's. */
const DEISE_NAMES: Readonly<Record<string, string>> = {
  'switch.outside_channel_1_socket': 'Bush lights',
  'switch.outside_channel_2_socket': 'Outside 2',
  'switch.outside_channel_3_socket': 'Outside 3',
  'switch.grounds_garage_socket': 'Fence lights',
  'switch.side_board_socket': 'Sideboard',
  'switch.dinning_room_window_socket': 'Dining window',
  'switch.kitchen_kitchen_window_socket': 'Kitchen window',
  'media_player.family_tv': 'Sony TV',
};

export function houseDisplayName(state: HAState): string {
  const named = DEISE_NAMES[state.entity_id];
  if (named) return named;
  const friendlyName = state.attributes.friendly_name;
  // THE DÉISE (Dec 20): the tree is "Christmas tree" in the app, however its plug spells it
  if (typeof friendlyName === 'string' && /christmas\s*tree/i.test(friendlyName)) return 'Christmas tree';
  if (typeof friendlyName === 'string' && friendlyName.trim()) {
    // a smart plug's name says "Socket"; the Map names the lamp
    return friendlyName.trim().replace(/\s+socket$/i, '').replace(/\s{2,}/g, ' ');
  }
  const objectId = state.entity_id.slice(state.entity_id.indexOf('.') + 1);
  return objectId
    .split('_')
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(' ');
}

export function seedMapEntities(
  db: DB,
  states: readonly HAState[],
  areas: HAAreas,
  at = new Date(),
): MapSeedResult {
  const entityAreas = areaByEntity(areas);
  const updatedAt = at.toISOString();
  const insert = db.query(
    `INSERT INTO map_entities
       (entity_id, room, floor, x, y, kind, display_name, hidden,
        placed_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)
     ON CONFLICT(entity_id) DO NOTHING`,
  );
  const place = db.query(
    `UPDATE map_entities SET room = ?, floor = ?, x = ?, y = ?, room_x = NULL, room_y = NULL, updated_at = ?
      WHERE entity_id = ?`,
  );
  const persistedPlacement = db.query<{ room: string | null }, [string]>(
    `SELECT room
       FROM map_entities
      WHERE entity_id = ?`,
  );
  const result: MapSeedResult = {
    eligible: 0,
    inserted: 0,
    existing: 0,
    placed: 0,
    unsorted: 0,
  };

  const newGroupMembers = new Set<string>();
  db.transaction(() => {
    // THE DÉISE: a row still standing in a room of the sample house goes back to the unsorted drawer
    const rooms = [...ROOM_BY_ID.keys()];
    db.query(`UPDATE map_entities SET room = NULL, floor = NULL, x = NULL, y = NULL, room_x = NULL, room_y = NULL, updated_at = ?
      WHERE room IS NOT NULL AND room NOT IN (${rooms.map(() => '?').join(',')})`).run(updatedAt, ...rooms);
    for (const state of states) {
      const kind = deriveMapKind(state);
      if (!kind) continue;
      result.eligible += 1;
      const guessed = DEISE_PLACEMENTS[state.entity_id]
        ?? namedPlacement(state)
        ?? (kind === 'camera'
          ? cameraPlacement(state.entity_id)
            ?? areaPlacement(entityAreas.get(state.entity_id), state.entity_id)
          : areaPlacement(entityAreas.get(state.entity_id), state.entity_id));
      // a spot in a room this house does not have is no spot at all
      const placement = guessed && ROOM_BY_ID.has(guessed.room) ? guessed : undefined;

      const changes = insert.run(
        state.entity_id,
        placement?.room ?? null,
        placement?.floor ?? null,
        placement?.x ?? null,
        placement?.y ?? null,
        kind,
        houseDisplayName(state),
        updatedAt,
      ).changes;
      if (changes > 0) {
        result.inserted += 1;
        // THE DÉISE: a light group new to the map stands for its bulbs, so their own candles go away (hidden,
        // once, now: a parent can show them again at /admin → The Map, and this never hides them a second time)
        for (const member of groupMembers(state)) newGroupMembers.add(member);
      }
      else {
        result.existing += 1;
        // THE DÉISE: a row left unplaced, or placed in a room of the sample house, takes its spot here
        const was = persistedPlacement.get(state.entity_id);
        if (was && (was.room === null || !ROOM_BY_ID.has(was.room))) {
          place.run(placement?.room ?? null, placement?.floor ?? null, placement?.x ?? null, placement?.y ?? null, updatedAt, state.entity_id);
        }
      }

      const persisted = persistedPlacement.get(state.entity_id);
      if (!persisted) {
        throw new Error(`map seed could not read persisted entity ${state.entity_id}`);
      }
      if (persisted.room === null) result.unsorted += 1;
      else result.placed += 1;
    }
    const hide = db.query('UPDATE map_entities SET hidden = 1, updated_at = ? WHERE entity_id = ? AND kind = \'light\'');
    for (const member of newGroupMembers) hide.run(updatedAt, member);
  })();

  return result;
}

function statesFrom(value: unknown, source: string): HAState[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${source} returned no Home Assistant states`);
  }
  for (const candidate of value) {
    if (
      !candidate
      || typeof candidate !== 'object'
      || typeof candidate.entity_id !== 'string'
      || typeof candidate.state !== 'string'
      || !candidate.attributes
      || typeof candidate.attributes !== 'object'
      || Array.isArray(candidate.attributes)
    ) {
      throw new Error(`${source} returned a malformed Home Assistant state`);
    }
  }
  return value as HAState[];
}

/** The curated area→entity map every seed and refresh places against. */
export function mapSeedAreas(): HAAreas {
  return fixtureAreas();
}

function fixtureAreas(): HAAreas {
  const parsed = JSON.parse(readFileSync(FIXTURE_AREAS, 'utf8')) as {
    areas?: unknown;
  };
  if (
    !parsed.areas
    || typeof parsed.areas !== 'object'
    || Array.isArray(parsed.areas)
    || Object.keys(parsed.areas).length === 0
  ) {
    throw new Error('map area fixture has no areas');
  }
  for (const entityIds of Object.values(parsed.areas)) {
    if (
      !Array.isArray(entityIds)
      || entityIds.some((entityId) => typeof entityId !== 'string')
    ) {
      throw new Error('map area fixture is malformed');
    }
  }
  return parsed.areas as HAAreas;
}

function fixtureStates(): HAState[] {
  return statesFrom(
    JSON.parse(readFileSync(FIXTURE_STATES, 'utf8')),
    'map state fixture',
  );
}

export async function loadMapSeedSource(
  options: SeedSourceOptions = {},
): Promise<MapSeedSource> {
  const areas = fixtureAreas();
  if (!options.fromLive) {
    return { states: fixtureStates(), areas };
  }

  const env = options.env ?? process.env;
  const baseUrl = env.BURROW_HASS_URL;
  const token = env.BURROW_HASS_TOKEN;
  if (!baseUrl || !token) {
    throw new Error('Home Assistant configuration is incomplete');
  }
  const base = new URL(baseUrl);
  if (base.protocol !== 'http:' && base.protocol !== 'https:') {
    throw new Error('Home Assistant URL must use http or https');
  }
  if (base.username || base.password) {
    throw new Error('Home Assistant URL must not contain credentials');
  }
  const response = await (options.fetch ?? fetch)(
    new URL('/api/states', base.origin),
    {
      headers: { authorization: `Bearer ${token}` },
      redirect: 'error',
    },
  );
  if (!response.ok) {
    throw new Error(`Home Assistant states request failed (${response.status})`);
  }
  const states = statesFrom(await response.json(), 'Home Assistant');
  return { states, areas };
}

async function runCli(): Promise<void> {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== '--from-live');
  if (unknown.length) {
    throw new Error('usage: bun server/modules/map/seed.ts [--from-live]');
  }
  const source = await loadMapSeedSource({
    fromLive: args.includes('--from-live'),
  });
  const [{ defaultDbPath, openDb }, { allMigrations }] = await Promise.all([
    import('../../db.ts'),
    import('../index.ts'),
  ]);
  const db = openDb(defaultDbPath(), allMigrations());
  try {
    const result = seedMapEntities(db, source.states, source.areas);
    console.log(
      `Map seed: ${result.inserted} added, ${result.existing} kept, `
      + `${result.placed} placed, ${result.unsorted} unsorted.`,
    );
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  await runCli().catch((error) => {
    console.error(error instanceof Error ? error.message : 'map seed failed');
    process.exitCode = 1;
  });
}
