/**
 * THE DÉISE (Erik, 2026-12-28): Kitchen → Freezer on the phone. Search, shelf chips, − / + on each thing,
 * Ran out (+ Groceries / Remove), + Put something in, and a tap on a name to change it. Mockup approved:
 * Freezer-mockup.png ("Let's build the freezer portion. And a search feature in there as well").
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type FreezerItem, type FreezerState } from '../api.ts';
import { Masthead } from '../ui.tsx';
import { KitchenSwitch } from './Recipes.tsx';
import { StepIcon } from '../freezer/StepIcon.tsx';
import { countText, presentShelves, ranOut, shelves, stockCount, type LastStep } from '../freezer/shared.ts';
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

  const read = () => api.freezer().then((next) => { setState(next); setProblem(''); })
    .catch((error) => setProblem(error instanceof Error ? error.message : 'The freezer list did not answer.'));
  useEffect(() => { void read(); }, []);

  const swap = (fresh: FreezerItem) => setState((s) => (s ? { ...s, items: s.items.map((i) => (i.id === fresh.id ? fresh : i)) } : s));

  async function step(item: FreezerItem, by: -1 | 1) {
    const from = countText(item);
    try {
      const fresh = by < 0 ? await api.freezerUse(item.id) : await api.freezerMore(item.id);
      swap(fresh);
      setLast({ id: item.id, name: item.name, from, to: countText(fresh), by });
      setSaid('');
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

  const list = shelves(state, shelf, query);
  const out = ranOut(state);
  const chips = presentShelves(state);

  return (
    <main className="freezer-page">
      <Masthead title="Kitchen" sub="Recipes, groceries and the freezer" />
      <KitchenSwitch on="freezer" go={go} />
      <section className="fz-phone">
        <div className="fz-phone-top">
          <h2>Freezer</h2>
          <span>{state === null ? 'looking…' : `${stockCount(state)} things`}</span>
        </div>
        <div className="fz-search">
          <input type="search" aria-label="Search the freezer" placeholder="Search the freezer" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {chips.length > 1 ? (
          <div className="fz-chips" role="group" aria-label="Shelves">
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
                    {item.name}{item.unit ? <em>{item.unit}</em> : null}
                  </button>
                  <b className="fz-n" aria-label={item.qty === null ? 'not counted' : `${countText(item)} left`}>{countText(item)}</b>
                  <button type="button" className="fz-step" aria-label={`One less ${item.name}`} onClick={() => void step(item, -1)}><StepIcon by={-1} /></button>
                  <button type="button" className="fz-step" aria-label={`One more ${item.name}`} onClick={() => void step(item, 1)}><StepIcon by={1} /></button>
                </div>
              ))}
            </div>
          ))}
          {state !== null && list.length === 0 && !(out.length && !query) ? (
            <p className="fz-none">{query ? `Nothing in the freezer matches “${query}”.` : 'The freezer list is empty. Put something in.'}</p>
          ) : null}
        </div>
      </section>
      {editing ? (
        <FreezerEditor
          state={state}
          editing={editing}
          onClose={() => setEditing(null)}
          onSaved={(text) => { setEditing(null); setSaid(text); setLast(null); void read(); }}
          onRemove={(item) => void remove(item)}
        />
      ) : null}
    </main>
  );
}

function FreezerEditor({ state, editing, onClose, onSaved, onRemove }: {
  state: FreezerState | null;
  editing: NonNullable<Editing>;
  onClose: () => void;
  onSaved: (said: string) => void;
  onRemove: (item: FreezerItem) => void;
}) {
  const start = editing.kind === 'edit' ? editing.item : null;
  const [name, setName] = useState(start?.name ?? '');
  const [category, setCategory] = useState(start?.category ?? 'other');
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
        await api.freezerChange(start.id, { name: words, category, qty: count, unit: unit.trim() });
        onSaved(`${words} is saved.`);
      } else {
        await api.freezerPutIn({ name: words, category, qty: count, unit: unit.trim() });
        onSaved(`${words} is in the freezer.`);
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
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pork chops" autoFocus={!start} />
        </label>
        <div className="fz-sheet-row">
          <label>How many?
            <input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="not counted" />
          </label>
          <label>Unit <em>optional</em>
            <input value={unit} maxLength={20} onChange={(e) => setUnit(e.target.value)} placeholder="bag, lbs, box" />
          </label>
        </div>
        <p className="fz-sheet-ask">Shelf</p>
        <div className="fz-chips is-wrap" role="group" aria-label="Shelf">
          {(state?.categories ?? []).map((c) => (
            <button key={c.id} type="button" className={category === c.id ? 'is-on' : ''} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{c.label}</button>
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
