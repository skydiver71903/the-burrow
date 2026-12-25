/**
 * THE DÉISE (Erik, 2026-12-25; mockup var/mockup-todo.html, "go"): the home board's To Do card, in place of
 * the Burrow's chore rings. Empty says "Nothing to do". A job for a person wears their face (their family-card
 * photo, else their letter); a job for anyone wears an empty circle. People's jobs come first. Three rows fit;
 * past that the last row opens the whole list. Tapping a job ticks it off: it shows the tick for a few seconds
 * and then goes (a second tap in that time undoes it). "+ Add" opens a sheet with the wall's keyboard and the
 * family's faces for "Who?" (optional, starts on Anyone).
 *
 * The card reads its own list (GET /api/panel/m/todo/state) after every change and every 20 seconds, starting
 * from the panel's `todo` block, so a tick or an add shows at once.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type TodoItem, type TodoPerson, type TodoState } from '../../api.ts';
import { useWallHold } from '../hold.ts';
import { Keyboard } from '../kit/Keyboard.tsx';
import { PersonMark } from '../people/PersonMark.tsx';
import './todo-card.css';

const REFRESH_MS = 20_000;
/** A ticked job leaves a little after the server stops listing it (TODO_DONE_SHOWN_MS, 8 s). */
const TICK_GONE_MS = 8_500;
/** Rows the card holds; past this the last row is "+ N more". */
export const TODO_CARD_ROWS = 3;
const TEXT_MAX = 120;

function CloseIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" /></svg>;
}

function initialOf(name: string): string {
  return Array.from(name)[0]?.toUpperCase() ?? '?';
}

export function TodoMark({ person }: { person: TodoPerson | null }) {
  if (!person) return <span className="wall-todo-circle" aria-hidden="true" />;
  return <b className="wall-todo-face" aria-hidden="true"><PersonMark shape="ring" id={person.id} initial={initialOf(person.name)} /></b>;
}

