/**
 * THE DÉISE (Erik, 2026-12-30): the dog's meals and medicines on the wall. Behind FAMILY, his own page: his picture,
 * Morning and Evening side by side, each thing with how many (the big figure) and what it's for, and who gave it.
 * And the reminder: from 6:30, morning and evening, "Hey… he needs his dinner and his meds" over whatever is up,
 * until someone taps their name (or Guest, for the neighbour), or puts it off ten minutes.
 * Mockups approved Dec 30 (the canvas: Whiskey reminder; FAMILY · Whiskey).
 */
import { useEffect, useState } from 'react';
import { api, type CarePet, type CareState } from '../../api.ts';
import { amountText, dayWords, heyLine, mealName, thingName, type CareSlot } from '../../../../shared/petcare.ts';
import { clockText, givenFor, givenLine, leftFor, slotItems, useCare } from '../../petcare/shared.ts';
import './wall-care.css';

/** While the reminder is up, the wall looks this often for a tick made on a phone. */
const UP_EVERY_MS = 8_000;
const PAGE_EVERY_MS = 20_000;

function Paw() {
  return <svg className="wall-care-paw" viewBox="0 0 48 48" aria-hidden="true"><ellipse cx="24" cy="32" rx="10" ry="8.5" /><ellipse cx="10.5" cy="22" rx="4" ry="5.5" /><ellipse cx="19" cy="14" rx="4.2" ry="6" /><ellipse cx="29" cy="14" rx="4.2" ry="6" /><ellipse cx="37.5" cy="22" rx="4" ry="5.5" /></svg>;
}
function Check() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
}

/** One of his photos, picked once each time this opens; if it won't load, the next one, then the paw. */
export function CarePicture({ pet, src, className }: { pet: CarePet; src: (id: string) => string; className: string }) {
  const [list] = useState(() => pet.photos);
  const [n, setN] = useState(0);
  const photo = (list.length ? list : pet.photos)[n];
  return (
    <div className={className}>
      {photo && n < 5
        ? <img src={src(photo.id)} alt={pet.name} draggable={false} style={{ objectPosition: `${photo.x}% ${Math.max(0, photo.y - 20)}%` }} onError={() => setN(n + 1)} />
        : <Paw />}
    </div>
  );
}
const wallPhoto = (id: string) => `/api/panel/m/pensieve/asset/${id}/preview`;

/** "20 left · 5 days", with "Refill soon" when it's low. */
function Left({ item }: { item: CarePet['items'][number] }) {
  const s = item.supply;
  if (!s) return null;
  return <em className={s.low ? 'is-low' : ''}>{s.low ? <i>Refill soon</i> : null}{s.left} left · {s.days} {s.days === 1 ? 'day' : 'days'}</em>;
}

