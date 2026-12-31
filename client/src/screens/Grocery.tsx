import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  api,
  isRefusal,
  type GroceryItem,
  type GroceryState,
  type Person,
} from '../api.ts';
import { readSince, saveLanded } from '../draft.ts';
import { kept } from '../kept.ts';
import { TickGuard, tapPoint, type TapPoint } from '../tick.ts';
import { placeNotice } from '../notice.ts';
import { Masthead } from '../ui.tsx';
import { KitchenSwitch } from './Recipes.tsx';
import { createPortal } from 'react-dom';

type MaybeResult = boolean | void | Promise<boolean | void>;
/** A read of the list: its place in the screen's order (`n`) and the save count when it was sent (`at`). */
type ListRead = { readonly n: number; readonly at: number };

type GroceryViewProps = {
  state: GroceryState;
  pending: string | null;
  notice: string | null;
  onAddItem: (name: string, qtyNote?: string) => MaybeResult;
  onDoneItem: (id: string, at?: TapPoint) => MaybeResult;
  /** THE DÉISE (Dec 31): tap an item's name to change it. */
  onEditItem?: (item: GroceryItem) => void;
  /** THE DÉISE (Dec 31): show another of the family's lists. */
  onPickList?: (entityId: string) => void;
  /** Items shown checked before the server has answered: the one tick that runs ahead (ISC-61, ISA Decisions 2026-11-13 07:50). */
  ticked?: ReadonlySet<string>;
  /** True while that item's check-off is saving: its box alone wears the in-flight cue (ISC-59). */
  saving?: (id: string) => boolean;
  /** THE DÉISE: the Kitchen's Recipes | Groceries switch, when the screen can move. */
  go?: (path: string) => void;
};
const NONE: ReadonlySet<string> = new Set();
const NOT_SAVING = () => false;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The grocery list did not answer.';
}

function requesterLine(item: GroceryItem): string {
  return [...new Set([item.added_by_name, ...item.requesters])].join(' + ');
}

function ItemAddForm({
  historyNames,
  busy,
  onAdd,
}: {
  historyNames: string[];
  busy: boolean;
  onAdd: (name: string, qtyNote?: string) => MaybeResult;
}) {
  const [name, setName] = useState('');
  const [qtyNote, setQtyNote] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const itemName = name.trim();
    const note = qtyNote.trim();
    if (!itemName || busy) return;
    const accepted = await onAdd(itemName, note || undefined);
    if (accepted === false) return;
    setName('');
    setQtyNote('');
    nameRef.current?.focus();
  }

  return (
    <form className="card grocery-card grocery-add" onSubmit={(event) => void submit(event)}>
      <label className="grocery-field grocery-item-field">
        <span>What do we need?</span>
        <input
          ref={nameRef}
          className="grocery-text-input"
          type="text"
          value={name}
          list="grocery-history"
          autoComplete="off"
          enterKeyHint="done"
          required
          disabled={busy}
          onChange={(event) => setName(event.currentTarget.value)}
        />
      </label>
      <label className="grocery-field grocery-note-field">
        <span>Qty / note <small>optional</small></span>
        <input
          className="grocery-text-input"
          type="text"
          value={qtyNote}
          enterKeyHint="done"
          disabled={busy}
          onChange={(event) => setQtyNote(event.currentTarget.value)}
        />
      </label>
      <button className="grocery-action grocery-add-action" type="submit" disabled={busy || !name.trim()}>
        {busy ? 'Adding…' : 'Add to the list'}
      </button>
      <datalist id="grocery-history">
        {historyNames.map((historyName) => (
          <option value={historyName} key={historyName} />
        ))}
      </datalist>
    </form>
  );
}

