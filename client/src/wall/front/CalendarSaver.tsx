/** THE DÉISE: the calendar screensaver's clock on the home board (calendar-saver.ts says what it does). */
import { useEffect, useRef } from 'react';
import { useWallHeld } from '../hold.ts';
import { FRONT_IDLE_MS } from './front.ts';
import { saverDue } from './calendar-saver.ts';
import { FrontTimerHoldsGate, useFrontTimerHolds } from './timers-read.ts';

type Props = { patActive: boolean; onOpen: () => void };

export function CalendarSaver(props: Props) {
  return <FrontTimerHoldsGate><SaverClock {...props} /></FrontTimerHoldsGate>;
}

function SaverClock({ patActive, onOpen }: Props) {
  const held = useWallHeld();
  const timers = useFrontTimerHolds();
  const quietSince = useRef(Date.now());
  const holds = useRef({ pat: patActive, held, ringing: timers.ringing, timers: timers.ids });
  holds.current = { pat: patActive, held, ringing: timers.ringing, timers: timers.ids };
  const open = useRef(onOpen);
  open.current = onOpen;

  useEffect(() => {
    const touch = () => { quietSince.current = Date.now(); };
    const events = ['pointerdown', 'touchstart', 'keydown', 'wheel'] as const;
    for (const name of events) window.addEventListener(name, touch, { capture: true, passive: true });
    const check = window.setInterval(() => {
      const at = Date.now();
      const h = holds.current;
      // Anything holding the board restarts the quiet count, so the calendar comes ten minutes after it ends.
      if (h.pat || h.held || h.ringing || h.timers !== '') { quietSince.current = at; return; }
      if (saverDue({ at, quietSince: quietSince.current, idleMs: FRONT_IDLE_MS, ...h })) open.current();
    }, 5_000);
    return () => {
      for (const name of events) window.removeEventListener(name, touch, { capture: true });
      window.clearInterval(check);
    };
  }, []);
  return null;
}
