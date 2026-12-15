/** THE DÉISE: the holiday frame (frames.ts says when and why). Pure decoration: aria-hidden, no taps. */
import type { CSSProperties } from 'react';
import { frameFor, newYearOf, ring, STAGE_W, type HolidayFrame as Frame } from './frames.ts';
import './frames.css';

const px = (n: number) => `${Math.round(n * 10) / 10}px`;
const twinkle = (i: number) => `wall-frame-t${i % 3}`;

export function HolidayFrame({ day }: { day: string }) {
  const frame = frameFor(day);
  if (!frame) return null;
  return (
    <div className="wall-frame" data-wall-frame={frame} aria-hidden="true">
      {frame === 'christmas' ? <Lights /> : null}
      {frame === 'newyear' ? <NewYear year={newYearOf(day)} /> : null}
      {frame === 'stpatricks' ? <Shamrocks /> : null}
      {frame === 'july4' ? <July4 /> : null}
    </div>
  );
}

const BULBS = ['var(--fest-red)', 'var(--fest-gold)', 'var(--fest-green)', 'var(--fest-blue)', 'var(--fest-orange)'];
const TURN = { top: 0, right: -90, bottom: 180, left: 90 } as const;

function Lights() {
  return (
    <>
      <span className="wall-frame-cord" />
      {ring(64, 21).map((p) => {
        const c = BULBS[p.i % BULBS.length];
        const style: CSSProperties = {
          left: px(p.x - 8), top: px(p.side === 'bottom' ? p.y - 22 : p.side === 'top' ? p.y - 6 : p.y - 11),
          background: c, color: c, transform: `rotate(${TURN[p.side]}deg)`,
        };
        return <span key={p.i} className={`wall-frame-bulb ${twinkle(p.i)}`} style={style} />;
      })}
    </>
  );
}

const SPARKS = ['var(--fest-gold)', 'var(--fest-silver)', 'var(--fest-champagne)', 'var(--fest-gold-deep)'];
const BITS = ['wall-frame-dot', 'wall-frame-dash', 'wall-frame-fleck', 'wall-frame-stick'];

function NewYear({ year }: { year: number }) {
  const bits = ring(26, 16).filter((p) => !((p.side === 'top' || p.side === 'bottom') && Math.abs(p.x - STAGE_W / 2) < 230));
  return (
    <>
      {bits.map((p) => {
        const c = SPARKS[p.i % SPARKS.length];
        const j = ((p.i * 37) % 13) - 6;
        const across = p.side === 'top' || p.side === 'bottom';
        const style: CSSProperties = {
          left: px(p.x + (across ? 0 : j) - 6), top: px(p.y + (across ? j : 0) - 6),
          background: c, color: c, transform: `rotate(${(p.i * 29) % 180}deg)`,
        };
        return <span key={p.i} className={`wall-frame-bit ${BITS[p.i % 4]} ${twinkle(p.i)}`} style={style} />;
      })}
      <span className="wall-frame-words wall-frame-words-top">✦ {year} ✦</span>
      <span className="wall-frame-words wall-frame-words-bottom">✦ HAPPY NEW YEAR ✦</span>
    </>
  );
}

const GREENS = ['var(--fest-green)', 'var(--fest-green-deep)', 'var(--fest-green-light)'];

function Shamrocks() {
  const leaves = ring(58, 18).filter((p) => !(p.side === 'bottom' && Math.abs(p.x - STAGE_W / 2) < 250));
  return (
    <>
      {leaves.map((p) => (
        <span
          key={p.i}
          className="wall-frame-shamrock"
          style={{ left: px(p.x - 15), top: px(p.y - 15), color: GREENS[p.i % 3], animationDuration: `${3 + (p.i % 3)}s`, animationDelay: `${-(p.i % 5) * 0.6}s` }}
        >
          <svg viewBox="0 0 30 30" width="30" height="30">
            <g fill="currentColor"><circle cx="15" cy="8.5" r="6" /><circle cx="8" cy="15" r="6" /><circle cx="22" cy="15" r="6" /><circle cx="11" cy="9.5" r="3.6" /><circle cx="19" cy="9.5" r="3.6" /></g>
            <path d="M15 16 Q16 23 20 28" stroke="currentColor" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          </svg>
        </span>
      ))}
      <span className="wall-frame-words wall-frame-words-bottom wall-frame-irish">Lá Fhéile Pádraig sona daoibh!</span>
    </>
  );
}

const RWB = ['var(--fest-red)', 'var(--fest-white)', 'var(--fest-blue)'];
const CORNERS: [number, number, string][] = [[22, 22, 'var(--fest-red)'], [1898, 22, 'var(--fest-blue)'], [22, 1058, 'var(--fest-white)'], [1898, 1058, 'var(--fest-red)']];

function July4() {
  const flags = Array.from({ length: STAGE_W / 40 }, (_, i) => i);
  return (
    <>
      {flags.map((i) => <span key={`f${i}`} className="wall-frame-flag" style={{ left: px(i * 40), color: RWB[i % 3] }} />)}
      {ring(56, 20).filter((p) => p.side !== 'top').map((p) => (
        <span key={`s${p.i}`} className={`wall-frame-star ${twinkle(p.i)}`} style={{ left: px(p.x - 10), top: px(p.y - 13), color: RWB[p.i % 3] }}>★</span>
      ))}
      {CORNERS.map(([x, y, c], k) => (
        <span key={`b${k}`} className="wall-frame-burst" style={{ left: px(x - 70), top: px(y - 70), color: c, animationDelay: `${-k * 0.65}s` }}>
          {Array.from({ length: 12 }, (_, i) => <span key={i} style={{ transform: `rotate(${i * 30}deg)` }} />)}
        </span>
      ))}
    </>
  );
}
