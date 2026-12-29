/**
 * THE DÉISE (Erik, Dec 29): a light's own panel, opened by pressing and holding its candle on the wall
 * or the phone. Brightness, warm-to-cool white and colour, for a light on the map, or for one bulb of a
 * light group on the map (Home Assistant's group lists its bulbs in `entity_id`), so "Just one bulb"
 * reaches a bulb whose own candle is hidden. The wall and the phone share this file; only their fences differ.
 */
import type { DB } from '../../db.ts';
import type { HAState, HomeAssistantClient } from '../../ha.ts';
import { badRequest, HttpError, notFound } from '../../lib/http.ts';
import { lightControlExtra } from './capabilities.ts';

const LIGHT_ID = /^light\.[a-z0-9_]{1,120}$/;

export type LightPanelBulb = { entity_id: string; name: string; state: string };
export type LightPanelView = {
  entity_id: string;
  name: string;
  state: string;
  /** 1–255, Home Assistant's scale; null when off or not dimmable. */
  brightness: number | null;
  rgb_color: [number, number, number] | null;
  color_temp_kelvin: number | null;
  /** 'color_temp' when the light is showing white, a colour mode otherwise. */
  color_mode: string | null;
  capabilities: ReturnType<typeof lightControlExtra>['capabilities'];
  /** A group's bulbs, each changeable alone; empty for a single bulb. */
  members: LightPanelBulb[];
  /** For one bulb opened from its group: the group, to go back to both. */
  group: { entity_id: string; name: string } | null;
};

/** The bulbs a Home Assistant light group lists, lights only. */
export function groupMembers(state: HAState | undefined): string[] {
  const raw = state?.attributes.entity_id;
  if (!Array.isArray(raw) || raw.length > 16) return [];
  return [...new Set(raw.filter((id): id is string => typeof id === 'string' && LIGHT_ID.test(id)))];
}

type Row = { entity_id: string; display_name: string; hidden: number; room: string | null };

function nameOf(db: DB, ha: HomeAssistantClient, entityId: string): string {
  const row = db.query<{ display_name: string }, [string]>('SELECT display_name FROM map_entities WHERE entity_id = ?').get(entityId);
  const friendly = ha.getState(entityId)?.attributes.friendly_name;
  return row?.display_name ?? (typeof friendly === 'string' ? friendly.slice(0, 80) : entityId);
}

/** The lights drawn on the map: a candle someone can hold. */
function shownLights(db: DB): Row[] {
  return db.query<Row, []>(
    `SELECT entity_id, display_name, hidden, room FROM map_entities
      WHERE kind = 'light' AND hidden = 0 AND room IS NOT NULL AND floor IS NOT NULL AND x IS NOT NULL AND y IS NOT NULL`,
  ).all();
}

/**
 * The light a panel may show or change: one drawn on the map, or a bulb of a group drawn on the map.
 * Anything else is not found, the same answer for a light that does not exist as for one kept off the map.
 */
export function lightTarget(db: DB, ha: HomeAssistantClient, entityId: unknown): { entity_id: string; group: string | null } {
  if (typeof entityId !== 'string' || !LIGHT_ID.test(entityId)) throw badRequest('entity_id is required');
  const shown = shownLights(db);
  if (shown.some(row => row.entity_id === entityId)) return { entity_id: entityId, group: null };
  const group = shown.find(row => groupMembers(ha.getState(row.entity_id)).includes(entityId));
  if (group && ha.getState(entityId)) return { entity_id: entityId, group: group.entity_id };
  throw notFound('No such light on the map.');
}

export function lightPanelView(db: DB, ha: HomeAssistantClient, entityId: unknown): LightPanelView {
  const target = lightTarget(db, ha, entityId);
  const state = ha.getState(target.entity_id);
  const extra = lightControlExtra(state);
  const mode = state?.attributes.color_mode;
  const members = target.group ? [] : groupMembers(state)
    .filter(id => ha.getState(id))
    .map(id => ({ entity_id: id, name: nameOf(db, ha, id), state: ha.getState(id)?.state ?? 'unavailable' }));
  return {
    entity_id: target.entity_id,
    name: nameOf(db, ha, target.entity_id),
    state: state?.state ?? 'unavailable',
    brightness: state?.state === 'on' ? extra.brightness : null,
    rgb_color: extra.rgb_color,
    color_temp_kelvin: extra.color_temp_kelvin,
    color_mode: typeof mode === 'string' ? mode.slice(0, 20) : null,
    capabilities: extra.capabilities,
    members,
    group: target.group ? { entity_id: target.group, name: nameOf(db, ha, target.group) } : null,
  };
}

