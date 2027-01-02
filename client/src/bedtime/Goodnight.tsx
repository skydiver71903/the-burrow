/**
 * THE DÉISE (Jan 1; mockup "Goodnight"): what putting the house to bed did, and tomorrow at a glance. The wall's
 * closes by itself after a minute; the phone's when it's tapped away.
 */
import { useEffect, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import type { BedtimeResult } from '../api.ts';
import { Moon } from './Moon.tsx';
import './bedtime.css';

export const GOODNIGHT_MS = 60_000;

export function Goodnight({ result, surface, onClose }: { result: BedtimeResult; surface: 'wall' | 'phone'; onClose: () => void }): ReactElement {
  useEffect(() => {
    if (surface !== 'wall') return;
    const timer = window.setTimeout(onClose, GOODNIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [surface, onClose]);
  const t = result.tomorrow;
  const body = (
    <div className={`gn-veil gn-${surface}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="gn" role="dialog" aria-modal="true" aria-label="Goodnight">
        <header className="gn-head">
          <span className="gn-moon" aria-hidden="true"><Moon /></span>
          <span><b>Goodnight</b><i>The house is put to bed.</i></span>
        </header>
        <div className="gn-did">
          <div><b>{result.off === 0 ? 'Every candle out' : `${result.off} ${result.off === 1 ? 'candle' : 'candles'} off`}</b>
            <span>{result.kept.length ? `${result.kept.join(' and ')} left on` : 'nothing left on'}</span></div>
          {result.nest ? <div><b>Nest at {result.nest.to}°</b><span>{result.nest.from !== null && result.nest.from !== result.nest.to ? `was ${result.nest.from}°` : 'already there'}</span></div> : null}
          <div><b>{result.music.length ? 'Music stopped' : 'No music playing'}</b><span>{result.music.join(', ') || 'all quiet'}</span></div>
        </div>
        {result.problems.length ? <p className="gn-problem" role="alert">Didn't answer: {result.problems.join(', ')}. Try it from The House.</p> : null}
        <div className="gn-next">
          <div>
            <h3>Tomorrow · {t.label}</h3>
            {t.events.length ? t.events.map((e, n) => <p key={n}>{e.time ? <em>{e.time}</em> : <em>All day</em>}{e.title}</p>) : <p className="gn-quiet">Nothing on the calendar.</p>}
            {t.dinner ? <p className="gn-quiet">Dinner: {t.dinner}</p> : null}
          </div>
          {t.pets.map((p) => (
            <div key={p.name}>
              <h3>{p.name} · {timeWords(p.time)}</h3>
              {p.items.map((i) => <p key={i}>{i}</p>)}
            </div>
          ))}
        </div>
        <footer className="gn-foot">
          <span>{surface === 'wall' ? 'Closes by itself in a minute' : ''}</span>
          <button type="button" onClick={onClose}>Goodnight</button>
        </footer>
      </section>
    </div>
  );
  const home = surface === 'wall' ? document.querySelector('[data-wall="stage"]') : document.body;
  return home ? createPortal(body, home) : body;
}

/** "6:30 AM" from "06:30". */
export function timeWords(hhmm: string): string {
  const h = Number(hhmm.slice(0, 2)), m = hhmm.slice(3, 5);
  return `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}
