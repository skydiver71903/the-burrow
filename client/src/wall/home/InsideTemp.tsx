/**
 * THE DÉISE (Erik, 2026-12-12): the house's own temperature in the header, beside the weather: the thermostat's
 * reading now and what it's doing ("Heating to 70°"). It comes from the Map block the wall already reads (the
 * thermostat is a `temp` device carrying `extra.inside`); with no thermostat reading it draws nothing. A tap opens
 * THE HOUSE, where the thermostat sits on the map.
 */
import type { MapDevice } from '../../api.ts';

/** The thermostat's reading, if the map holds one. */
export function insideReading(devices: readonly MapDevice[] | undefined): { inside: number; target: number | null; range: [number, number] | null; action: string | null } | null {
  const t = devices?.find((d) => d.kind === 'temp' && typeof d.extra?.inside === 'number' && d.state !== 'unavailable');
  if (!t?.extra || typeof t.extra.inside !== 'number') return null;
  const range: [number, number] | null = typeof t.extra.low === 'number' && typeof t.extra.high === 'number' ? [t.extra.low, t.extra.high] : null;
  return { inside: t.extra.inside, target: typeof t.extra.target === 'number' ? t.extra.target : null, range, action: t.extra.action ?? (t.state === 'off' ? 'off' : null) };
}

const deg = (n: number) => `${Math.round(n)}°`;

function doing(r: NonNullable<ReturnType<typeof insideReading>>): string | null {
  const to = r.target === null ? '' : ` to ${deg(r.target)}`;
  if (r.action === 'heating') return `Heating${to}`;
  if (r.action === 'cooling') return `Cooling${to}`;
  if (r.action === 'off') return 'Off';
  if (r.range) return `Set ${Math.round(r.range[0])}–${deg(r.range[1])}`;
  return r.target === null ? null : `Set to ${deg(r.target)}`;
}

export function InsideTemp({ devices, onOpen }: { devices: readonly MapDevice[] | undefined; onOpen?: () => void }) {
  const r = insideReading(devices);
  if (!r) return null;
  const line = doing(r);
  const said = `Inside ${Math.round(r.inside)} degrees${line ? `, ${line.toLowerCase()}` : ''}`;
  return (
    <button type="button" className="wall-in" data-in={r.action ?? 'idle'} aria-label={`${said}. Open the house`} onClick={onOpen}>
      <svg className="wall-in-mark" viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
        <path d="M6 19 20 7l14 12M10 16v17h20V16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
        <path d="M17 33v-8h6v8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
      </svg>
      <b className="wall-in-temp" aria-hidden="true">{deg(r.inside)}</b>
      <span className="wall-in-words" aria-hidden="true">
        <span>Inside</span>
        {line ? <span className="wall-in-more">{line}</span> : null}
      </span>
    </button>
  );
}
