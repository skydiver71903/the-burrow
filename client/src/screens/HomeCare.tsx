/**
 * THE DÉISE (Erik, Dec 30: "could we have a whiskey section on the main page… below the new candle house section"):
 * the dog's card on the phone's Today, under The House. His picture, and where things stand: "Hey… he needs his
 * dinner and his meds" with how many of each while it's time, else who gave them and when the next ones are. A tap
 * opens his page, where they're marked.
 */
import { useState } from 'react';
import { api, type CarePet, type CareState } from '../api.ts';
import { amountText, heyLine, mealName, thingName, type CareSlot } from '../../../shared/petcare.ts';
import { clockText, givenLine, leftFor, slotItems, useCare } from '../petcare/shared.ts';
import { Icon } from '../icons.tsx';
import './petcare.css';

const READ_EVERY_MS = 30_000;
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** The card's two lines at this minute of the day. */
export function careLines(pet: CarePet, now: Date): { big: string; small: string } {
  const at = now.getHours() * 60 + now.getMinutes();
  const what = (slot: CareSlot) => {
    const items = slotItems(pet, slot);
    const words = [...(items.some((i) => i.kind === 'food') ? [mealName(slot)] : []), ...(items.some((i) => i.kind === 'med') ? ['meds'] : [])].join(' and ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  };
  const next = (slot: CareSlot) => `${what(slot)} from ${clockText(pet[slot])} ${minutes(pet[slot]) < 720 ? 'AM' : 'PM'}`;
  if (pet.due) {
    const left = leftFor(pet, pet.due);
    return { big: heyLine(pet.name, pet.pronoun, pet.due, left), small: left.map((i) => `${thingName(i, pet.due!)}: ${amountText(i[pet.due!]!, i.unit)}`.replace(/ /g, '\u00a0')).join(' · ') };
  }
  const slot: CareSlot = at >= minutes(pet.evening) ? 'evening' : 'morning';
  const later = slot === 'morning' && slotItems(pet, 'evening').length ? next('evening') : '';
  if (at < minutes(pet.morning) && slotItems(pet, 'morning').length && leftFor(pet, 'morning').length) return { big: pet.name, small: next('morning') };
  if (!slotItems(pet, slot).length) return { big: pet.name, small: later || 'Nothing more today' };
  const line = givenLine(pet, slot);
  if (leftFor(pet, slot).length) return { big: line ? 'Not everything was marked' : `${what(slot)} not marked`, small: [line, later].filter(Boolean).join(' · ') || `Tap to mark ${pet.pronoun === 'he' ? 'his' : 'her'} ${slot}` };
  return { big: slot === 'morning' ? 'All done this morning' : 'All done for today', small: [line, later].filter(Boolean).join(' · ') };
}

export function HomeCare({ care, go }: { care: CareState | undefined; go: (href: string) => void }) {
  const { state } = useCare(care, api.care, care?.pets?.length ? READ_EVERY_MS : null);
  const pet = state?.pets[0];
  const [photos] = useState(() => care?.pets?.[0]?.photos);
  const [n, setN] = useState(0);
  if (!pet) return null;
  const photo = (photos?.length ? photos : pet.photos)[n];
  const { big, small } = careLines(pet, new Date());
  return (
    <button type="button" className={`hc${pet.due ? ' is-due' : ''}`} onClick={() => go('/petcare')} aria-label={`${pet.name}: ${big}. ${small}`} data-home-care={pet.due ?? 'quiet'}>
      <span className="hc-pic" aria-hidden="true">
        {photo && n < 5 ? <img src={`/api/m/pensieve/asset/${photo.id}/thumb`} alt="" style={{ objectPosition: `${photo.x}% ${Math.max(0, photo.y - 20)}%` }} onError={() => setN(n + 1)} /> : <Icon name="paw" />}
      </span>
      <span className="hc-words">{big === pet.name ? null : <span className="hc-k">{pet.name}</span>}<span className="hc-big">{big}</span><span className="hc-small">{small}</span></span>
      <Icon name="chev" className="i hc-chev" />
    </button>
  );
}
