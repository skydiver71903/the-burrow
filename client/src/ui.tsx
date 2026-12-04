import type { ReactNode } from 'react';

/** The four printed corner ornaments. Chrome only — never on a work surface. */
export function Corners() {
  const path = (
    <>
      <path d="M0 16V5C0 2 2 0 5 0h11" />
      <circle cx="5" cy="5" r="2" />
    </>
  );
  return (
    <>
      {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
        <svg key={c} className={`corner ${c}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
          {path}
        </svg>
      ))}
    </>
  );
}

/**
 * The Déise's mark: the trinity knot (triquetra), drawn as an interlaced
 * ribbon. Three arcs meet at three points; at each centre crossing one strand
 * is redrawn on top so the ribbon weaves over and under. The ribbon's edge is
 * currentColor and its middle is the ground behind it (--knot-fill, default
 * --bg), so set `color` on the parent to recolour it.
 */
const KNOT_PATH = 'M50 10 A35.38 35.38 0 0 1 15.36 70 A35.38 35.38 0 0 1 84.64 70 A35.38 35.38 0 0 1 50 10 Z';
const KNOT_OVERS = [
  'M52.63 41.92 A35.38 35.38 0 0 1 68.88 47.28',
  'M41.69 51.77 A35.38 35.38 0 0 1 38.2 35.01',
  'M55.69 56.32 A35.38 35.38 0 0 1 42.91 67.71',
];
export function TrinityKnot({ size = 48, className }: { size?: number; className?: string }) {
  const fill = { stroke: 'var(--knot-fill, var(--bg))' };
  return (
    <svg className={className} width={size} height={Math.round(size * 74 / 84)} viewBox="8 3 84 74" fill="none" aria-hidden="true" style={{ pointerEvents: 'none' }}>
      <path d={KNOT_PATH} stroke="currentColor" strokeWidth={6.6} />
      <path d={KNOT_PATH} style={fill} strokeWidth={3.4} />
      {KNOT_OVERS.map((d) => (
        <g key={d}>
          <path d={d} stroke="currentColor" strokeWidth={6.6} />
          <path d={d} style={fill} strokeWidth={3.4} />
        </g>
      ))}
    </svg>
  );
}

export function Masthead({ title, sub, small }: { title?: ReactNode; sub?: string; small?: boolean }) {
  return (
    <div className="masthead">
      <p className="wordmark" style={small ? { fontSize: 15 } : undefined}>
        {title ?? (
          <>
            <TrinityKnot className="wordmark-knot" size={28} /> The <span className="drop">Déise</span>
          </>
        )}
      </p>
      {sub ? <p className="subline">{sub}</p> : null}
      <div className="rule" />
    </div>
  );
}

export function Hero({ kicker, main, sub }: { kicker: string; main: string; sub?: string }) {
  return (
    <div className="hero">
      <Corners />
      <div className="k">{kicker}</div>
      <div className="m">{main}</div>
      {sub ? <div className="s">{sub}</div> : null}
    </div>
  );
}

/**
 * The number is what is due right now; the arc is how much of the family list
 * this person knows by heart. Two different questions, one medallion.
 */
export function Ring({ value, fraction }: { value: number; fraction: number }) {
  const c = 2 * Math.PI * 43;
  const done = Math.max(0, Math.min(1, fraction));
  return (
    <div className="ring">
      <svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
        <circle cx="48" cy="48" r="43" stroke="var(--line)" strokeWidth="4" />
        <circle
          cx="48" cy="48" r="43"
          stroke="var(--accent)" strokeWidth="4" strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - done)}
          transform="rotate(-90 48 48)"
        />
      </svg>
      <div className="rv">{value}</div>
    </div>
  );
}

export function Avatar({ glyph }: { glyph: string }) {
  return (
    <div className="avatar" aria-hidden="true">
      {glyph}
    </div>
  );
}

/** A hand-drawn flourish for the foot of a column. */
export function Flourish() {
  return (
    <svg width="190" height="18" viewBox="0 0 360 26" fill="none" stroke="var(--line)" strokeWidth="1.4" style={{ display: 'block', margin: '18px auto 6px' }} aria-hidden="true">
      <path d="M0 13h130M230 13h130" />
      <path d="M150 13c8-9 18-9 26 0-8 9-18 9-26 0zM210 13c-8-9-18-9-26 0 8 9 18 9 26 0z" />
      <circle cx="180" cy="13" r="4" />
    </svg>
  );
}

/** "1 day", not "1 days". A wall panel is read by children learning to read. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const LONG_DATE = (d: Date) =>
  d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

export const SHORT_DATE = (d: Date) =>
  d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' });
