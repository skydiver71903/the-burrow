/**
 * THE DÉISE (Erik, 2026-12-27: "the thermostat let's rock it"): the thermostat at the top of the phone's Today page.
 * Inside now, what it's doing, and − / + a degree a tap, gathered like the wall's (WallThermostat.tsx) and sent as one
 * change. In heat·cool (auto) the range is shown and left to the Nest app; while Home Assistant can't see the
 * thermostat, the strip isn't there. Mockup: var/mockup-thermostat-phone.html.
 */
import { useEffect, useRef, useState } from 'react';
import { api, type MapDevice } from '../api.ts';
import { insideReading } from '../wall/home/InsideTemp.tsx';
import './home-thermostat.css';

const deg = (n: number) => `${Math.round(n)}°`;
const SEND_AFTER_MS = 1200;
const READ_EVERY_MS = 30_000;

export function HomeThermostat() {
  const [devices, setDevices] = useState<readonly MapDevice[] | undefined>(undefined);
  const [asked, setAsked] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const read = () => {
      api.mapState().then((state) => { if (alive.current) setDevices(state.devices); }).catch(() => {});
    };
    read();
    const every = window.setInterval(() => { if (document.visibilityState === 'visible') read(); }, READ_EVERY_MS);
    const back = () => { if (document.visibilityState === 'visible') read(); };
    document.addEventListener('visibilitychange', back);
    return () => {
      alive.current = false;
      window.clearInterval(every);
      document.removeEventListener('visibilitychange', back);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const r = insideReading(devices);
  const device = devices?.find((d) => d.kind === 'temp' && typeof d.extra?.inside === 'number' && d.state !== 'unavailable');
  const target = r?.target ?? null;

  // Once the thermostat shows the asked set point, its own reading speaks again.
  useEffect(() => { if (asked !== null && target === asked) { setAsked(null); setSaid(''); } }, [asked, target]);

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
      api.mapThermostat(entity, next)
        .then((res) => {
          if (!alive.current) return;
          setSaid(res.ok ? `Set to ${deg(next)}` : res.message ?? 'The thermostat did not answer.');
          const fresh = res.device;
          if (res.ok && fresh) setDevices((list) => list?.map((d) => (d.entity_id === fresh.entity_id ? fresh : d)));
        })
        .catch(() => { if (alive.current) setSaid('The thermostat did not answer.'); })
        // Whatever was said, the thermostat's own reading is the truth again after a while.
        .finally(() => { timer.current = setTimeout(() => { if (alive.current) { setAsked(null); setSaid(''); } }, 20_000); });
    }, SEND_AFTER_MS);
  }

  const target2 = target === null ? '' : ` to ${deg(target)}`;
  let line;
  if (said) line = <>{said}</>;
  else if (r.range) line = <><b>Auto</b> · {Math.round(r.range[0])}–{deg(r.range[1])}<br />change the range in the Nest app</>;
  else if (r.action === 'off') line = <>The thermostat is <b>off</b></>;
  else if (r.action === 'heating') line = <><b>Heating</b>{target2}</>;
  else if (r.action === 'cooling') line = <><b>Cooling</b>{target2}</>;
  else line = <><b>Holding</b>{target2}</>;

  return (
    <section className="home-thermo" aria-label="The thermostat" data-thermo={r.action ?? 'idle'}>
      <b className="home-thermo-now" aria-label={`Inside ${Math.round(r.inside)} degrees`}>{deg(r.inside)}</b>
      <span className="home-thermo-words">
        <span className="home-thermo-k">INSIDE</span>
        <span className="home-thermo-line" role="status">{line}</span>
      </span>
      {canSet ? (
        <span className="home-thermo-set">
          <button type="button" aria-label="One degree cooler" onClick={() => nudge(-1)}>−</button>
          <output aria-label={`Set to ${shown === null ? '' : Math.round(shown)} degrees`}>{shown === null ? '' : deg(shown)}</output>
          <button type="button" aria-label="One degree warmer" onClick={() => nudge(1)}>+</button>
        </span>
      ) : null}
    </section>
  );
}
