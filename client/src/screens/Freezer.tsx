/**
 * THE DÉISE (Erik, 2026-12-28): Kitchen → Ingredients on the phone: the freezer, the fridge and the pantry.
 * Search, All and the food types, each thing with where it lives, − / + on each, a question when the last one
 * is used (onto Groceries, just remove it, or keep it), + Put something in, and a tap on a name to change it.
 * Mockups approved: Freezer-mockup.png, Ingredients-mockup.png.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type FreezerItem, type FreezerState } from '../api.ts';
import { Masthead } from '../ui.tsx';
import { KitchenSwitch } from './Recipes.tsx';
import { StepIcon } from '../freezer/StepIcon.tsx';
import { countText, guessShelf, PLACE_NAME, presentShelves, ranOut, shelves, stockCount, suggest, wasLast, type LastStep } from '../freezer/shared.ts';
import { PlaceIcon } from '../freezer/PlaceIcon.tsx';
import './freezer.css';

type Editing = { kind: 'new' } | { kind: 'edit'; item: FreezerItem } | null;

export function Freezer({ go }: { go: (path: string) => void }) {
  const [state, setState] = useState<FreezerState | null>(null);
  const [problem, setProblem] = useState('');
  const [query, setQuery] = useState('');
  const [shelf, setShelf] = useState<string | null>(null);
  const [last, setLast] = useState<LastStep | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [said, setSaid] = useState('');
  const [place, setPlace] = useState<string | null>(null);
  const [asking, setAsking] = useState<FreezerItem | null>(null);
  const [typing, setTyping] = useState(false);

  const read = () => api.freezer().then((next) => { setState(next); setProblem(''); })
    .catch((error) => setProblem(error instanceof Error ? error.message : 'The freezer list did not answer.'));
  useEffect(() => { void read(); }, []);

  const swap = (fresh: FreezerItem) => setState((s) => (s ? { ...s, items: s.items.map((i) => (i.id === fresh.id ? fresh : i)) } : s));

  async function step(item: FreezerItem, by: -1 | 1) {
    const from = countText(item);
    try {
      const fresh = by < 0 ? await api.freezerUse(item.id) : await api.freezerMore(item.id);
      swap(fresh);
      setSaid('');
      if (by < 0 && wasLast(item, fresh)) { setLast(null); setAsking(fresh); return; }
      setLast({ id: item.id, name: item.name, from, to: countText(fresh), by });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That did not go through.');
    }
  }

  async function undo() {
    if (!last) return;
    try {
      const fresh = last.by < 0 ? await api.freezerMore(last.id) : await api.freezerUse(last.id);
      swap(fresh);
      setLast(null);
    } catch {
      setProblem('The undo did not go through.');
    }
  }

  async function toGroceries(item: FreezerItem) {
    try {
      const done = await api.freezerToGroceries(item.id);
      setSaid(done.already ? `${item.name} was already on Groceries.` : `${item.name} is on Groceries.`);
      setLast(null);
      void read();
    } catch {
      setProblem('It did not go onto Groceries.');
    }
  }

  async function remove(item: FreezerItem) {
    try {
      await api.freezerRemove(item.id);
      setSaid(`${item.name} is off the list.`);
      setLast(null);
      setEditing(null);
      void read();
    } catch {
      setProblem('It was not taken off.');
    }
  }

  async function keep(item: FreezerItem) {
    try {
      swap(await api.freezerMore(item.id));
      setSaid(`${item.name} is back to 1.`);
    } catch {
      setProblem('That did not go through.');
    }
  }

  const list = shelves(state, shelf, query, place);
  const out = ranOut(state).filter((i) => i.id !== asking?.id);
  const chips = presentShelves(state, place);

  return (
    <main className="freezer-page">
      <Masthead title="Kitchen" sub="Recipes, groceries and ingredients" />
      <KitchenSwitch on="freezer" go={go} />
      <section className="fz-phone">
        <div className="fz-phone-top">
          <h2>Ingredients</h2>
          <span>{state === null ? 'looking…' : `${stockCount(state)} things`}</span>
        </div>
        <div className="fz-places" role="group" aria-label="Where">
          {(state?.places ?? []).map((p) => (
            <button key={p.id} type="button" className={place === p.id ? 'is-on' : ''} aria-pressed={place === p.id}
              onClick={() => { setPlace(place === p.id ? null : p.id); setShelf(null); }}>
              <PlaceIcon place={p.id} />{p.label}<small>{stockCount(state, p.id) || 'empty'}</small>
            </button>
          ))}
        </div>
        <div className="fz-search">
          <input type="search" aria-label="Search the ingredients" placeholder="Search the freezer, fridge and pantry" value={query}
            onChange={(e) => { setQuery(e.target.value); setTyping(true); }} onKeyDown={(e) => { if (e.key === 'Enter') setTyping(false); }} />
        </div>
        {typing && query.trim() ? (
          <div className="fz-suggest" role="group" aria-label="Suggestions">
            {suggest(state, query).map((idea) => (
              <button key={idea} type="button" onClick={() => { setQuery(idea); setTyping(false); }}>{idea}</button>
            ))}
          </div>
        ) : null}
        {chips.length > 0 ? (
          <div className="fz-chips" role="group" aria-label="Kinds of food">
            <button type="button" className={shelf === null ? 'is-on' : ''} aria-pressed={shelf === null} onClick={() => setShelf(null)}>All</button>
            {chips.map((c) => (
              <button key={c.id} type="button" className={shelf === c.id ? 'is-on' : ''} aria-pressed={shelf === c.id} onClick={() => setShelf(shelf === c.id ? null : c.id)}>{c.short}</button>
            ))}
          </div>
        ) : null}
        <button type="button" className="fz-putin" onClick={() => setEditing({ kind: 'new' })}>+ Put something in</button>
        {last ? (
          <p className="fz-last" role="status">{last.name} {last.from} → {last.to} · <button type="button" onClick={() => void undo()}>undo</button></p>
        ) : said ? <p className="fz-last" role="status">{said}</p> : null}
        {problem ? <p className="fz-problem" role="alert">{problem}</p> : null}

        <div className="fz-card">
          {out.length && !query ? (
            <>
              <h3>RAN OUT</h3>
              {out.map((item) => (
                <div key={item.id} className="fz-row is-out">
                  <button type="button" className="fz-name" onClick={() => setEditing({ kind: 'edit', item })}>{item.name}</button>
                  <button type="button" className="fz-pill" onClick={() => void toGroceries(item)}>+ Groceries</button>
                  <button type="button" className="fz-pill is-quiet" onClick={() => void remove(item)}>Remove</button>
                </div>
              ))}
            </>
          ) : null}
          {list.map((s) => (
            <div key={s.id}>
              <h3>{s.label.toUpperCase()}</h3>
              {s.items.map((item) => (
                <div key={item.id} className="fz-row">
                  <button type="button" className="fz-name" onClick={() => setEditing({ kind: 'edit', item })}>
                    <span>{item.name}{item.unit ? <em>{item.unit}</em> : null}</span>
                    <small className={`fz-where is-${item.place}`}><PlaceIcon place={item.place} />{PLACE_NAME[item.place]}</small>
                  </button>
                  <b className="fz-n" aria-label={item.qty === null ? 'not counted' : `${countText(item)} left`}>{countText(item)}</b>
                  <button type="button" className="fz-step" aria-label={`One less ${item.name}`} onClick={() => void step(item, -1)}><StepIcon by={-1} /></button>
                  <button type="button" className="fz-step" aria-label={`One more ${item.name}`} onClick={() => void step(item, 1)}><StepIcon by={1} /></button>
                </div>
              ))}
            </div>
          ))}
          {state !== null && list.length === 0 && !(out.length && !query) ? (
            <p className="fz-none">{query ? `Nothing matches “${query}”.` : place ? `The ${PLACE_NAME[place]?.toLowerCase()} list is empty. Put something in.` : 'Nothing here yet. Put something in.'}</p>
          ) : null}
        </div>
      </section>
      {asking ? createPortal(
        <div className="fz-sheet-scrim">
          <section className="fz-sheet fz-ask" role="alertdialog" aria-modal="true" aria-labelledby="fz-ask-title">
            <h2 id="fz-ask-title">That was the last {asking.name}.</h2>
            <p>It was in the {PLACE_NAME[asking.place]?.toLowerCase()}. Add it to the shopping list?</p>
            <button type="button" className="fz-putin" onClick={() => { const item = asking; setAsking(null); void toGroceries(item); }}>Yes, add to Groceries</button>
            <button type="button" className="fz-pill fz-ask-wide" onClick={() => { const item = asking; setAsking(null); void remove(item); }}>No, just remove it</button>
            <button type="button" className="fz-remove" onClick={() => { const item = asking; setAsking(null); void keep(item); }}>Oops, keep it</button>
          </section>
        </div>,
        document.body,
      ) : null}
      {editing ? (
        <FreezerEditor
          state={state}
          startPlace={place}
          editing={editing}
          onClose={() => setEditing(null)}
          onSaved={(text) => { setEditing(null); setSaid(text); setLast(null); void read(); }}
          onRemove={(item) => void remove(item)}
        />
      ) : null}
    </main>
  );
}

function FreezerEditor({ state, startPlace, editing, onClose, onSaved, onRemove }: {
  state: FreezerState | null;
  startPlace: string | null;
  editing: NonNullable<Editing>;
  onClose: () => void;
  onSaved: (said: string) => void;
  onRemove: (item: FreezerItem) => void;
}) {
  const start = editing.kind === 'edit' ? editing.item : null;
  const [name, setName] = useState(start?.name ?? '');
  const [category, setCategory] = useState<string>(start?.category ?? 'other');
  const [where, setWhere] = useState<string>(start?.place ?? startPlace ?? 'freezer');
  const [picked, setPicked] = useState(Boolean(start));
  const [qty, setQty] = useState(start ? (start.qty === null ? '' : String(start.qty)) : '1');
  const [unit, setUnit] = useState(start?.unit ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function save() {
    const words = name.trim();
    if (!words || busy) return;
    const count = qty.trim() === '' ? null : Number(qty);
    if (count !== null && (!Number.isFinite(count) || count < 0)) { setProblem('The count is a number, or blank for "not counted".'); return; }
    setBusy(true);
    setProblem('');
    try {
      if (start) {
        await api.freezerChange(start.id, { name: words, place: where, category, qty: count, unit: unit.trim() });
        onSaved(`${words} is saved.`);
      } else {
        await api.freezerPutIn({ name: words, place: where, category, qty: count, unit: unit.trim() });
        onSaved(`${words} is in the ${PLACE_NAME[where]?.toLowerCase()}.`);
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That did not save.');
      setBusy(false);
    }
  }

  // Over everything on the phone, the bottom tabs included.
  return createPortal(
    <div className="fz-sheet-scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="fz-sheet" role="dialog" aria-modal="true" aria-label={start ? `Change ${start.name}` : 'Put something in'}>
        <header>
          <h2>{start ? 'Change it' : 'Put something in'}</h2>
          <button type="button" className="fz-sheet-close" onClick={onClose}>Close</button>
        </header>
        <label>What is it?
          <input value={name} maxLength={80} onChange={(e) => {
            const next = e.target.value;
            setName(next);
            // A first guess at the kind of food, until someone picks one.
            if (!picked) { const guess = guessShelf(next); if (guess) setCategory(guess); }
          }} placeholder="e.g. Pork chops" autoFocus={!start} />
        </label>
        <div className="fz-sheet-row">
          <label>How many?
            <input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="not counted" />
          </label>
          <label>Unit <em>optional</em>
            <input value={unit} maxLength={20} onChange={(e) => setUnit(e.target.value)} placeholder="bag, lbs, box" />
          </label>
        </div>
        <p className="fz-sheet-ask">Where?</p>
        <div className="fz-chips is-wrap" role="group" aria-label="Where">
          {(state?.places ?? []).map((p) => (
            <button key={p.id} type="button" className={where === p.id ? 'is-on' : ''} aria-pressed={where === p.id} onClick={() => setWhere(p.id)}>{p.label}</button>
          ))}
        </div>
        <p className="fz-sheet-ask">Kind of food</p>
        <div className="fz-chips is-wrap" role="group" aria-label="Kind of food">
          {(state?.categories ?? []).map((c) => (
            <button key={c.id} type="button" className={category === c.id ? 'is-on' : ''} aria-pressed={category === c.id} onClick={() => { setCategory(c.id); setPicked(true); }}>{c.label}</button>
          ))}
        </div>
        {problem ? <p className="fz-problem" role="alert">{problem}</p> : null}
        <button type="button" className="fz-putin" disabled={!name.trim() || busy} onClick={() => void save()}>
          {busy ? 'Saving…' : start ? 'Save' : 'Put it in'}
        </button>
        {start ? <button type="button" className="fz-remove" onClick={() => onRemove(start)}>Take it off the list</button> : null}
      </section>
    </div>,
    document.body,
  );
}
