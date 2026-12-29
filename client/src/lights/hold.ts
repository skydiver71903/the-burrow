/**
 * THE DÉISE (Erik, Dec 29): press and hold a light's candle to open its panel; a tap still turns it on or off.
 * The map's shell says who listens for a hold (useLightHold); the candles look it up when a press
 * becomes a hold. No hook in a candle: the map's own tests call its candles as plain functions.
 */
import { useEffect, type MouseEvent, type PointerEvent } from 'react';
import type { MapDevice } from '../api.ts';

/** How long a press must last to be a hold, in milliseconds. */
export const LIGHT_HOLD_MS = 550;

type OnHold = (device: MapDevice) => void;
/** The shell listening now: called with the light whose candle was held. Null: holding does nothing. */
let listening: OnHold | null = null;

/** A map's shell listens for holds while it is on screen. */
export function useLightHold(onHold: OnHold): void {
  useEffect(() => {
    listening = onHold;
    return () => { if (listening === onHold) listening = null; };
  }, [onHold]);
}

/** A light Home Assistant can dim or colour: only `light.` entities, never a smart plug. */
export function holdable(device: Pick<MapDevice, 'entity_id' | 'kind'>): boolean {
  return device.kind === 'light' && device.entity_id.startsWith('light.');
}

/** The press in progress: one for every candle (only one finger presses a candle at a time). */
type HoldState = { timer: ReturnType<typeof setTimeout> | null; held: boolean; x: number; y: number; pressing: boolean };
const hold: HoldState = { timer: null, held: false, x: 0, y: 0, pressing: false };

function stop() {
  if (hold.timer) clearTimeout(hold.timer);
  hold.timer = null;
  hold.pressing = false;
}

/** The pointer handlers for one candle, or none when it is not a dimmable light. */
export function holdHandlers(device: MapDevice) {
  if (!holdable(device)) return {};
  return {
    onPointerDown: (event: PointerEvent) => {
      const x = event.clientX; const y = event.clientY;
      stop();
      Object.assign(hold, { held: false, x, y, pressing: true });
      if (!listening) return;
      hold.timer = setTimeout(() => {
        hold.timer = null; hold.pressing = false;
        if (listening) { hold.held = true; listening(device); }
      }, LIGHT_HOLD_MS);
    },
    onPointerMove: (event: PointerEvent) => {
      const x = event.clientX; const y = event.clientY;
      // a finger that slides is scrolling or dragging, not holding
      if (hold.pressing && Math.hypot(x - hold.x, y - hold.y) > 14) stop();
    },
    onPointerUp: () => stop(),
    onPointerCancel: () => stop(),
    onPointerLeave: () => stop(),
    onContextMenu: (event: MouseEvent) => event.preventDefault(),
  };
}

/** True once, right after a hold opened the panel: the click the browser sends on lifting is not a tap. */
export function tookHold(): boolean {
  if (!hold.held) return false;
  hold.held = false;
  return true;
}