function IntakeItemRow({
  item,
  busy,
  checked,
  saving,
  onDone,
  onEdit,
}: {
  item: GroceryItem;
  busy: boolean;
  checked: boolean;
  saving: boolean;
  onDone: (id: string, at?: TapPoint) => MaybeResult;
  onEdit?: (item: GroceryItem) => void;
}) {
  return (
    <li className="grocery-intake-item">
      <button type="button" className="grocery-item-copy grocery-item-edit" disabled={!onEdit || busy}
        aria-label={`Change ${item.name}`} onClick={() => onEdit?.(item)}>
        <strong>{item.name}</strong>
        {item.qty_note ? <span className="grocery-qty">{item.qty_note}</span> : null}
        <small>{requesterLine(item)}</small>
      </button>
      <label className="grocery-check">
        <input
          type="checkbox"
          checked={checked}
          disabled={busy}
          data-grocery-done={item.id}
          aria-label={`Check off ${item.name}`}
          data-saving={saving ? '' : undefined}
          // The change event is the click's own, so its point is where the finger landed (none for a key press). That
          // point tells a second tap at the same spot from a tap on the row that slid up under it (ISC-63).
          onChange={(event) => void onDone(item.id, tapPoint(event?.nativeEvent as MouseEvent | undefined))}
        />
      </label>
    </li>
  );
}

function IntakeGroup({
  items,
  pending,
  ticked,
  saving,
  onDone,
  onEdit,
}: {
  items: GroceryItem[];
  pending: string | null;
  ticked: ReadonlySet<string>;
  saving: (id: string) => boolean;
  onDone: (id: string, at?: TapPoint) => MaybeResult;
  onEdit?: (item: GroceryItem) => void;
}) {
  return (
    <section className="card grocery-card grocery-intake-group">
      <ul className="grocery-intake-list">
        {items.map((item) => (
          <IntakeItemRow
            item={item}
            busy={pending !== null}
            checked={ticked.has(item.id) || pending === `done:${item.id}`}
            saving={saving(item.id)}
            onDone={onDone}
            onEdit={onEdit}
            key={item.id}
          />
        ))}
      </ul>
    </section>
  );
}

export function GroceryUnavailable({
  loaded,
  notice,
  onRetry,
}: {
  loaded: boolean;
  notice: string | null;
  onRetry: () => void;
}) {
  return (
    <main className="grocery-page">
      <Masthead title="Groceries" sub="The family list" />
      <div className="grocery-stack">
        {loaded ? (
          <section className="card grocery-card grocery-status-card" role="alert">
            <p>{notice ?? 'The grocery list could not be opened.'}</p>
            <button className="grocery-action" type="button" onClick={onRetry}>
              Try again
            </button>
          </section>
        ) : (
          <p className="grocery-loading" role="status">Gathering the list…</p>
        )}
      </div>
    </main>
  );
}

export function GroceryView({
  state,
  pending,
  notice,
  onAddItem,
  onDoneItem,
  onEditItem,
  onPickList,
  ticked = NONE,
  saving = NOT_SAVING,
  go,
}: GroceryViewProps) {
  return (
    <main className="grocery-page">
      <Masthead title="Groceries" sub="The family list" />
      {go ? <KitchenSwitch on="grocery" go={go} /> : null}
      <div className="grocery-stack">
        {notice ? <p ref={(el) => placeNotice(el)} className="grocery-notice page-notice" role="status">{notice}</p> : null}
        {(state.lists?.length ?? 0) > 1 ? (
          <div className="grocery-lists" role="group" aria-label="Which list">
            {state.lists!.map((l) => (
              <button key={l.entity_id} type="button" className={`grocery-listchip${l.entity_id === state.list ? ' is-on' : ''}`}
                aria-pressed={l.entity_id === state.list} onClick={() => onPickList?.(l.entity_id)}>
                {l.name}<span>{l.count}</span>
              </button>
            ))}
          </div>
        ) : null}

        <section className="grocery-region" aria-labelledby="grocery-intake-heading">
          <h2 className="grocery-region-title" id="grocery-intake-heading">THE INTAKE</h2>
          <div className="grocery-add-grid">
            <ItemAddForm
              historyNames={state.history_names}
              busy={pending === 'add-item'}
              onAdd={onAddItem}
            />
          </div>
          {state.items.length > 0 ? (
            <IntakeGroup
              items={state.items}
              pending={pending}
              ticked={ticked}
              saving={saving}
              onDone={onDoneItem}
              onEdit={onEditItem}
            />
          ) : (
            <section className="card grocery-card grocery-empty">
              Nothing is waiting on the list.
            </section>
          )}
        </section>
      </div>
    </main>
  );
}

