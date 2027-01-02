/**
 * THE DÉISE (Jan 1): bedtime's state, read every minute by whichever screen is showing it (the wall or the phone),
 * and straight away after a tap. One read at a time; every part of the screen sees the same answer.
 */
import { useEffect, useState } from 'react';
import type { BedtimeRead } from '../api.ts';

const EVERY_MS = 60_000;
type Reader = () => Promise<BedtimeRead>;
let last: BedtimeRead | null = null;
let reading: Promise<void> | null = null;
const listeners = new Set<(s: BedtimeRead | null) => void>();

export function refreshBedtime(read: Reader): Promise<void> {
  reading ??= read().then((s) => { last = s; for (const l of listeners) l(s); }).catch(() => undefined).finally(() => { reading = null; });
  return reading;
}
export function setBedtime(s: BedtimeRead): void { last = s; for (const l of listeners) l(s); }

export function useBedtime(read: Reader): BedtimeRead | null {
  const [state, setState] = useState<BedtimeRead | null>(last);
  useEffect(() => {
    listeners.add(setState);
    void refreshBedtime(read);
    const timer = window.setInterval(() => void refreshBedtime(read), EVERY_MS);
    return () => { listeners.delete(setState); window.clearInterval(timer); };
  }, [read]);
  return state;
}

/** "4 candles still lit", "1 candle still lit", "Every candle is out". */
export function litWords(n: number): string {
  return n === 0 ? 'Every candle is out' : `${n} ${n === 1 ? 'candle' : 'candles'} still lit`;
}
/** "Night Stands stays on · the Nest to 65°". */
export function planWords(s: BedtimeRead): string {
  const keep = s.kept.length ? `${s.kept.join(' and ')} ${s.kept.length === 1 ? 'stays' : 'stay'} on` : '';
  const nest = s.nest ? `the Nest to ${s.nest.night}°` : '';
  return [keep, nest].filter(Boolean).join(' · ');
}
/** "10:42 PM" from an ISO time, in the house's own clock. */
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/**
 * Tonight's moon: how far through its month (0 new, 0.5 full), how much is lit, and its name. A mean synodic month
 * from a known new moon; within a few hours, which is all a picture needs.
 */
export function moonTonight(at: number): { age: number; lit: number; waxing: boolean; name: string } {
  const SYNODIC = 29.530588853;
  const days = (at - Date.UTC(2000, 0, 6, 18, 14)) / 86_400_000;
  const age = ((days % SYNODIC) + SYNODIC) % SYNODIC / SYNODIC;
  const lit = (1 - Math.cos(2 * Math.PI * age)) / 2;
  const waxing = age < 0.5;
  const name = age < 0.03 || age > 0.97 ? 'New moon'
    : age < 0.22 ? 'Waxing crescent' : age < 0.28 ? 'First quarter' : age < 0.47 ? 'Waxing gibbous'
    : age < 0.53 ? 'Full moon' : age < 0.72 ? 'Waning gibbous' : age < 0.78 ? 'Last quarter' : 'Waning crescent';
  return { age, lit, waxing, name };
}

/** The lit part of the moon as an SVG path in a 100×100 box (radius 49), lit on the right while waxing. */
export function moonPath(lit: number, waxing: boolean): string {
  const r = 49;
  const rx = Math.abs(1 - 2 * lit) * r;
  const outer = waxing ? 1 : 0; // the lit limb: right while waxing, left while waning
  const inner = lit < 0.5 ? (waxing ? 0 : 1) : (waxing ? 1 : 0); // a crescent's edge curves in, a gibbous one out
  return `M50 1 A${r} ${r} 0 0 ${outer} 50 99 A${rx.toFixed(2)} ${r} 0 0 ${inner} 50 1Z`;
}
