/**
 * THE DÉISE (Erik, 2026-12-28): KITCHEN → Ingredients on the wall: the freezer, the fridge and the pantry.
 * Along the top: All · Search · the food types (Beef, Chicken, Pork…). The list goes by food type across all
 * three places, each thing with where it lives, so "Chicken" shows the breasts in the fridge beside the bags in
 * the freezer ("i want to see what i have of each item and where"). On the right: the three places (a tap shows
 * only that one), + Put something in, and the last change with undo. − on the last one asks at once: onto
 * Groceries, just remove it, or keep it. Search and Put something in open the wall keyboard in a sheet.
 * Mockups approved: Freezer-mockup.png, Ingredients-mockup.png and Erik's layout ("ALL - Search and then
 * common products").
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type FreezerItem, type FreezerState } from '../../../api.ts';
import { Keyboard } from '../../kit/Keyboard.tsx';
import { useWallHold } from '../../hold.ts';
import { StepIcon } from '../../../freezer/StepIcon.tsx';
import { PlaceIcon } from '../../../freezer/PlaceIcon.tsx';
import {
  countText, guessShelf, matches, PLACE_NAME, presentShelves, ranOut, SHELF_SHORT, shelves, stockCount, suggest, wasLast,
  type LastStep,
} from '../../../freezer/shared.ts';
import '../../home/todo-card.css';
import './wall-freezer.css';

/** Rows a column holds (64 px each); a food type's heading takes one. */
export const FREEZER_COLUMN_ROWS = 11;
const COLUMNS = 3;
/** Ran-out things shown before "+ N more". */
const RAN_OUT_SHOWN = 3;
const READ_EVERY_MS = 60_000;

type Entry = { kind: 'shelf'; id: string; label: string } | { kind: 'item'; item: FreezerItem };

/** The list cut into pages of three columns; a heading never ends a column. */
export function freezerPages(entries: readonly Entry[], rows = FREEZER_COLUMN_ROWS, columns = COLUMNS): Entry[][][] {
  const pages: Entry[][][] = [];
  let page: Entry[][] = [];
  let column: Entry[] = [];
  const close = () => {
    page.push(column);
    column = [];
    if (page.length === columns) { pages.push(page); page = []; }
  };
  entries.forEach((entry, i) => {
    const headingAtFoot = entry.kind === 'shelf' && column.length === rows - 1 && entries[i + 1]?.kind === 'item';
    if (column.length === rows || headingAtFoot) close();
    column.push(entry);
  });
  if (column.length) close();
  if (page.length) pages.push(page);
  return pages.length ? pages : [[[]]];
}

function CloseIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>;
}

