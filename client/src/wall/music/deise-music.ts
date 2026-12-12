/**
 * THE DÉISE: one shared reader for Erik's Spotify on the Echos, used by the home
 * board's music card and the music page. It reads every 4 s while anything shows
 * music, and once more straight after each command. A command's answer can say an
 * Echo is asleep; that hint is kept for a minute so the card can say what to say.
 */
import { useSyncExternalStore } from 'react';
import { api, type DeiseMusicAction, type DeiseMusicState } from '../../api.ts';

export type DeiseMusicView = {
  state: DeiseMusicState | null;
  /** When `state` was read (the progress bar runs on from here). */
  readAt: number;
  busy: boolean;
  problem: string;
  /** The speaker a command found asleep, and when. */
  asleep: { speaker: string; at: number } | null;
};

/** The wall reads the wall's routes; a phone reads its own logged-in routes (DeiseMusicPhone sets this). */
let source: 'panel' | 'portal' = 'panel';
export function useDeiseMusicSource(next: 'panel' | 'portal') { source = next; }
const readState = () => (source === 'portal' ? api.deiseMusic() : api.panelDeiseMusic());
const sendCmd = (action: DeiseMusicAction, speaker?: string, list?: string, extra: { track?: string; position?: number } = {}) =>
  (source === 'portal' ? api.deiseMusicCmd(action, speaker, list, extra) : api.panelDeiseMusicCmd(action, speaker, list, extra));
export const deiseTracks = (list: string) => (source === 'portal' ? api.deiseTracks(list) : api.panelDeiseTracks(list));
/** Cover art comes from the wall's routes in the answer; a phone asks its own. */
export const deiseSrc = (url: string | null) => (url && source === 'portal' ? url.replace('/api/panel/m/music/deise/', '/api/m/music/deise/') : url);

let view: DeiseMusicView = { state: null, readAt: 0, busy: false, problem: '', asleep: null };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let reads = 0;

function set(next: Partial<DeiseMusicView>) {
  view = { ...view, ...next };
  for (const listener of listeners) listener();
}

/** After a seek, the bar shows the new spot at once, before the player is read again. */
export function deiseSeekLocally(position: number) {
  const now = view.state?.now;
  if (!now) return;
  set({ state: { ...view.state!, now: { ...now, position } }, readAt: Date.now() });
}

async function read() {
  if (timer) clearTimeout(timer);
  const asked = ++reads;
  try {
    const state = await readState();
    if (asked === reads) set({ state, readAt: Date.now() });
  } catch {
    // keep the last read; the next one tries again
  } finally {
    if (listeners.size > 0 && asked === reads) timer = setTimeout(() => { void read(); }, 4000);
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) void read();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) { clearTimeout(timer); timer = null; }
  };
}

export function useDeiseMusic(): DeiseMusicView {
  return useSyncExternalStore(subscribe, () => view, () => view);
}

/** Send one command; the card shows the wait, then reads the player again. */
export async function deiseMusic(action: DeiseMusicAction, speaker?: string, list?: string, waiting = '', extra: { track?: string; position?: number } = {}): Promise<void> {
  if (view.busy && action !== 'toggle') return;
  // `waiting` says what the wall is doing while a slow command runs (waking an Echo).
  set({ busy: true, problem: waiting });
  try {
    const result = await sendCmd(action, speaker, list, extra);
    set({
      busy: false,
      problem: result.ok ? '' : result.message ?? 'Spotify did not answer.',
      asleep: result.asleep ? { speaker: result.asleep, at: Date.now() } : result.ok ? null : view.asleep,
    });
  } catch {
    set({ busy: false, problem: 'Spotify did not answer. Try again in a moment.' });
  }
  await read();
}

/** Where the song is now, run on from the last read while it plays. */
export function deisePosition(v: DeiseMusicView, now: number): number {
  const np = v.state?.now;
  if (!np) return 0;
  const run = np.state === 'playing' ? (now - v.readAt) / 1000 : 0;
  return Math.min(np.duration || 0, np.position + Math.max(0, run));
}

export function deiseClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The speaker playing now, by the wall's names. */
export function deiseHere(state: DeiseMusicState | null) {
  return state?.speakers.find((s) => s.state === 'here') ?? null;
}

/** The asleep hint, while it is fresh (a minute). */
export function deiseAsleep(v: DeiseMusicView, now: number) {
  if (!v.asleep || now - v.asleep.at > 60_000) return null;
  return v.state?.speakers.find((s) => s.id === v.asleep!.speaker) ?? null;
}
