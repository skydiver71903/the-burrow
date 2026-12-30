/**
 * THE DÉISE (Erik, Dec 30; mockup var/mockup-today-house.html): the card under Today's thermostat. How many
 * candles are lit and which, or, when none are, "All dark" and a line that changes each visit. A tap
 * anywhere opens The House. The animals' names come from the box (/admin → The animals), never the code.
 */
import { useState, type ReactElement } from 'react';
import type { MapWidget } from '../api.ts';
import './home-house-lights.css';

/** How many lit names the card spells out before "+N more". */
export const LIT_NAMES = 2;

const PLAIN_DARK = [
  'Not a candle lit. Very atmospheric.',
  'Lights out. The house is having a nap.',
  'Dark as a pint of plain.',
  'Saving the electric, so.',
];

/** The all-dark lines: the animals' own when there are animals, then the plain ones. */
export function darkLines(animals: MapWidget['animals']): string[] {
  const theirs = animals.flatMap(({ name, pronoun }) => [
    `${name}'s on night watch.`,
    `${name} says the dark is cosier.`,
    `${name} has the house to ${pronoun === 'he' ? 'himself' : 'herself'}.`,
  ]);
  return [...theirs, ...PLAIN_DARK];
}

/** "Office · Christmas tree", or "Office · Kitchen · +3 more". */
export function litLine(lit: readonly string[]): string {
  if (lit.length <= LIT_NAMES + 1) return lit.join(' · ');
  return `${lit.slice(0, LIT_NAMES).join(' · ')} · +${lit.length - LIT_NAMES} more`;
}

function Moon(): ReactElement {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></svg>;
}

function Chevron(): ReactElement {
  return <svg className="hh-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>;
}

export function HomeHouseLights({ house, go }: { house: MapWidget | undefined; go: (href: string) => void }): ReactElement | null {
  // one line per visit to Today, not a new one on every refresh
  const [pick] = useState(() => Math.random());
  if (!house) return null;
  const { candles, lit, connected } = house;
  const dark = candles === 0;
  const lines = darkLines(house.animals ?? []);
  const line = lines[Math.floor(pick * lines.length)] ?? PLAIN_DARK[0]!;
  const big = !connected ? 'The house is quiet' : dark ? 'All dark' : `${candles} ${candles === 1 ? 'candle' : 'candles'} lit`;
  const small = !connected ? 'Can’t see the lights just now' : dark ? line : litLine(lit);
  return (
    <button type="button" className={`hh${dark ? ' is-dark' : ''}`} onClick={() => go('/map')}
      aria-label={`The House: ${big}. ${small}. Open The House`} data-house-lights={dark ? 'dark' : 'lit'}>
      <span className={dark ? 'hh-moon' : 'hh-lamp'} aria-hidden="true">{dark ? <Moon /> : <span className="hh-flame" />}</span>
      <span className="hh-words">
        <span className="hh-k">The House</span>
        <span className="hh-big">{big}</span>
        <span className={`hh-line${dark && connected ? ' is-quirk' : ''}`}>{small}</span>
      </span>
      <Chevron />
    </button>
  );
}