/** `full`: how many are left on every medicine (his page); else only on the ones running low (the reminder). */
function Rows({ pet, slot, ticked, onTick, full = false }: { pet: CarePet; slot: CareSlot; ticked: ReadonlySet<string>; onTick: (id: string) => void; full?: boolean }) {
  return (
    <ul className="wall-care-rows">
      {slotItems(pet, slot).map((item) => {
        const given = givenFor(pet, slot, item.id);
        const on = !!given || ticked.has(item.id);
        const amount = amountText(item[slot]!, item.unit);
        return (
          <li key={item.id}>
            <button type="button" className={`wall-care-row${on ? ' is-on' : ''}`} disabled={!!given} aria-pressed={on} aria-label={`${thingName(item, slot)}, ${amount}${given ? `, given by ${given.by}` : ''}`} onClick={() => onTick(item.id)}>
              <span className="wall-care-box">{on ? <Check /> : null}</span>
              <span className="wall-care-words"><b>{thingName(item, slot)}</b><small>{[item.strength, item.what].filter(Boolean).join(' ')}</small>{full || item.supply?.low ? <Left item={item} /> : null}</span>
              <span className="wall-care-n">{amount}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Who({ people, disabled, onPick }: { people: CareState['people']; disabled: boolean; onPick: (who: { user_id?: string; guest?: boolean }) => void }) {
  return (
    <div className="wall-care-who" role="group" aria-label="Who gave them?">
      {people.map((p) => (
        <button key={p.id} type="button" data-person={p.name.toLowerCase().split(' ')[0]} disabled={disabled} onClick={() => onPick({ user_id: p.id })}>{p.name}</button>
      ))}
      <button type="button" className="is-guest" disabled={disabled} onClick={() => onPick({ guest: true })}>Guest</button>
    </div>
  );
}

/** Ticks on this screen, sent with a name: some ticked = only those; none ticked = everything still to give. */
function useGiving(pet: CarePet | undefined, slot: CareSlot | null, run: (work: () => Promise<CareState>) => Promise<boolean>) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => { setTicked(new Set()); }, [pet?.id, pet?.day, slot]);
  const tick = (id: string) => setTicked((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });
  const send = async (work: () => Promise<CareState>) => { if (busy) return; setBusy(true); if (await run(work)) setTicked(new Set()); setBusy(false); };
  const give = (who: { user_id?: string; guest?: boolean }) => {
    if (!pet || !slot) return;
    const left = leftFor(pet, slot).filter((i) => ticked.has(i.id)).map((i) => i.id);
    void send(() => api.panelCareDo(pet.id, 'given', { slot, ...who, ...(left.length ? { items: left } : {}) }));
  };
  return { ticked, tick, busy, give, send };
}

export function WallCareAlert({ block }: { block: CareState | undefined }) {
  const [up, setUp] = useState(false);
  const { state, problem, run } = useCare(block, api.panelCare, up ? UP_EVERY_MS : null);
  const pet = state?.pets.find((p) => p.due && !p.snoozed);
  const slot = pet?.due ?? null;
  const giving = useGiving(pet, slot, run);
  const show = !!pet;
  useEffect(() => { setUp(show); }, [show]);
  if (!pet || !slot || !state) return null;
  const left = leftFor(pet, slot);
  return (
    <div className="wall-care-scrim">
      <section className="wall-care-alert" role="alertdialog" aria-modal="true" aria-labelledby="wall-care-hey" data-care-alert={slot}>
        <div className="wall-care-alert-top">
          <CarePicture key={`${pet.id}${pet.day}${slot}`} pet={pet} src={wallPhoto} className="wall-care-pic" />
          <div className="wall-care-alert-list">
            <h2 id="wall-care-hey">{heyLine(pet.name, pet.pronoun, slot, left)}</h2>
            <Rows pet={pet} slot={slot} ticked={giving.ticked} onTick={giving.tick} />
          </div>
        </div>
        <div className="wall-care-ask"><span>{giving.ticked.size ? 'Who gave those?' : 'Who gave them?'}</span><Who people={state.people} disabled={giving.busy} onPick={giving.give} /></div>
        <div className="wall-care-foot">
          <p role={problem ? 'alert' : undefined}>{problem || (giving.ticked.size ? 'Tap your name for the ones ticked.' : `Gave ${pet.pronoun === 'he' ? 'him' : 'her'} everything? Just tap your name. Or tick only what ${pet.pronoun} got.`)}</p>
          <button type="button" disabled={giving.busy} onClick={() => void giving.send(() => api.panelCareDo(pet.id, 'snooze', { slot }))}>Remind us in 10 minutes</button>
        </div>
      </section>
    </div>
  );
}

function SlotCard({ pet, slot, people, now, run }: { pet: CarePet; slot: CareSlot; people: CareState['people']; now: boolean; run: (work: () => Promise<CareState>) => Promise<boolean> }) {
  const giving = useGiving(pet, slot, run);
  const all = slotItems(pet, slot);
  const left = leftFor(pet, slot);
  const some = left.length < all.length;
  return (
    <section className={`wall-care-card${now ? ' is-now' : ''}`} aria-label={slot === 'morning' ? 'Morning' : 'Evening'}>
      <header><h2>{slot === 'morning' ? 'Morning' : 'Evening'}</h2><span>from {clockText(pet[slot])} {slot === 'morning' ? 'AM' : 'PM'}</span></header>
      {all.length ? <Rows pet={pet} slot={slot} ticked={giving.ticked} onTick={giving.tick} full /> : <p className="wall-care-none">Nothing at this time.</p>}
      <footer>
        {some ? (
          <p className="wall-care-done"><Check /><span>{left.length ? 'Some given' : 'All given'}: {givenLine(pet, slot)}</span>
            <button type="button" disabled={giving.busy} onClick={() => void giving.send(() => api.panelCareDo(pet.id, 'undo', { slot }))}>Undo</button></p>
        ) : null}
        {left.length ? (
          <>
            {some ? null : <p className="wall-care-hint">{giving.ticked.size ? 'Who gave those?' : `Tap who gave ${pet.pronoun === 'he' ? 'him' : 'her'} ${pet.pronoun === 'he' ? 'his' : 'her'} ${mealName(slot)} and meds.`}</p>}
            <Who people={people} disabled={giving.busy} onPick={giving.give} />
          </>
        ) : null}
      </footer>
    </section>
  );
}

/** Beside his picture: each bottle that's nearly done, with the refill onto To Do in one tap. */
function RunningLow({ pet, run }: { pet: CarePet; run: (work: () => Promise<CareState>) => Promise<boolean> }) {
  const low = pet.items.filter((i) => i.supply?.low).sort((a, b) => a.supply!.days - b.supply!.days);
  if (!low.length) return null;
  return (
    <div className="wall-care-low">
      {low.slice(0, 2).map((i) => (
        <section key={i.id}>
          <b>{i.supply!.through ? `${i.name}: enough through ${dayWords(i.supply!.through, pet.day)}` : `${i.name}: not enough for today`}</b>
          <p>{amountText(i.supply!.left, i.unit)} left.</p>
          {i.refill_at ? <p className="wall-care-asked"><Check />The refill is on To Do</p>
            : <button type="button" onClick={() => void run(() => api.panelCareRefill(pet.id, i.id))}>Put the refill on To Do</button>}
        </section>
      ))}
      {low.length > 2 ? <p>{low.length - 2} more running low</p> : null}
    </div>
  );
}

export function WallCarePage({ block, petId }: { block: CareState | undefined; petId: string }) {
  const { state, problem, run } = useCare(block, api.panelCare, PAGE_EVERY_MS);
  const pet = state?.pets.find((p) => p.id === petId);
  if (!state || !pet) return null;
  const evening = new Date(state.at).getHours() >= 12;
  return (
    <div className="wall-care-page">
      <aside>
        <CarePicture pet={pet} src={wallPhoto} className={`wall-care-pic is-page${pet.items.filter((i) => i.supply?.low).length ? ' is-short' : ''}`} />
        <h2>{pet.name}</h2>
        {pet.items.some((i) => i.supply?.low) ? <RunningLow pet={pet} run={run} /> : <p>Breakfast and dinner, with {pet.pronoun === 'he' ? 'his' : 'her'} medicines, every day.</p>}
        <p className="wall-care-note" role={problem ? 'alert' : undefined}>{problem || 'A dose or a medicine changed? Change it on your phone and the wall follows.'}</p>
      </aside>
      <SlotCard pet={pet} slot="morning" people={state.people} now={!evening} run={run} />
      <SlotCard pet={pet} slot="evening" people={state.people} now={evening} run={run} />
    </div>
  );
}
