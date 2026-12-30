/**
 * THE DÉISE (Erik, 2026-12-30; mockups "Birthday takeover"): on someone's birthday, the animals' too, the home board
 * is theirs: their picture, "Breithlá sona duit", and who it's from. Up from 6 AM; a tap gives the board, and after
 * ten quiet minutes it's back, in the calendar screensaver's place. It rests at night (9 PM to 6 AM), and lies under
 * the timers and the dog's reminder.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BirthdayToday, CarePet } from '../../api.ts';
import { saverDue } from '../front/calendar-saver.ts';
import { FRONT_IDLE_MS } from '../front/front.ts';
import { FrontTimerHoldsGate, useFrontTimerHolds } from '../front/timers-read.ts';
import { useWallHeld } from '../hold.ts';
import { usePersonFace } from '../people/faces.tsx';
import './birthday.css';

const EACH_MS = 20_000;
export const birthdayHours = (now: Date): boolean => now.getHours() >= 6 && now.getHours() < 21;

/** The day it was last tapped away on, so a trip through a door doesn't bring it straight back. */
let tappedAwayOn = '';

const NUMBERS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];

export function birthdayLine(b: BirthdayToday): string {
  if (b.kind === 'person') {
    const from = b.from.length > 1 ? `${b.from.slice(0, -1).join(', ')} and ${b.from[b.from.length - 1]}` : b.from[0];
    return from ? `With love from ${from}.` : 'With love from everyone at home.';
  }
  const best = `the best ${b.pronoun === 'she' ? 'girl' : 'boy'} in Bethlehem.`;
  return b.years ? `${NUMBERS[b.years] ?? b.years} ${b.years === 1 ? 'year' : 'years'} old today, and still ${best}` : `Still ${best}`;
}

const COLOURS = ['var(--fest-gold)', 'var(--fest-blue)', 'var(--fest-white)', 'var(--fest-orange)', 'var(--fest-champagne)'];
/** The same scatter every time: round the edge, never behind the words. */
function confetti() {
  const out: { x: number; y: number; c: string; r: number; long: boolean }[] = [];
  let seed = 7;
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  while (out.length < 90) {
    const x = next() * 1920, y = next() * 1080;
    if (x > 90 && x < 1830 && y > 90 && y < 990) continue;
    if (y > 1000 && x > 740 && x < 1180) continue;
    out.push({ x: Math.round(x), y: Math.round(y), c: COLOURS[Math.floor(next() * COLOURS.length)]!, r: Math.round(next() * 180), long: next() < 0.7 });
  }
  return out;
}

type Props = { birthdays: readonly BirthdayToday[]; day: string; patActive: boolean; pets: readonly CarePet[] };
export function BirthdayTakeover(props: Props) {
  return <FrontTimerHoldsGate><Takeover {...props} /></FrontTimerHoldsGate>;
}

function Takeover({ birthdays, day, patActive, pets }: Props) {
  const held = useWallHeld();
  const timers = useFrontTimerHolds();
  const [up, setUp] = useState(() => tappedAwayOn !== day);
  const [turn, setTurn] = useState(0);
  const quietSince = useRef(Date.now());
  const holds = useRef({ pat: patActive, held, ringing: timers.ringing, timers: timers.ids });
  holds.current = { pat: patActive, held, ringing: timers.ringing, timers: timers.ids };

  useEffect(() => {
    const touch = () => { quietSince.current = Date.now(); };
    const events = ['pointerdown', 'touchstart', 'keydown', 'wheel'] as const;
    for (const name of events) window.addEventListener(name, touch, { capture: true, passive: true });
    const check = window.setInterval(() => {
      const at = Date.now();
      const h = holds.current;
      if (h.pat || h.held || h.ringing || h.timers !== '') { quietSince.current = at; return; }
      if (saverDue({ at, quietSince: quietSince.current, idleMs: FRONT_IDLE_MS, ...h })) setUp(true);
    }, 5_000);
    return () => {
      for (const name of events) window.removeEventListener(name, touch, { capture: true });
      window.clearInterval(check);
    };
  }, []);
  useEffect(() => {
    if (birthdays.length < 2) return;
    const timer = window.setInterval(() => setTurn((n) => n + 1), EACH_MS);
    return () => window.clearInterval(timer);
  }, [birthdays.length]);

  const one = birthdays[turn % birthdays.length];
  if (!up || !one) return null;
  return (
    <button type="button" className="wall-bday" aria-label={`Happy birthday, ${one.name}. Tap for the board.`} onClick={() => { tappedAwayOn = day; setUp(false); }}>
      <Confetti />
      <Picture key={one.id} one={one} pet={pets.find((p) => p.id === one.id)} />
      <span className="wall-bday-words"><i lang="ga">Breithlá sona duit</i><b>Happy Birthday,<br />{one.name}!</b><span>{birthdayLine(one)}</span></span>
      <small>Tap anywhere for the board</small>
    </button>
  );
}

function Confetti() {
  const bits = useMemo(confetti, []);
  return (
    <svg viewBox="0 0 1920 1080" aria-hidden="true">
      {bits.map((b, n) => b.long
        ? <rect key={n} x={b.x} y={b.y} width="11" height="26" rx="3" style={{ fill: b.c }} transform={`rotate(${b.r} ${b.x} ${b.y})`} />
        : <circle key={n} cx={b.x} cy={b.y} r="8" style={{ fill: b.c }} />)}
    </svg>
  );
}

/** Their family-card photo; for the dog, one of his own from the album; else their first letter. */
function Picture({ one, pet }: { one: BirthdayToday; pet: CarePet | undefined }) {
  const face = usePersonFace(one.id);
  const [choices] = useState(() => [
    ...(pet?.photos ?? []).slice(0, 4).map((p) => ({ src: `/api/panel/m/pensieve/asset/${p.id}/preview`, at: `${p.x}% ${Math.max(0, p.y - 20)}%` })),
    ...[one.photo, face].flatMap((src) => (src ? [{ src, at: '50% 30%' }] : [])),
  ]);
  const [n, setN] = useState(0);
  const pic = choices[n];
  return <span className="wall-bday-pic">{pic ? <img src={pic.src} alt="" draggable={false} style={{ objectPosition: pic.at }} onError={() => setN(n + 1)} /> : one.name.slice(0, 1)}</span>;
}
