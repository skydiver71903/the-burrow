/**
 * THE DÉISE (Erik, Jan 1: "Love 1 and 2… would really love to have both and choose"; mockups "Night sky", "Night
 * clock"): once the house is put to bed, the wall rests on the night sky (tonight's real moon, a few stars, the clock
 * small in a corner) or the night clock (dim amber, big), as Wall settings → Bedtime says. A tap gives the board;
 * two quiet minutes bring the night back. It rests in the calendar screensaver's place until 6 AM.
 */
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { BedtimeRead, WeatherPanelBlock } from '../api.ts';
import { timeWords } from './Goodnight.tsx';
import { moonPath, moonTonight } from './store.ts';
import './night.css';

export const NIGHT_IDLE_MS = 2 * 60_000;
let wantNow = false;
/** The goodnight screen has closed: the night comes straight up, without the two quiet minutes. */
export function nightNow(): void { wantNow = true; window.dispatchEvent(new Event('deise-night-now')); }

export function NightLayer({ state, weather, held }: { state: BedtimeRead; weather: WeatherPanelBlock | undefined; held: boolean }): ReactElement | null {
  const [up, setUp] = useState(false);
  const quietSince = useRef(Date.now());
  const heldRef = useRef(held);
  heldRef.current = held;
  useEffect(() => {
    const touch = () => { quietSince.current = Date.now(); };
    const now = () => { if (wantNow) { wantNow = false; setUp(true); } };
    now();
    const events = ['pointerdown', 'touchstart', 'keydown', 'wheel'] as const;
    for (const name of events) window.addEventListener(name, touch, { capture: true, passive: true });
    window.addEventListener('deise-night-now', now);
    const check = window.setInterval(() => {
      if (heldRef.current) { quietSince.current = Date.now(); return; }
      if (Date.now() - quietSince.current >= NIGHT_IDLE_MS) setUp(true);
    }, 5_000);
    return () => {
      for (const name of events) window.removeEventListener(name, touch, { capture: true });
      window.removeEventListener('deise-night-now', now);
      window.clearInterval(check);
    };
  }, []);
  if (!up) return null;
  const off = () => { quietSince.current = Date.now(); setUp(false); };
  return state.view === 'clock'
    ? <NightClock state={state} weather={weather} onTap={off} />
    : <NightSky state={state} weather={weather} onTap={off} />;
}

function useMinute(): Date {
  const [at, setAt] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setAt(new Date()), 15_000); return () => window.clearInterval(t); }, []);
  return at;
}
const hm = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/, '');

function Lines({ state, weather }: { state: BedtimeRead; weather: WeatherPanelBlock | undefined }): ReactElement {
  const next = weather?.days?.find((d) => d.day === state.tomorrow.day);
  const first = state.tomorrow.events.find((e) => e.time) ?? state.tomorrow.events[0];
  return (
    <>
      {next ? <span>Tomorrow <em>{next.high ?? '–'}°{next.word ? ` · ${next.word.toLowerCase()}` : ''}</em></span> : null}
      {first ? <span>First up <em>{first.time ? `${first.time} ` : ''}{first.title}</em></span> : null}
      {state.tomorrow.pets.map((p) => <span key={p.name}>{p.name} <em>{timeWords(p.time)}</em></span>)}
    </>
  );
}

export function NightSky({ state, weather, onTap }: { state: BedtimeRead; weather: WeatherPanelBlock | undefined; onTap: () => void }): ReactElement {
  const at = useMinute();
  const moon = moonTonight(at.getTime());
  const stars = useMemo(() => {
    let seed = 7; const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    return Array.from({ length: 220 }, (_, n) => ({ x: next() * 1920, y: next() * 860, r: next() * next() * 1.4 + 0.35, o: 0.25 + next() * 0.7, twinkle: n % 9 === 0, d: (next() * 6 + 4).toFixed(1) }));
  }, []);
  const weekday = at.toLocaleDateString('en-US', { weekday: 'long' });
  const night = at.getHours() >= 18 ? `${weekday} night` : 'The small hours';
  return (
    <button type="button" className="night night-sky" aria-label={`${hm(at)}. The house is asleep. Tap for the board.`} onClick={onTap}>
      <svg className="night-stars" viewBox="0 0 1920 1080" aria-hidden="true">
        {stars.map((s, n) => <circle key={n} cx={s.x} cy={s.y} r={s.r} style={{ opacity: s.o, animationDuration: `${s.d}s` }} className={s.twinkle ? 'is-twinkle' : undefined} />)}
      </svg>
      <span className="night-moon" aria-hidden="true">
        <svg viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="49" className="night-moon-dark" />
          {moon.lit > 0.02 ? <path d={moonPath(moon.lit, moon.waxing)} className="night-moon-lit" /> : null}
        </svg>
      </span>
      <span className="night-moon-name">{moon.name} · {Math.round(moon.lit * 100)}% lit</span>
      <span className="night-clock-small"><b>{hm(at)}</b><i>{night} · the house is asleep</i></span>
      <span className="night-lines"><Lines state={state} weather={weather} /></span>
    </button>
  );
}

export function NightClock({ state, weather, onTap }: { state: BedtimeRead; weather: WeatherPanelBlock | undefined; onTap: () => void }): ReactElement {
  const at = useMinute();
  return (
    <button type="button" className="night night-amber" aria-label={`${hm(at)}. The house is asleep. Tap for the board.`} onClick={onTap}>
      <b>{hm(at)}</b>
      <i>{at.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' })}</i>
      <span className="night-lines"><Lines state={state} weather={weather} /></span>
    </button>
  );
}