export function Grocery({ me: _me, go }: { me: Person; go?: (path: string) => void }) {
  const [state, setState] = useState<GroceryState | null>(() => kept(() => api.groceryState()) ?? null);
  // THE DÉISE (Dec 31): which of the family's AnyList lists is showing (undefined: the main one); api remembers it
  const chosen = useRef<string | undefined>(undefined);
  useEffect(() => () => api.viewGroceryList(undefined), []);
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<GroceryItem | null>(null);
  // The check-off is a tick (smooth pass, CONTRACT.md §11): one guard, one key per item, so only the box tapped shows the
  // cue and a second tap at the same spot sends nothing. Groceries is the one tick that runs ahead of the server (ISA
  // Decisions 2026-11-13 07:50): the box shows checked at the tap, and `ticked` holds those items until the list is read.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const [, rerender] = useState(0);
  const mounted = useRef(true);
  const reads = useRef(0);
  // Every save here (a check-off, an added item) is counted, and every read of the list lands through landList: the
  // newest read wins (`reads`), and an answer to a read sent before a later save is read again (fix6; live, the shared
  // `pending` kept the add and a check-off's refresh apart).
  const saves = useRef(0);
  const [guard] = useState(() => new TickGuard(() => { if (mounted.current) rerender((n) => n + 1); }, { serial: true }));
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  /** Every read of the list on this screen (the first load and its retry, an add's refresh, a tick's re-read) takes a
   *  ticket here and lands through landList: one order for all of them (fix6). */
  function beginRead(): ListRead {
    return { n: ++reads.current, at: saves.current };
  }

  /** Lands a list read: the newest read wins, so one begun before another is never applied over it; and an answer to
   *  a read sent before a later save is read again first (readSince). Whatever list lands hands the checked-ahead
   *  paint over (a tick whose row went is dropped). False when a newer read took its place. */
  async function landList(read: ListRead, answer: GroceryState): Promise<boolean> {
    const next = saves.current === read.at ? answer : await readSince(saves, () => api.groceryState());
    if (!mounted.current || read.n !== reads.current) return false;
    setState(next);
    setTicked((held) => new Set([...held].filter((id) => next.items.some((item) => item.id === id))));
    return true;
  }

  /** Reads the list after a tick. The tick's own words stay on screen: only a read after a saved tick takes the message
   *  away (`saved`). */
  async function reread(saved: boolean): Promise<void> {
    const read = beginRead();
    try {
      if (!(await landList(read, await api.groceryState()))) return;
      if (saved) setNotice(null);
    } catch (error) {
      if (!mounted.current || read.n !== reads.current) return;
      if (isRefusal(error)) setState(null);
      if (saved) setNotice(`The change succeeded, but the grocery list could not refresh. ${errorMessage(error)}`);
    } finally {
      if (mounted.current) setLoaded(true);
    }
  }

  async function checkOff(id: string, at?: TapPoint): Promise<void> {
    await guard.run({
      key: `grocery:done:${id}`,
      type: 'grocery',
      at,
      ahead: {
        paint: () => setTicked((held) => new Set(held).add(id)),
        unpaint: () => setTicked((held) => { const next = new Set(held); next.delete(id); return next; }),
      },
      write: async () => { const done = await api.checkOffGroceryItem(id); saveLanded(saves); return done; },
      // Told after the key is free: say so in plain words, and read the list again in case the save landed.
      failed: (message) => {
        if (!mounted.current) return;
        setNotice(message);
        void reread(false);
      },
      // Saved: the list is read again while the box still saves and still shows checked, so it is never free on a row
      // the screen still draws from before the save. The read hands the paint over (reread drops a tick whose row went).
      landed: () => reread(true),
    });
  }

  async function load(): Promise<boolean> {
    setLoaded(false);
    setNotice(null);
    const read = beginRead();
    try {
      await landList(read, await api.groceryState());
      return true;
    } catch (error) {
      if (read.n !== reads.current) return false;
      if (isRefusal(error)) setState(null);     // a refused list comes down; any other failure keeps it (ISC-94, ISC-36)
      setNotice(errorMessage(error));
      return false;
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function run(key: string, action: () => Promise<unknown>): Promise<boolean> {
    if (pending !== null) return false;
    setPending(key);
    setNotice(null);
    try {
      await action();
      saveLanded(saves);
    } catch (error) {
      setNotice(errorMessage(error));
      setPending(null);
      setLoaded(true);
      return false;
    }

    const read = beginRead();
    try {                  // the list stays on screen; every checkbox stays disabled until the refresh settles
      const next = await api.groceryState();
      // Only a list that lands takes the words down: a refresh a newer read overtook (a tick's, after its failure) leaves
      // that tick's words where they are (fix10).
      if (await landList(read, next)) setNotice(null);
    } catch (error) {
      if (read.n === reads.current) {
        if (isRefusal(error)) setState(null);
        setNotice(
          `The change succeeded, but the grocery list could not refresh. ${errorMessage(error)}`,
        );
      }
    } finally {
      setPending(null);
      setLoaded(true);
    }
    return true;
  }

  if (!state) {
    return (
      <GroceryUnavailable
        loaded={loaded}
        notice={notice}
        onRetry={() => void load()}
      />
    );
  }

  async function saveEdit(id: string, change: { name: string; qty_note: string | null }): Promise<boolean> {
    return run(`edit:${id}`, () => api.editGroceryItem(id, change));
  }
  async function takeOff(id: string): Promise<void> {
    setEditing(null);
    await checkOff(id);
  }

  return (
    <>
    <GroceryView
      state={state}
      pending={pending}
      notice={notice}
      ticked={ticked}
      saving={(id) => guard.saving(`grocery:done:${id}`)}
      onAddItem={(name, qtyNote) => run('add-item', () => api.addGroceryItem(name, qtyNote, chosen.current))}
      onPickList={(id) => { if (id === state.list) return; chosen.current = id; api.viewGroceryList(id); setState({ ...state, list: id, items: [] }); void load(); }}
      onDoneItem={(id, at) => checkOff(id, at)}
      onEditItem={(item) => setEditing(item)}
      go={go}
    />
    {editing ? (
      <GroceryEditSheet item={editing} busy={pending !== null} onClose={() => setEditing(null)}
        onSave={async (change) => { await saveEdit(editing.id, change); setEditing(null); }}
        onTakeOff={() => void takeOff(editing.id)} />
    ) : null}
    </>
  );
}

/** THE DÉISE (Erik, Dec 31): change an item after it's added: what it is and how much, or take it off. */
export function GroceryEditSheet({ item, busy, onClose, onSave, onTakeOff }: {
  item: { name: string; qty_note: string | null };
  busy: boolean;
  onClose: () => void;
  onSave: (change: { name: string; qty_note: string | null }) => void;
  onTakeOff: () => void;
}) {
  const [name, setName] = useState(item.name);
  const [qty, setQty] = useState(item.qty_note ?? '');
  const same = name.trim() === item.name && qty.trim() === (item.qty_note ?? '');
  const sheet = (
    <div className="grocery-edit-veil" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form className="grocery-edit" role="dialog" aria-modal="true" aria-label={`Change ${item.name}`}
        onSubmit={(event) => { event.preventDefault(); if (name.trim() && !same) onSave({ name: name.trim(), qty_note: qty.trim() || null }); }}>
        <h2>Change it</h2>
        <label>What it is
          <input className="grocery-text-input" value={name} maxLength={120} autoFocus onChange={(event) => { const v = event.target.value; setName(v); }} />
        </label>
        <label>How much <small>(optional)</small>
          <input className="grocery-text-input" value={qty} maxLength={80} placeholder="2 bags, 1 gallon…" onChange={(event) => { const v = event.target.value; setQty(v); }} />
        </label>
        <div className="grocery-edit-actions">
          <button type="submit" className="grocery-action" disabled={busy || !name.trim() || same}>Save</button>
          <button type="button" className="grocery-edit-cancel" onClick={onClose}>Cancel</button>
        </div>
        <button type="button" className="grocery-edit-off" disabled={busy} onClick={onTakeOff}>Take it off the list</button>
      </form>
    </div>
  );
  return createPortal(sheet, document.body);
}