function useTodoList(block: TodoState | undefined) {
  const [fetched, setFetched] = useState<TodoState | null>(null);
  const reads = useRef(0);
  const read = async () => {
    const n = ++reads.current;
    try {
      const next = await api.panelTodo();
      if (n === reads.current) setFetched(next);
    } catch { /* the panel's next read brings it */ }
  };
  useEffect(() => {
    void read();
    const timer = window.setInterval(() => void read(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);
  const state = fetched ?? block ?? null;
  const ticked = state?.items.filter((row) => row.done_at !== null) ?? [];
  useEffect(() => {
    if (!ticked.length) return;
    const timer = window.setTimeout(() => void read(), TICK_GONE_MS);
    return () => window.clearTimeout(timer);
  }, [ticked.map((row) => row.id + row.done_at).join()]);
  return { state, setState: (next: TodoState) => setFetched(next), read };
}

function Row({ item, person, onTick }: { item: TodoItem; person: TodoPerson | null; onTick: (item: TodoItem) => void }) {
  const done = item.done_at !== null;
  return (
    <li>
      <button type="button" className={`wall-todo-row${done ? ' is-done' : ''}`} data-wall-todo={item.id} aria-pressed={done}
        aria-label={done ? `Undo: ${item.text}` : `Tick off: ${item.text}${person ? `, for ${person.name}` : ''}`} onClick={() => onTick(item)}>
        {done ? <span className="wall-todo-check" aria-hidden="true" /> : <TodoMark person={person} />}
        <span className="wall-todo-text">{item.text}</span>
        {person && !done ? <span className="wall-todo-who">{person.name}</span> : null}
      </button>
    </li>
  );
}

export function TodoCard({ block }: { block: TodoState | undefined }) {
  const { state, setState, read } = useTodoList(block);
  const [sheet, setSheet] = useState<{ kind: 'add' | 'all'; stage: HTMLElement } | null>(null);
  const items = state?.items ?? [];
  const people = state?.people ?? [];
  const personOf = (id: string | null) => people.find((person) => person.id === id) ?? null;

  const tick = (item: TodoItem) => {
    const done = item.done_at === null;
    if (state) setState({ ...state, items: state.items.map((row) => row.id === item.id ? { ...row, done_at: done ? new Date().toISOString() : null } : row) });
    api.panelTodoDone(item.id, done).then(() => read(), () => read());
  };

  const open = (kind: 'add' | 'all', from: HTMLElement) => {
    const stage = from.closest<HTMLElement>('[data-wall="stage"]');
    if (stage) setSheet({ kind, stage });
  };

  const over = items.length > TODO_CARD_ROWS;
  const shown = over ? items.slice(0, TODO_CARD_ROWS - 1) : items;
  return (
    <section className="wall-card wall-todo" data-wall-card="tasks" aria-label="To Do">
      <h2 className="wall-label">To Do
        <button type="button" className="wall-todo-add" onClick={(event) => open('add', event.currentTarget)}><b aria-hidden="true">+</b>Add</button>
      </h2>
      {state && items.length === 0 ? (
        <p className="wall-todo-empty"><b>Nothing to do</b><span>Tap + Add when the house needs something</span></p>
      ) : (
        <ul className="wall-todo-list">
          {shown.map((item) => <Row key={item.id} item={item} person={personOf(item.user_id)} onTick={tick} />)}
          {over ? (
            <li>
              <button type="button" className="wall-todo-more" onClick={(event) => open('all', event.currentTarget)}>
                + {items.length - shown.length} more · tap to see them all
              </button>
            </li>
          ) : null}
        </ul>
      )}
      {sheet ? createPortal(
        sheet.kind === 'add'
          ? <TodoAddSheet people={people} onClose={() => setSheet(null)} onAdded={() => { setSheet(null); void read(); }} />
          : <TodoAllSheet items={items} personOf={personOf} onTick={tick} onAdd={() => setSheet({ kind: 'add', stage: sheet.stage })} onClose={() => setSheet(null)} />,
        sheet.stage,
      ) : null}
    </section>
  );
}

function Who({ people, value, onChange }: { people: TodoPerson[]; value: string | null; onChange: (id: string | null) => void }) {
  return (
    <div className="wall-todo-chips" role="group" aria-label="Who is it for?">
      <button type="button" className={`wall-todo-chip${value === null ? ' is-on' : ''}`} aria-pressed={value === null} onClick={() => onChange(null)}>Anyone</button>
      {people.map((person) => (
        <button key={person.id} type="button" className={`wall-todo-chip${value === person.id ? ' is-on' : ''}`} aria-pressed={value === person.id} onClick={() => onChange(person.id)}>
          <TodoMark person={person} />{person.name}
        </button>
      ))}
    </div>
  );
}

export function TodoAddSheet({ people, onClose, onAdded }: { people: TodoPerson[]; onClose: () => void; onAdded: () => void }) {
  const [text, setText] = useState('');
  const [who, setWho] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useWallHold(true, 'adding a job', text);
  const add = async () => {
    const words = text.trim();
    if (!words || busy) return;
    setBusy(true);
    setProblem('');
    try {
      await api.panelAddTodo(words, who);
      onAdded();
    } catch {
      setProblem('The wall could not reach the Déise. Nothing was added; try again.');
      setBusy(false);
    }
  };
  return (
    <div className="wall-todo-scrim" role="presentation">
      <section className="wall-todo-sheet" role="dialog" aria-modal="true" aria-label="Add to To Do">
        <header className="wall-todo-sheet-head">
          <h2>Add to To Do</h2>
          <button type="button" className="wall-todo-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        </header>
        <div className={`wall-todo-field${text ? '' : ' is-empty'}`} aria-live="polite">{text || 'What needs doing?'}</div>
        <p className="wall-todo-ask">Who? <em>optional</em></p>
        <Who people={people} value={who} onChange={setWho} />
        <Keyboard value={text} onChange={setText} max={TEXT_MAX} label="Keyboard for the job" />
        <div className="wall-todo-sheet-foot">
          {problem ? <p className="wall-todo-problem" role="alert">{problem}</p> : <span />}
          <button type="button" className="wall-todo-go" disabled={!text.trim() || busy} onClick={() => void add()}>{busy ? 'Adding…' : 'Add'}</button>
        </div>
      </section>
    </div>
  );
}

function TodoAllSheet({ items, personOf, onTick, onAdd, onClose }: {
  items: TodoItem[];
  personOf: (id: string | null) => TodoPerson | null;
  onTick: (item: TodoItem) => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  useWallHold(true, 'reading the To Do list');
  return (
    <div className="wall-todo-scrim" role="presentation">
      <section className="wall-todo-sheet is-all" role="dialog" aria-modal="true" aria-label="The whole To Do list">
        <header className="wall-todo-sheet-head">
          <h2>To Do <em>{items.filter((row) => row.done_at === null).length} on the list · tap one to tick it off</em></h2>
          <button type="button" className="wall-todo-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        </header>
        {items.length === 0 ? <p className="wall-todo-empty"><b>Nothing to do</b></p> : (
          <ul className="wall-todo-list is-all">
            {items.map((item) => <Row key={item.id} item={item} person={personOf(item.user_id)} onTick={onTick} />)}
          </ul>
        )}
        <div className="wall-todo-sheet-foot">
          <span />
          <button type="button" className="wall-todo-go" onClick={onAdd}>+ Add a job</button>
        </div>
      </section>
    </div>
  );
}

/** FAMILY's page: the whole list, big, with + Add. */
export function TodoWallPage({ block }: { block: TodoState | undefined }) {
  const { state, setState, read } = useTodoList(block);
  const [adding, setAdding] = useState<HTMLElement | null>(null);
  const items = state?.items ?? [];
  const people = state?.people ?? [];
  const personOf = (id: string | null) => people.find((person) => person.id === id) ?? null;
  const tick = (item: TodoItem) => {
    const done = item.done_at === null;
    if (state) setState({ ...state, items: state.items.map((row) => row.id === item.id ? { ...row, done_at: done ? new Date().toISOString() : null } : row) });
    api.panelTodoDone(item.id, done).then(() => read(), () => read());
  };
  const open = items.filter((row) => row.done_at === null).length;
  return (
    <section className="wall-todo-page" aria-label="To Do">
      <header className="wall-todo-page-head">
        <h2>To Do <em>{open === 0 ? 'nothing on the list' : `${open} on the list · tap one to tick it off`}</em></h2>
        <button type="button" className="wall-todo-go" onClick={(event) => setAdding(event.currentTarget.closest<HTMLElement>('[data-wall="stage"]'))}>+ Add a job</button>
      </header>
      {state && items.length === 0 ? <p className="wall-todo-empty"><b>Nothing to do</b><span>Tap + Add a job when the house needs something</span></p> : (
        <ul className="wall-todo-list is-page">
          {items.map((item) => <Row key={item.id} item={item} person={personOf(item.user_id)} onTick={tick} />)}
        </ul>
      )}
      {adding ? createPortal(<TodoAddSheet people={people} onClose={() => setAdding(null)} onAdded={() => { setAdding(null); void read(); }} />, adding) : null}
    </section>
  );
}
