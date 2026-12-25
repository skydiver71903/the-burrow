/**
 * THE DÉISE (Erik, 2026-12-25): the phone's To Do tab, the house's one list (server/modules/todo). Add a job,
 * for anyone or for one person; tick it off with the circle (a tick shows for a few seconds, and a second tap
 * undoes it); tap the words to change them or the person; ✕ deletes. The same list is the wall's To Do card.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type Person, type TodoItem, type TodoPerson, type TodoState } from '../api.ts';
import { portraitUrl } from '../portrait.ts';
import { Masthead } from '../ui.tsx';
import './todo.css';

const REFRESH_MS = 20_000;
/** A ticked job leaves the list a little after the server stops listing it (TODO_DONE_SHOWN_MS). */
const TICK_GONE_MS = 8_500;

export function TodoFace({ person, size = 36 }: { person: TodoPerson | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (!person) return <span className="todo-tick-ring" style={{ width: size - 6, height: size - 6 }} aria-hidden="true" />;
  return (
    <span className="todo-face" style={{ width: size, height: size, fontSize: Math.round(size * .44) }} aria-hidden="true">
      {person.portrait && !failed
        ? <img src={portraitUrl(person.portrait)} alt="" onError={() => setFailed(true)} />
        : Array.from(person.name)[0]?.toUpperCase()}
    </span>
  );
}

function WhoChips({ people, value, onChange, disabled }: {
  people: TodoPerson[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
}) {
  return (
    <div className="todo-chips" role="group" aria-label="Who is it for?">
      <button type="button" className={`todo-chip${value === null ? ' is-on' : ''}`} aria-pressed={value === null} disabled={disabled} onClick={() => onChange(null)}>
        Anyone
      </button>
      {people.map((person) => (
        <button key={person.id} type="button" className={`todo-chip${value === person.id ? ' is-on' : ''}`} aria-pressed={value === person.id} disabled={disabled} onClick={() => onChange(person.id)}>
          <TodoFace person={person} size={28} />{person.name}
        </button>
      ))}
    </div>
  );
}

export function Todo({ me: _me }: { me: Person }) {
  const [state, setState] = useState<TodoState | null>(null);
  const [words, setWords] = useState('');
  const [who, setWho] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string; user_id: string | null } | null>(null);
  const mounted = useRef(true);
  const reads = useRef(0);

  const read = async () => {
    const n = ++reads.current;
    try {
      const next = await api.todo();
      if (mounted.current && n === reads.current) { setState(next); setProblem(null); }
    } catch {
      if (mounted.current && n === reads.current) setProblem('The list did not answer. Pull down or try again in a minute.');
    }
  };

  useEffect(() => {
    mounted.current = true;
    void read();
    const timer = window.setInterval(() => void read(), REFRESH_MS);
    return () => { mounted.current = false; window.clearInterval(timer); };
  }, []);

  // A ticked job goes from the list once its few seconds are up.
  const ticked = state?.items.filter((item) => item.done_at !== null) ?? [];
  useEffect(() => {
    if (!ticked.length) return;
    const timer = window.setTimeout(() => void read(), TICK_GONE_MS);
    return () => window.clearTimeout(timer);
  }, [ticked.map((item) => item.id + item.done_at).join()]);

  const act = async (work: () => Promise<unknown>, failed: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
      await read();
      return true;
    } catch (error) {
      setProblem(error instanceof Error && error.message ? `${failed} ${error.message}.` : failed);
      return false;
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const text = words.trim();
    if (!text) return;
    if (await act(() => api.addTodo(text, who), 'That job was not added.')) { setWords(''); setWho(null); }
  };

  const tick = (item: TodoItem) => {
    const done = item.done_at === null;
    // Shown at once; the read after the save confirms it.
    setState((now) => now && { ...now, items: now.items.map((row) => row.id === item.id ? { ...row, done_at: done ? new Date().toISOString() : null } : row) });
    void act(() => api.changeTodo(item.id, { done }), 'That job was not ticked.');
  };

  const people = state?.people ?? [];
  const personOf = (id: string | null) => people.find((person) => person.id === id) ?? null;
  const items = state?.items ?? [];

  return (
    <div className="todo-page">
      <Masthead title="To Do" sub="the house list · on the kitchen wall" />
      <form className="todo-card todo-add" onSubmit={(event) => void add(event)}>
        <label className="todo-label" htmlFor="todo-words">Add a job</label>
        <input id="todo-words" className="todo-input" value={words} maxLength={120} placeholder="Take the bins out…"
          enterKeyHint="done" autoComplete="off" onChange={(event) => setWords(event.currentTarget.value)} />
        <p className="todo-label">Who? <em>optional</em></p>
        <WhoChips people={people} value={who} onChange={setWho} disabled={busy} />
        <button type="submit" className="todo-go" disabled={busy || !words.trim()}>Add</button>
      </form>
      {problem ? <p className="todo-problem" role="alert">{problem}</p> : null}
      <section className="todo-card" aria-label="The list">
        {state === null && !problem ? <p className="todo-empty">Reading the list…</p> : null}
        {state !== null && items.length === 0 ? <p className="todo-empty"><b>Nothing to do</b>Add a job above when the house needs something.</p> : null}
        {items.length ? (
          <ul className="todo-list">
            {items.map((item) => {
              const person = personOf(item.user_id);
              const done = item.done_at !== null;
              if (editing?.id === item.id) {
                return (
                  <li key={item.id} className="todo-row is-editing">
                    <input className="todo-input" value={editing.text} maxLength={120} aria-label="The job" autoFocus
                      onChange={(event) => setEditing({ ...editing, text: event.currentTarget.value })} />
                    <WhoChips people={people} value={editing.user_id} onChange={(user_id) => setEditing({ ...editing, user_id })} disabled={busy} />
                    <div className="todo-edit-actions">
                      <button type="button" className="todo-quiet" onClick={() => setEditing(null)}>Cancel</button>
                      <button type="button" className="todo-go" disabled={busy || !editing.text.trim()}
                        onClick={() => void act(() => api.changeTodo(item.id, { text: editing.text, user_id: editing.user_id }), 'That change was not saved.').then((ok) => { if (ok) setEditing(null); })}>
                        Save
                      </button>
                    </div>
                  </li>
                );
              }
              return (
                <li key={item.id} className={`todo-row${done ? ' is-done' : ''}`}>
                  <button type="button" className="todo-tick" aria-pressed={done}
                    aria-label={done ? `Undo: ${item.text}` : `Tick off: ${item.text}${person ? ` (${person.name})` : ''}`}
                    disabled={busy} onClick={() => tick(item)}>
                    {done ? <span className="todo-check" aria-hidden="true" /> : <TodoFace person={person} />}
                  </button>
                  <button type="button" className="todo-words" disabled={done} onClick={() => setEditing({ id: item.id, text: item.text, user_id: item.user_id })}>
                    <span>{item.text}</span>{person ? <small>{person.name}</small> : null}
                  </button>
                  <button type="button" className="todo-x" aria-label={`Delete: ${item.text}`} disabled={busy}
                    onClick={() => void act(() => api.removeTodo(item.id), 'That job was not deleted.')}>✕</button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>
    </div>
  );
}