export function WallFreezer({ visible }: { visible: boolean }) {
  const [state, setState] = useState<FreezerState | null>(null);
  const [shelf, setShelf] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [last, setLast] = useState<LastStep | null>(null);
  const [said, setSaid] = useState('');
  const [problem, setProblem] = useState('');
  const [sheet, setSheet] = useState<'search' | 'add' | null>(null);
  const [asking, setAsking] = useState<FreezerItem | null>(null);
  const [showAllOut, setShowAllOut] = useState(false);
  const live = useRef(true);
  const stage = useRef<HTMLDivElement | null>(null);

  const read = () => api.panelFreezer()
    .then((next) => { if (live.current) { setState(next); setProblem(''); } })
    .catch(() => { if (live.current) setProblem('The wall could not reach the Déise.'); });

  useEffect(() => {
    live.current = true;
    if (!visible) return () => { live.current = false; };
    void read();
    const timer = window.setInterval(() => void read(), READ_EVERY_MS);
    return () => { live.current = false; window.clearInterval(timer); };
  }, [visible]);

  useEffect(() => { setPage(0); }, [shelf, query, place]);

  const swap = (fresh: FreezerItem) => setState((s) => (s ? { ...s, items: s.items.map((i) => (i.id === fresh.id ? fresh : i)) } : s));

  async function step(item: FreezerItem, by: -1 | 1) {
    const from = countText(item);
    try {
      const fresh = by < 0 ? await api.panelFreezerUse(item.id) : await api.panelFreezerMore(item.id);
      swap(fresh);
      setSaid('');
      setProblem('');
      if (by < 0 && wasLast(item, fresh)) { setLast(null); setAsking(fresh); return; }
      setLast({ id: item.id, name: item.name, from, to: countText(fresh), by });
    } catch {
      setProblem('That did not go through. Try again.');
    }
  }

  async function undo() {
    if (!last) return;
    try {
      const fresh = last.by < 0 ? await api.panelFreezerMore(last.id) : await api.panelFreezerUse(last.id);
      swap(fresh);
      setLast(null);
    } catch {
      setProblem('The undo did not go through.');
    }
  }

  async function toGroceries(item: FreezerItem) {
    try {
      const done = await api.panelFreezerToGroceries(item.id);
      setSaid(done.already ? `${item.name} was already on Groceries.` : `${item.name} is on Groceries.`);
      setLast(null);
      void read();
    } catch {
      setProblem('It did not go onto Groceries.');
    }
  }

  async function remove(item: FreezerItem) {
    try {
      await api.panelFreezerRemove(item.id);
      setSaid(`${item.name} is off the list.`);
      setLast(null);
      void read();
    } catch {
      setProblem('It was not taken off.');
    }
  }

  async function keep(item: FreezerItem) {
    try {
      swap(await api.panelFreezerMore(item.id));
      setSaid(`${item.name} is back to 1.`);
    } catch {
      setProblem('That did not go through.');
    }
  }

  const list = shelves(state, shelf, query, place);
  const entries: Entry[] = list.flatMap((s) => [
    { kind: 'shelf' as const, id: s.id, label: s.label },
    ...s.items.map((item) => ({ kind: 'item' as const, item })),
  ]);
  const pages = freezerPages(entries);
  const at = Math.min(page, pages.length - 1);
  const out = ranOut(state).filter((i) => i.id !== asking?.id);
  const outShown = showAllOut ? out : out.slice(0, RAN_OUT_SHOWN);
  const chips = presentShelves(state, place);
  const stageEl = () => stage.current?.closest<HTMLElement>('[data-wall="stage"]') ?? stage.current;

  return (
    <div className="wall-fz" ref={stage}>
      <div className="wall-fz-left">
        <div className="wall-kr-chips wall-fz-chips">
          <button type="button" className={`wall-kr-chip${shelf === null && !query ? ' is-on' : ''}`} aria-pressed={shelf === null && !query}
            onClick={() => { setShelf(null); setQuery(''); }}>
            All {state ? stockCount(state, place) : ''}
          </button>
          {query ? (
            <button type="button" className="wall-kr-chip is-on wall-fz-searching" onClick={() => setQuery('')} aria-label={`Searching for ${query}. Clear the search`}>
              “{query}” <CloseIcon />
            </button>
          ) : (
            <button type="button" className="wall-kr-chip wall-fz-search" onClick={() => setSheet('search')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>Search
            </button>
          )}
          <div className="wall-fz-types">
            {chips.map((c) => (
              <button key={c.id} type="button" className={`wall-kr-chip${shelf === c.id ? ' is-on' : ''}`} aria-pressed={shelf === c.id}
                onClick={() => setShelf(shelf === c.id ? null : c.id)}>{c.short}</button>
            ))}
          </div>
        </div>
        <section className="wall-fz-grid" aria-label="Ingredients">
          {state === null ? <p className="wall-fz-none">Looking…</p> : null}
          {state !== null && entries.length === 0 ? (
            <p className="wall-fz-none">
              {query ? `Nothing matches “${query}”${place ? ` in the ${PLACE_NAME[place]?.toLowerCase()}` : ''}.`
                : place ? `The ${PLACE_NAME[place]?.toLowerCase()} list is empty. Put something in.` : 'Nothing here yet. Put something in.'}
            </p>
          ) : null}
          {pages[at]!.map((column, c) => (
            <div key={`${at}-${c}`} className="wall-fz-col">
              {column.map((entry) => entry.kind === 'shelf' ? (
                <h3 key={`s-${entry.id}`} className="wall-fz-shelf">{entry.label.toUpperCase()}</h3>
              ) : (
                <div key={entry.item.id} className={`wall-fz-row${last?.id === entry.item.id ? ' is-moved' : ''}`}
                  aria-label={`${entry.item.name}, in the ${PLACE_NAME[entry.item.place]?.toLowerCase()}`}>
                  <PlaceIcon place={entry.item.place} className="wall-fz-place" />
                  <span className="wall-fz-name">{entry.item.name}</span>
                  <span className="wall-fz-n" aria-label={entry.item.qty === null ? 'not counted' : `${countText(entry.item)}${entry.item.unit ? ` ${entry.item.unit}` : ''} left`}>
                    <b>{countText(entry.item)}</b>{entry.item.unit ? <em>{entry.item.unit}</em> : null}
                  </span>
                  <button type="button" className="wall-fz-step" aria-label={`One less ${entry.item.name}`} onClick={() => void step(entry.item, -1)}><StepIcon by={-1} /></button>
                  <button type="button" className="wall-fz-step" aria-label={`One more ${entry.item.name}`} onClick={() => void step(entry.item, 1)}><StepIcon by={1} /></button>
                </div>
              ))}
            </div>
          ))}
        </section>
        {pages.length > 1 ? (
          <nav className="wall-fz-pager" aria-label="Pages">
            <button type="button" aria-label="Page before" disabled={at === 0} onClick={() => setPage(at - 1)}>‹</button>
            <span>page {at + 1} of {pages.length}</span>
            <button type="button" aria-label="Next page" disabled={at === pages.length - 1} onClick={() => setPage(at + 1)}>›</button>
          </nav>
        ) : null}
      </div>
      <aside className="wall-fz-side">
        <h2>Ingredients</h2>
        <div className="wall-fz-places" role="group" aria-label="Where">
          {(state?.places ?? []).map((p) => (
            <button key={p.id} type="button" className={place === p.id ? 'is-on' : ''} aria-pressed={place === p.id}
              onClick={() => { setPlace(place === p.id ? null : p.id); setShelf(null); }}>
              <PlaceIcon place={p.id} className="wall-fz-place" />
              <span>{p.label}<small>{stockCount(state, p.id) || 'empty'}</small></span>
            </button>
          ))}
        </div>
        <button type="button" className="wall-fz-addbig" onClick={() => setSheet('add')}>+ Put something in</button>
        {last || said ? (
          <>
            <h3 className="wall-fz-k">JUST NOW</h3>
            <p className="wall-fz-last" role="status">
              {last ? <>{last.name} {last.from} → {last.to} · <button type="button" onClick={() => void undo()}>undo</button></> : said}
            </p>
          </>
        ) : null}
        {out.length ? (
          <>
            <h3 className="wall-fz-k">RAN OUT</h3>
            <ul className="wall-fz-outs">
              {outShown.map((item) => (
                <li key={item.id} className="wall-fz-out">
                  <span>{item.name}</span>
                  <button type="button" onClick={() => void toGroceries(item)}>+ Groceries</button>
                  <button type="button" className="is-quiet" onClick={() => void remove(item)}>Remove</button>
                </li>
              ))}
            </ul>
            {out.length > RAN_OUT_SHOWN ? (
              <button type="button" className="wall-fz-more" onClick={() => setShowAllOut(!showAllOut)}>
                {showAllOut ? 'Show fewer' : `+ ${out.length - RAN_OUT_SHOWN} more ran out`}
              </button>
            ) : null}
          </>
        ) : null}
        {problem ? <p className="wall-fz-problem" role="alert">{problem}</p> : null}
        <p className="wall-fz-note">Tap − when you take one out. Using the last one asks whether it goes on Groceries.</p>
      </aside>
      {sheet && stage.current ? createPortal(
        sheet === 'search'
          ? <FreezerSearchSheet state={state} start={query} onClose={() => setSheet(null)} onShow={(words) => { setQuery(words); setShelf(null); setSheet(null); }} />
          : <FreezerAddSheet state={state} startPlace={place} onClose={() => setSheet(null)} onAdded={(item) => { setSheet(null); setSaid(`${item.name} is in the ${PLACE_NAME[item.place]?.toLowerCase()}.`); setLast(null); void read(); }} />,
        stageEl()!,
      ) : null}
      {asking && stage.current ? createPortal(
        <LastOneSheet
          item={asking}
          onGroceries={() => { const item = asking; setAsking(null); void toGroceries(item); }}
          onRemove={() => { const item = asking; setAsking(null); void remove(item); }}
          onKeep={() => { const item = asking; setAsking(null); void keep(item); }}
        />,
        stageEl()!,
      ) : null}
    </div>
  );
}

function LastOneSheet({ item, onGroceries, onRemove, onKeep }: { item: FreezerItem; onGroceries: () => void; onRemove: () => void; onKeep: () => void }) {
  useWallHold(true, 'asking about the last one', item.id);
  return (
    <div className="wall-todo-scrim wall-fz-scrim wall-fz-askscrim" role="presentation">
      <section className="wall-fz-ask" role="alertdialog" aria-modal="true" aria-labelledby="wall-fz-ask-title">
        <h2 id="wall-fz-ask-title">That was the last {item.name}.</h2>
        <p>It was in the {PLACE_NAME[item.place]?.toLowerCase()}. Add it to the shopping list?</p>
        <div className="wall-fz-ask-row">
          <button type="button" className="is-go" onClick={onGroceries}>Yes, add to Groceries</button>
          <button type="button" onClick={onRemove}>No, just remove it</button>
          <button type="button" className="is-quiet" onClick={onKeep}>Oops, keep it</button>
        </div>
      </section>
    </div>
  );
}

function FreezerSearchSheet({ state, start, onClose, onShow }: {
  state: FreezerState | null; start: string; onClose: () => void; onShow: (words: string) => void;
}) {
  const [text, setText] = useState(start);
  useWallHold(true, 'searching the ingredients', text);
  const found = (state?.items ?? []).filter((i) => i.qty !== 0 && text.trim() && matches(i, text));
  const ideas = suggest(state, text, 5);
  return (
    <div className="wall-todo-scrim wall-fz-scrim" role="presentation">
      <section className="wall-todo-sheet" role="dialog" aria-modal="true" aria-label="Search the ingredients">
        <header className="wall-todo-sheet-head">
          <h2>Search the ingredients</h2>
          <button type="button" className="wall-todo-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        </header>
        <div className={`wall-todo-field${text ? '' : ' is-empty'}`} aria-live="polite">{text || 'Type part of a name: chick, sausage, milk…'}</div>
        <div className="wall-fz-suggest" role="group" aria-label="Suggestions">
          {!text.trim() ? <span className="wall-fz-found">Start typing: suggestions from what's in the house show here.</span>
            : ideas.length ? ideas.map((idea) => (
              <button key={idea} type="button" className="wall-todo-chip" onClick={() => onShow(idea)}>{idea}</button>
            )) : <span className="wall-fz-found">Nothing in the house matches “{text.trim()}”.</span>}
        </div>
        <Keyboard value={text} onChange={setText} max={40} label="Keyboard for the ingredients search" />
        <div className="wall-todo-sheet-foot">
          <span className="wall-fz-found" role="status">{text.trim() ? `${found.length} ${found.length === 1 ? 'thing matches' : 'things match'}` : ''}</span>
          <button type="button" className="wall-todo-go" disabled={!text.trim()} onClick={() => onShow(text.trim())}>
            {found.length ? `Show ${found.length}` : 'Show'}
          </button>
        </div>
      </section>
    </div>
  );
}

function FreezerAddSheet({ state, startPlace, onClose, onAdded }: {
  state: FreezerState | null; startPlace: string | null; onClose: () => void; onAdded: (item: FreezerItem) => void;
}) {
  const [step, setStep] = useState<'name' | 'shelf'>('name');
  const [text, setText] = useState('');
  const [where, setWhere] = useState<string>(startPlace ?? 'freezer');
  const [category, setCategory] = useState<string>('other');
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useWallHold(true, 'putting something in', text);
  const name = text.trim();
  const same = name ? (state?.items ?? []).find((i) => i.name.toLowerCase() === name.toLowerCase() && i.place === where) : undefined;
  const add = async (cat: string) => {
    if (!name || busy) return;
    setBusy(true);
    setProblem('');
    try {
      onAdded(await api.panelFreezerPutIn({ name, place: where, category: cat, qty: count, unit: same?.unit ?? '' }));
    } catch {
      setProblem('The wall could not reach the Déise. Nothing was added; try again.');
      setBusy(false);
    }
  };
  const next = () => {
    if (!name) return;
    // More of a thing already there keeps its food type: no need to ask.
    if (same) { void add(same.category); return; }
    const known = (state?.items ?? []).find((i) => i.name.toLowerCase() === name.toLowerCase());
    setCategory(known?.category ?? guessShelf(name) ?? 'other');
    setStep('shelf');
  };
  return (
    <div className="wall-todo-scrim wall-fz-scrim" role="presentation">
      <section className="wall-todo-sheet" role="dialog" aria-modal="true" aria-label="Put something in">
        <header className="wall-todo-sheet-head">
          <h2>{step === 'name' ? 'Put something in' : `${name}: which kind of food?`}</h2>
          <button type="button" className="wall-todo-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        </header>
        {step === 'name' ? (
          <>
            <div className="wall-fz-addrow">
              <div className={`wall-todo-field${text ? '' : ' is-empty'}`} aria-live="polite">{text || 'What is it?'}</div>
              <div className="wall-fz-count" role="group" aria-label="How many">
                <button type="button" aria-label="One fewer" disabled={count <= 1} onClick={() => setCount(Math.max(1, count - 1))}><StepIcon by={-1} /></button>
                <b>{count}</b>
                <button type="button" aria-label="One more" onClick={() => setCount(Math.min(99, count + 1))}><StepIcon by={1} /></button>
              </div>
            </div>
            <div className="wall-fz-whererow">
              <span className="wall-fz-whereask">Where?</span>
              <div className="wall-todo-chips wall-fz-where" role="group" aria-label="Where does it go?">
                {(state?.places ?? []).map((p) => (
                  <button key={p.id} type="button" className={`wall-todo-chip${where === p.id ? ' is-on' : ''}`} aria-pressed={where === p.id} onClick={() => setWhere(p.id)}>
                    <PlaceIcon place={p.id} className="wall-fz-place" />{p.label}
                  </button>
                ))}
              </div>
              <span className="wall-fz-found">{same ? `Already in the ${PLACE_NAME[where]?.toLowerCase()}: ${same.name} (${countText(same)}). This adds ${count} more.` : ''}</span>
            </div>
            <Keyboard value={text} onChange={setText} max={60} label="Keyboard for what goes in" />
            <div className="wall-todo-sheet-foot">
              {problem ? <p className="wall-todo-problem" role="alert">{problem}</p> : <span />}
              <button type="button" className="wall-todo-go" disabled={!name || busy} onClick={next}>{same ? (busy ? 'Adding…' : 'Put it in') : 'Next'}</button>
            </div>
          </>
        ) : (
          <>
            <p className="wall-fz-found">{count} into the {PLACE_NAME[where]?.toLowerCase()}. Pick the kind of food (the lit one is a guess).</p>
            <div className="wall-fz-typegrid" role="group" aria-label="Which kind of food?">
              {(state?.categories ?? []).map((c) => (
                <button key={c.id} type="button" className={`wall-todo-chip${category === c.id ? ' is-on' : ''}`} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>
                  {SHELF_SHORT[c.id] ?? c.label}
                </button>
              ))}
            </div>
            <div className="wall-todo-sheet-foot">
              <button type="button" className="wall-fz-back" onClick={() => setStep('name')}>‹ Back</button>
              {problem ? <p className="wall-todo-problem" role="alert">{problem}</p> : null}
              <button type="button" className="wall-todo-go" disabled={busy} onClick={() => void add(category)}>{busy ? 'Adding…' : 'Put it in'}</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
