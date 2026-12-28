/**
 * THE DÉISE (Erik, 2026-12-28): KITCHEN → Freezer on the wall. Shelf chips and Search along the top, the list
 * in three columns with − / + on each thing, and on the right: + Put something in, Ran out (+ Groceries /
 * Remove) and the last change with undo. Search and Put something in open the wall keyboard in a sheet.
 * Mockup approved: Freezer-mockup.png.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type FreezerItem, type FreezerState } from '../../../api.ts';
import { Keyboard } from '../../kit/Keyboard.tsx';
import { useWallHold } from '../../hold.ts';
import { StepIcon } from '../../../freezer/StepIcon.tsx';
import { countText, matches, presentShelves, ranOut, SHELF_SHORT, shelves, stockCount, type LastStep } from '../../../freezer/shared.ts';
import '../../home/todo-card.css';
import './wall-freezer.css';

/** Rows a column holds (64 px each); a shelf's heading takes one. */
export const FREEZER_COLUMN_ROWS = 11;
const COLUMNS = 3;
/** Ran-out things shown before "+ N more". */
const RAN_OUT_SHOWN = 4;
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
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [last, setLast] = useState<LastStep | null>(null);
  const [said, setSaid] = useState('');
  const [problem, setProblem] = useState('');
  const [sheet, setSheet] = useState<'search' | 'add' | null>(null);
  const [showAllOut, setShowAllOut] = useState(false);
  const live = useRef(true);
  const stage = useRef<HTMLDivElement | null>(null);

  const read = () => api.panelFreezer()
    .then((next) => { if (live.current) { setState(next); setProblem(''); } })
    .catch(() => { if (live.current) setProblem('The wall could not reach the freezer list.'); });

  useEffect(() => {
    live.current = true;
    if (!visible) return () => { live.current = false; };
    void read();
    const timer = window.setInterval(() => void read(), READ_EVERY_MS);
    return () => { live.current = false; window.clearInterval(timer); };
  }, [visible]);

  useEffect(() => { setPage(0); }, [shelf, query]);

  const swap = (fresh: FreezerItem) => setState((s) => (s ? { ...s, items: s.items.map((i) => (i.id === fresh.id ? fresh : i)) } : s));

  async function step(item: FreezerItem, by: -1 | 1) {
    const from = countText(item);
    try {
      const fresh = by < 0 ? await api.panelFreezerUse(item.id) : await api.panelFreezerMore(item.id);
      swap(fresh);
      setLast({ id: item.id, name: item.name, from, to: countText(fresh), by });
      setSaid('');
      setProblem('');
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

  const list = shelves(state, shelf, query);
  const entries: Entry[] = list.flatMap((s) => [
    { kind: 'shelf' as const, id: s.id, label: s.label },
    ...s.items.map((item) => ({ kind: 'item' as const, item })),
  ]);
  const pages = freezerPages(entries);
  const at = Math.min(page, pages.length - 1);
  const out = ranOut(state);
  const outShown = showAllOut ? out : out.slice(0, RAN_OUT_SHOWN);
  const chips = presentShelves(state);

  return (
    <div className="wall-fz" ref={stage}>
      <div className="wall-fz-left">
        <div className="wall-kr-chips wall-fz-chips">
          <button type="button" className={`wall-kr-chip${shelf === null ? ' is-on' : ''}`} aria-pressed={shelf === null} onClick={() => setShelf(null)}>
            All {state ? stockCount(state) : ''}
          </button>
          {chips.map((c) => (
            <button key={c.id} type="button" className={`wall-kr-chip${shelf === c.id ? ' is-on' : ''}`} aria-pressed={shelf === c.id} onClick={() => setShelf(shelf === c.id ? null : c.id)}>{c.short}</button>
          ))}
          {query ? (
            <button type="button" className="wall-kr-chip is-on wall-fz-searching" onClick={() => setQuery('')} aria-label={`Searching for ${query}. Clear the search`}>
              “{query}” <CloseIcon />
            </button>
          ) : (
            <button type="button" className="wall-kr-chip wall-fz-search" onClick={() => setSheet('search')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>Search
            </button>
          )}
        </div>
        <section className="wall-fz-grid" aria-label="What's in the freezer">
          {state === null ? <p className="wall-fz-none">Looking in the freezer…</p> : null}
          {state !== null && entries.length === 0 ? (
            <p className="wall-fz-none">{query ? `Nothing in the freezer matches “${query}”.` : 'The freezer list is empty. Put something in.'}</p>
          ) : null}
          {pages[at]!.map((column, c) => (
            <div key={`${at}-${c}`} className="wall-fz-col">
              {column.map((entry) => entry.kind === 'shelf' ? (
                <h3 key={`s-${entry.id}`} className="wall-fz-shelf">{entry.label.toUpperCase()}</h3>
              ) : (
                <div key={entry.item.id} className={`wall-fz-row${last?.id === entry.item.id ? ' is-moved' : ''}`}>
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
        <h2>The Freezer</h2>
        <p className="wall-fz-sub">{state === null ? 'looking…' : `${stockCount(state)} things`}</p>
        <button type="button" className="wall-fz-addbig" onClick={() => setSheet('add')}>+ Put something in</button>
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
        {last || said ? (
          <>
            <h3 className="wall-fz-k">JUST NOW</h3>
            <p className="wall-fz-last" role="status">
              {last ? <>{last.name} {last.from} → {last.to} · <button type="button" onClick={() => void undo()}>undo</button></> : said}
            </p>
          </>
        ) : null}
        {problem ? <p className="wall-fz-problem" role="alert">{problem}</p> : null}
        <p className="wall-fz-note">Tap − when you take one out. At zero it moves to Ran out: put it on Groceries, or take it off the list.</p>
      </aside>
      {sheet && stage.current ? createPortal(
        sheet === 'search'
          ? <FreezerSearchSheet state={state} start={query} onClose={() => setSheet(null)} onShow={(words) => { setQuery(words); setShelf(null); setSheet(null); }} />
          : <FreezerAddSheet state={state} onClose={() => setSheet(null)} onAdded={(item) => { setSheet(null); setSaid(`${item.name} is in the freezer.`); setLast(null); void read(); }} />,
        stage.current.closest<HTMLElement>('[data-wall="stage"]') ?? stage.current,
      ) : null}
    </div>
  );
}

function FreezerSearchSheet({ state, start, onClose, onShow }: {
  state: FreezerState | null; start: string; onClose: () => void; onShow: (words: string) => void;
}) {
  const [text, setText] = useState(start);
  useWallHold(true, 'searching the freezer', text);
  const label = (id: string) => state?.categories.find((c) => c.id === id)?.label ?? '';
  const found = (state?.items ?? []).filter((i) => i.qty !== 0 && text.trim() && matches(i, text, label(i.category)));
  const preview = found.slice(0, 4).map((i) => i.name).join(' · ');
  return (
    <div className="wall-todo-scrim wall-fz-scrim" role="presentation">
      <section className="wall-todo-sheet" role="dialog" aria-modal="true" aria-label="Search the freezer">
        <header className="wall-todo-sheet-head">
          <h2>Search the freezer</h2>
          <button type="button" className="wall-todo-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        </header>
        <div className={`wall-todo-field${text ? '' : ' is-empty'}`} aria-live="polite">{text || 'Type part of a name: chick, sausage, corn…'}</div>
        <p className="wall-fz-found" role="status">
          {!text.trim() ? 'Everything shows until you type.' : found.length === 0 ? 'Nothing matches yet.' : `${found.length} ${found.length === 1 ? 'thing matches' : 'things match'}: ${preview}${found.length > 4 ? ' …' : ''}`}
        </p>
        <Keyboard value={text} onChange={setText} max={40} label="Keyboard for the freezer search" />
        <div className="wall-todo-sheet-foot">
          <span />
          <button type="button" className="wall-todo-go" disabled={!text.trim()} onClick={() => onShow(text.trim())}>
            {found.length ? `Show ${found.length}` : 'Show'}
          </button>
        </div>
      </section>
    </div>
  );
}

function FreezerAddSheet({ state, onClose, onAdded }: {
  state: FreezerState | null; onClose: () => void; onAdded: (item: FreezerItem) => void;
}) {
  const [text, setText] = useState('');
  const [category, setCategory] = useState<string>('other');
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useWallHold(true, 'putting something in the freezer', text);
  const same = text.trim() ? (state?.items ?? []).find((i) => i.name.toLowerCase() === text.trim().toLowerCase()) : undefined;
  // Typing a name the freezer knows picks its shelf, so "more of the same" lands where it was.
  useEffect(() => { if (same) setCategory(same.category); }, [same?.id]);
  const add = async () => {
    const name = text.trim();
    if (!name || busy) return;
    setBusy(true);
    setProblem('');
    try {
      const item = await api.panelFreezerPutIn({ name, category, qty: count, unit: same?.unit ?? '' });
      onAdded(item);
    } catch {
      setProblem('The wall could not reach the Déise. Nothing was added; try again.');
      setBusy(false);
    }
  };
  return (
    <div className="wall-todo-scrim wall-fz-scrim" role="presentation">
      <section className="wall-todo-sheet" role="dialog" aria-modal="true" aria-label="Put something in the freezer">
        <header className="wall-todo-sheet-head">
          <h2>Put something in</h2>
          <button type="button" className="wall-todo-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        </header>
        <div className="wall-fz-addrow">
          <div className={`wall-todo-field${text ? '' : ' is-empty'}`} aria-live="polite">{text || 'What is it?'}</div>
          <div className="wall-fz-count" role="group" aria-label="How many">
            <button type="button" aria-label="One fewer" disabled={count <= 1} onClick={() => setCount(Math.max(1, count - 1))}><StepIcon by={-1} /></button>
            <b>{count}</b>
            <button type="button" aria-label="One more" onClick={() => setCount(Math.min(99, count + 1))}><StepIcon by={1} /></button>
          </div>
        </div>
        <p className="wall-fz-found">{same ? `Already in: ${same.name} (${countText(same)}). This adds ${count} more.` : 'Which shelf?'}</p>
        <div className="wall-todo-chips wall-fz-shelves" role="group" aria-label="Which shelf?">
          {(state?.categories ?? []).map((c) => (
            <button key={c.id} type="button" className={`wall-todo-chip${category === c.id ? ' is-on' : ''}`} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>
              {SHELF_SHORT[c.id] ?? c.label}
            </button>
          ))}
        </div>
        <Keyboard value={text} onChange={setText} max={60} label="Keyboard for what goes in the freezer" />
        <div className="wall-todo-sheet-foot">
          {problem ? <p className="wall-todo-problem" role="alert">{problem}</p> : <span />}
          <button type="button" className="wall-todo-go" disabled={!text.trim() || busy} onClick={() => void add()}>{busy ? 'Adding…' : 'Put it in'}</button>
        </div>
      </section>
    </div>
  );
}