const SETTING_KEYS = ['entity_id', 'state', 'brightness', 'rgb_color', 'color_temp_kelvin'];

/**
 * Change a light from its panel: on or off, or on with a brightness and either a colour or a white.
 * Checked against what the bulb says it can do before the house hears anything.
 */
export async function setLightFromPanel(
  db: DB,
  ha: HomeAssistantClient,
  actor: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; outcome?: 'confirmed' | 'unknown'; reason?: string; message?: string; light?: LightPanelView }> {
  if (Object.keys(body).some(key => !SETTING_KEYS.includes(key))) throw badRequest('That light setting is not available.');
  const target = lightTarget(db, ha, body.entity_id);
  const live = ha.getState(target.entity_id);
  if (!ha.getSync().fresh || !live || ['unavailable', 'unknown'].includes(live.state)) {
    throw new HttpError(503, 'That light is not answering right now.', 'unavailable');
  }
  const hasBrightness = body.brightness !== undefined;
  const hasRgb = body.rgb_color !== undefined;
  const hasTemp = body.color_temp_kelvin !== undefined;
  if (body.state !== undefined && body.state !== 'on' && body.state !== 'off') throw badRequest('state must be on or off');
  if (body.state === undefined && !hasBrightness && !hasRgb && !hasTemp) throw badRequest('Choose a light setting.');
  if (body.state === 'off' && (hasBrightness || hasRgb || hasTemp)) throw badRequest('Light settings can only be combined with on.');
  if (hasRgb && hasTemp) throw badRequest('Choose a colour or a white, not both.');
  const caps = lightControlExtra(live).capabilities;
  const data: Record<string, unknown> = {};
  if (hasBrightness) {
    if (!caps.brightness || !Number.isInteger(body.brightness) || Number(body.brightness) < 1 || Number(body.brightness) > 255) throw badRequest('That light does not dim that way.');
    data.brightness = body.brightness;
  }
  if (hasRgb) {
    const rgb = body.rgb_color;
    if (!caps.rgb_color || !Array.isArray(rgb) || rgb.length !== 3 || rgb.some(value => !Number.isInteger(value) || value < 0 || value > 255)) throw badRequest('That light does not do colours.');
    data.rgb_color = rgb;
  }
  if (hasTemp) {
    const value = body.color_temp_kelvin;
    if (!caps.color_temp_kelvin || !Number.isInteger(value)) throw badRequest('That light does not do warm and cool white.');
    // a look asks for a white the bulb may not reach: the nearest it can
    data.color_temp_kelvin = Math.min(caps.max_color_temp_kelvin ?? 6_500, Math.max(caps.min_color_temp_kelvin ?? 2_000, Number(value)));
  }
  const desired = body.state === 'off' ? 'off' : 'on';
  let ok = true;
  let outcome: 'confirmed' | 'unknown' = 'unknown';
  let reason: string | undefined;
  let message: string | undefined;
  try {
    const command = await ha.callService(actor, target.entity_id, 'light', desired === 'off' ? 'turn_off' : 'turn_on', {
      ...(Object.keys(data).length ? { data } : {}), desiredState: desired,
    });
    if (command.ok) {
      outcome = command.state?.state === desired
        && (!hasBrightness || command.state.attributes.brightness === data.brightness) ? 'confirmed' : 'unknown';
    } else {
      ok = false; reason = command.reason; message = command.message;
    }
  } catch {
    outcome = 'unknown';
  }
  return ok
    ? { ok, outcome, light: lightPanelView(db, ha, target.entity_id) }
    : { ok, reason, message };
}
