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
      {frame === 'memorial' ? <Flags /> : null}
      {frame === 'halloween' ? <Pumpkins /> : null}
      {frame === 'thanksgiving' ? <Turkeys /> : null}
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

/** Memorial Day: little flags round the edge, waving gently. */
function Flags() {
  const flags = ring(70, 19).filter((p) => !(p.side === 'bottom' && Math.abs(p.x - STAGE_W / 2) < 200));
  return (
    <>
      {flags.map((p) => (
        <span key={p.i} className="wall-frame-flagpole" style={{ left: px(p.x - 17), top: px(p.y - 11), animationDelay: `${-(p.i % 6) * 0.5}s` }}>
          <span className="wall-frame-flagpole-canton" />
        </span>
      ))}
      <span className="wall-frame-words wall-frame-words-bottom">REMEMBER &amp; HONOR</span>
    </>
  );
}

/** Halloween: jack-o'-lanterns, glowing. */
function Pumpkins() {
  const pumpkins = ring(62, 18).filter((p) => !(p.side === 'bottom' && Math.abs(p.x - STAGE_W / 2) < 200));
  return (
    <>
      {pumpkins.map((p) => (
        <span key={p.i} className="wall-frame-pumpkin" style={{ left: px(p.x - 16), top: px(p.y - 15), animationDelay: `${-(p.i % 7) * 0.37}s` }}>
          <svg viewBox="0 0 32 30" width="32" height="30">
            <path d="M16 6 Q17 2 20 1" stroke="var(--fest-green-deep)" strokeWidth="2.6" fill="none" strokeLinecap="round" />
            <ellipse cx="10" cy="18" rx="8" ry="10" fill="var(--fest-orange)" />
            <ellipse cx="22" cy="18" rx="8" ry="10" fill="var(--fest-orange)" />
            <ellipse cx="16" cy="18" rx="8" ry="11" fill="var(--fest-pumpkin)" />
            {p.i % 2 === 0 ? (
              <g fill="var(--fest-candle)">
                <path d="M9 15 L12 12 L13 16 Z" /><path d="M23 15 L20 12 L19 16 Z" />
                <path d="M9 21 Q16 27 23 21 L20 22 L18 20 L16 22 L14 20 L12 22 Z" />
              </g>
            ) : null}
          </svg>
        </span>
      ))}
      <span className="wall-frame-words wall-frame-words-bottom wall-frame-spooky">HAPPY HALLOWEEN</span>
    </>
  );
}

const LEAVES = ['var(--fest-orange)', 'var(--fest-red)', 'var(--fest-gold)', 'var(--fest-brown)'];

/** Thanksgiving: turkeys, with autumn leaves between. */
function Turkeys() {
  const spots = ring(48, 19).filter((p) => !(p.side === 'bottom' && Math.abs(p.x - STAGE_W / 2) < 220));
  return (
    <>
      {spots.map((p) => (p.i % 2 === 0 ? (
        <span key={p.i} className="wall-frame-turkey" style={{ left: px(p.x - 17), top: px(p.y - 16), animationDelay: `${-(p.i % 5) * 0.4}s` }}>
          <svg viewBox="0 0 34 32" width="34" height="32">
            <g>
              <ellipse cx="17" cy="14" rx="15" ry="12" fill="var(--fest-red)" />
              <ellipse cx="17" cy="15" rx="12" ry="9.5" fill="var(--fest-orange)" />
              <ellipse cx="17" cy="16" rx="9" ry="7" fill="var(--fest-gold)" />
            </g>
            <ellipse cx="17" cy="21" rx="7" ry="8" fill="var(--fest-brown)" />
            <circle cx="17" cy="12" r="4" fill="var(--fest-brown)" />
            <path d="M17 13 L19.5 14.5 L17 15.5 Z" fill="var(--fest-gold)" />
            <path d="M16 15 Q15 18 16.5 19" stroke="var(--fest-red)" strokeWidth="1.8" fill="none" strokeLinecap="round" />
            <circle cx="16" cy="11" r="0.9" fill="var(--fest-ink)" />
          </svg>
        </span>
      ) : (
        <span key={p.i} className="wall-frame-leaf" style={{ left: px(p.x - 7), top: px(p.y - 7), background: LEAVES[p.i % 4], transform: `rotate(${(p.i * 41) % 360}deg)` }} />
      )))}
      <span className="wall-frame-words wall-frame-words-bottom">HAPPY THANKSGIVING</span>
    </>
  );
}
