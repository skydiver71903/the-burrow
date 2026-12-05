/**
 * THE DÉISE: the kitchen's cooking timers (Erik, 2026-12-04: "the timer is a nice touch, just make
 * sure I can use that when I'm in my recipes").
 *
 * Kept on the wall itself, so they run with no Home Assistant: a timer started from a recipe step
 * keeps running when cooking mode is left, shows in the wall's header beside the date, and chimes
 * wherever the wall is. Several can run at once. Nothing is stored on the server; a reload of the
 * wall page forgets them (the header says so only by their absence).
 */

export type KitchenTimer = { id: string; label: string; endsAt: number; seconds: number; rang: boolean };

let timers: KitchenTimer[] = [];
const listeners = new Set<() => void>();
let ticker: number | null = null;

function emit(): void {
  for (const listen of listeners) listen();
}

export function kitchenTimers(): readonly KitchenTimer[] {
  return timers;
}

export function subscribeKitchenTimers(listen: () => void): () => void {
  listeners.add(listen);
  return () => { listeners.delete(listen); };
}

/** Starts a timer; a second start of the same label replaces the first. */
export function startKitchenTimer(label: string, seconds: number, now = Date.now()): KitchenTimer {
  const timer: KitchenTimer = { id: `${now}-${Math.random().toString(36).slice(2, 7)}`, label, seconds, endsAt: now + seconds * 1000, rang: false };
  timers = [...timers.filter((one) => one.label !== label), timer].sort((a, b) => a.endsAt - b.endsAt);
  ensureTicker();
  emit();
  return timer;
}

export function stopKitchenTimer(id: string): void {
  timers = timers.filter((one) => one.id !== id);
  if (timers.length === 0 && ticker !== null) { window.clearInterval(ticker); ticker = null; }
  emit();
}

function ensureTicker(): void {
  if (ticker !== null || typeof window === 'undefined') return;
  ticker = window.setInterval(() => {
    const now = Date.now();
    let changed = false;
    timers = timers.map((one) => {
      if (!one.rang && one.endsAt <= now) { changed = true; chime(); return { ...one, rang: true }; }
      return one;
    });
    // A rung timer stays on screen, saying "done", for two minutes, then goes.
    const kept = timers.filter((one) => !one.rang || now - one.endsAt < 120_000);
    if (kept.length !== timers.length) { timers = kept; changed = true; }
    if (timers.length === 0 && ticker !== null) { window.clearInterval(ticker); ticker = null; }
    emit();
    void changed;
  }, 1000);
}

/** Three soft bells, made in the page: no sound file, nothing fetched. */
function chime(): void {
  try {
    const Ctx = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!Ctx) return;
    const audio = new Ctx();
    [0, 0.45, 0.9].forEach((at) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, audio.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.4, audio.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + at + 0.4);
      osc.connect(gain).connect(audio.destination);
      osc.start(audio.currentTime + at);
      osc.stop(audio.currentTime + at + 0.42);
    });
    window.setTimeout(() => void audio.close(), 1800);
  } catch {
    /* a wall with no sound still shows "done" */
  }
}

/** "38:12", or "1:02:05" past an hour; "done" once it has rung. */
export function timerWords(timer: KitchenTimer, now = Date.now()): string {
  if (timer.rang || timer.endsAt <= now) return 'done';
  const left = Math.ceil((timer.endsAt - now) / 1000);
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/**
 * The time a step asks for, in seconds: "bake for 45 minutes", "simmer 1 hour", "1 1/2 hours",
 * "20 to 25 minutes" (the first number). Null when the step names no time.
 */
export function stepSeconds(step: string): number | null {
  const words = step.toLowerCase().replace(/½/g, ' 1/2').replace(/¼/g, ' 1/4').replace(/¾/g, ' 3/4');
  const match = /(\d+(?:\.\d+)?)(?:\s+(\d)\/(\d))?(?:\s*(?:-|to|or)\s*\d+(?:\.\d+)?)?\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b/.exec(words);
  if (!match) return null;
  let amount = Number(match[1]);
  if (match[2] && match[3]) amount += Number(match[2]) / Number(match[3]);
  const unit = match[4]!;
  const seconds = Math.round(amount * (unit.startsWith('h') ? 3600 : unit.startsWith('m') ? 60 : 1));
  return seconds > 0 && seconds <= 24 * 3600 ? seconds : null;
}

/** "45 min", "1 hr 30 min", "90 sec". */
export function durationWords(seconds: number): string {
  if (seconds < 60) return `${seconds} sec`;
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h > 0 ? `${h} hr${m ? ` ${m} min` : ''}` : `${m} min`;
}

// ---------------------------------------------------------------- cooking mode holds the wall

let cooking = false;
/** While a recipe is open in cooking mode the wall never goes home or to the newspaper by itself. */
export function setCooking(on: boolean): void { cooking = on; }
export function isCooking(): boolean { return cooking; }
