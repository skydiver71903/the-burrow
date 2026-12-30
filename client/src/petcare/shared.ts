/** THE DÉISE (Dec 30): what the wall and the phone share of the dog's page: the state, and what's left to give. */
import { useEffect, useRef, useState } from 'react';
import type { CareItem, CarePet, CareState } from '../api.ts';
import type { CareSlot } from '../../../shared/petcare.ts';

export const SLOTS: readonly CareSlot[] = ['morning', 'evening'];
export const slotItems = (pet: CarePet, slot: CareSlot): CareItem[] => pet.items.filter((i) => i[slot] !== null);
export const givenFor = (pet: CarePet, slot: CareSlot, id: string) => pet.given.find((g) => g.slot === slot && g.item_id === id);
export const leftFor = (pet: CarePet, slot: CareSlot): CareItem[] => slotItems(pet, slot).filter((i) => !givenFor(pet, slot, i.id));

/** "6:30": the plan's own time, no AM or PM. */
export const clockText = (hhmm: string): string => `${Number(hhmm.slice(0, 2)) % 12 || 12}:${hhmm.slice(3)}`;
export const timeText = (iso: string): string => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** "Erik at 6:41 AM", "a guest at 6:35 PM", "Erik and Fionna, last at 6:50 AM". */
export function givenLine(pet: CarePet, slot: CareSlot): string {
  const rows = pet.given.filter((g) => g.slot === slot);
  const who = [...new Set(rows.map((g) => g.by))];
  const last = rows.map((g) => g.at).sort().pop();
  if (!last) return '';
  return who.length === 1 ? `${who[0]} at ${timeText(last)}` : `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}, last at ${timeText(last)}`;
}

/**
 * The newest answer the screen holds: the one it is handed (the panel's block, Today's read) or one of its own
 * reads and taps, whichever the house made later.
 */
export function useCare(block: CareState | undefined, read: () => Promise<CareState>, everyMs: number | null) {
  const [own, setOwn] = useState<CareState | null>(null);
  const [problem, setProblem] = useState('');
  const live = useRef(true);
  const asker = useRef(read);
  asker.current = read;
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    if (everyMs === null) return;
    const ask = () => { asker.current().then((next) => { if (live.current) setOwn((was) => (was && was.at > next.at ? was : next)); }).catch(() => {}); };
    ask();
    const timer = window.setInterval(ask, everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  const state = own && (!block || own.at >= block.at) ? own : block ?? null;
  async function run(work: () => Promise<CareState>): Promise<boolean> {
    try {
      const next = await work();
      if (live.current) { setOwn(next); setProblem(''); }
      return true;
    } catch (error) {
      if (live.current) setProblem(error instanceof Error && error.message ? error.message : 'That did not go through. Try again.');
      return false;
    }
  }
  return { state, problem, run };
}
