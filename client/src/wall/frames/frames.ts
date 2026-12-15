/**
 * THE DÉISE: holiday frames around the wall's edge (Erik, Dec 14: "a frame around the outside of like
 * Christmas lights"; mockups approved the same night: "Love it. All looks great."). Only the strip of
 * ground outside the cards changes; the frame sits behind everything and catches no taps.
 */
export type HolidayFrame = 'christmas' | 'newyear' | 'stpatricks' | 'july4';

/** Which frame a house day (YYYY-MM-DD) wears, if any. */
export function frameFor(day: string): HolidayFrame | null {
  const md = day.slice(5);
  if (md >= '12-01' && md <= '12-26') return 'christmas';
  if (md >= '12-27' || md <= '01-02') return 'newyear';
  if (md >= '03-10' && md <= '03-17') return 'stpatricks';
  if (md >= '07-01' && md <= '07-05') return 'july4';
  return null;
}

/** The year New Year's greets: the coming one in late December, this one on Jan 1–2. */
export function newYearOf(day: string): number {
  const year = Number(day.slice(0, 4));
  return day.slice(5) >= '12-01' ? year + 1 : year;
}

export const STAGE_W = 1920;
export const STAGE_H = 1080;

export type RingPoint = { x: number; y: number; side: 'top' | 'right' | 'bottom' | 'left'; i: number };

/** Points every `step` px round the stage, `inset` px in from its edge, clockwise from the top-left. */
export function ring(step: number, inset: number): RingPoint[] {
  const m = inset;
  const sides: [number, number, number, number, RingPoint['side']][] = [
    [m, m, STAGE_W - m, m, 'top'], [STAGE_W - m, m, STAGE_W - m, STAGE_H - m, 'right'],
    [STAGE_W - m, STAGE_H - m, m, STAGE_H - m, 'bottom'], [m, STAGE_H - m, m, m, 'left'],
  ];
  const out: RingPoint[] = [];
  for (const [x1, y1, x2, y2, side] of sides) {
    const n = Math.round(Math.hypot(x2 - x1, y2 - y1) / step);
    for (let k = 0; k < n; k++) out.push({ x: x1 + (x2 - x1) * k / n, y: y1 + (y2 - y1) * k / n, side, i: out.length });
  }
  return out;
}
