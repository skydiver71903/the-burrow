/**
 * THE DÉISE (Erik, 2026-12-12): the thermostat on THE HOUSE's left page, big enough to read across the kitchen,
 * with − and + to move its set point a degree a tap. Taps gather for a moment and go to the house as one change;
 * the number shows what was asked until the thermostat says it took it. In heat·cool (auto) the range is shown and
 * left to the Nest app; with the thermostat off there is nothing to set.
 */
import { useEffect, useRef, useState } from 'react';
import { api, type MapDevice } from '../../api.ts';
import { insideReading } from '../home/InsideTemp.tsx';

const deg = (n: number) => `${Math.round(n)}°`;
const SEND_AFTER_MS = 1200;

export function WallThermostat({ devices, room }: { devices: readonly MapDevice[]; room: string | null }) {
  const r = insideReading(devices);
  const device = devices.find((d) => d.kind === 'temp' && typeof d.extra?.inside === 'number');
  const [asked, setAsked] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const target = r?.target ?? null;

  // Once the house shows the asked set point, the reading speaks for itself again.
  useEffect(() => { if (asked !== null && target === asked) { setAsked(null); setSaid(''); } }, [asked, target]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  if (!r || !device) return null;
  const shown = asked ?? target;
  const canSet = target !== null && r.action !== 'off' && !r.range;

  function nudge(by: number) {
    const from = asked ?? target;
    if (from === null || !device) return;
    const next = Math.min(85, Math.max(55, Math.round(from) + by));
    const entity = device.entity_id;
    setAsked(next);
    setSaid(`Setting ${deg(next)}…`);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api.panelThermostat(entity, next)
        .then((res) => setSaid(res.ok ? `Set to ${deg(next)}` : res.message ?? 'The thermostat did not answer.'))
        .catch(() => setSaid('The thermostat did not answer.'))
        // Whatever was said, the thermostat's own reading is the truth again after a while.
        .finally(() => { timer.current = setTimeout(() => { setAsked(null); setSaid(''); }, 20_000); });
    }, SEND_AFTER_MS);
  }

  const doing = r.action === 'heating' ? 'Heating' : r.action === 'cooling' ? 'Cooling' : 'Holding steady';
  const line = said || (r.range ? `Auto · ${Math.round(r.range[0])}–${deg(r.range[1])}` : r.action === 'off' ? 'The thermostat is off' : doing);
  return (
    <section className="wall-map-sec wall-map-thermo" aria-label="The thermostat" data-thermo={r.action ?? 'idle'}>
      <h3><span>THERMOSTAT</span><em>{room ?? 'the house'}</em></h3>
      <div className="wall-map-thermo-row">
        <b className="wall-map-thermo-now" aria-label={`Inside ${Math.round(r.inside)} degrees`}>{deg(r.inside)}</b>
        <span className="wall-map-thermo-words"><span>inside now</span><span className="wall-map-thermo-line" role="status">{line}</span></span>
        {canSet ? (
          <span className="wall-map-thermo-set">
            <button type="button" aria-label="One degree cooler" onClick={() => nudge(-1)}>−</button>
            <b aria-label={`Set to ${shown === null ? '' : Math.round(shown)} degrees`}>{shown === null ? '' : deg(shown)}</b>
            <button type="button" aria-label="One degree warmer" onClick={() => nudge(1)}>+</button>
          </span>
        ) : null}
      </div>
    </section>
  );
}
