/**
 * THE DÉISE: KITCHEN, behind the dock's middle door (Erik, 2026-12-04): Recipes,
 * Groceries and Dinner. Groceries is the list with the wall's own keyboard to add
 * to it (the same login-free add route the old wall page used); Dinner is the
 * week's dinners as the house has them; Recipes is the family's recipe book
 * (kitchen/WallRecipes.tsx); Ingredients (Dec 28) is what's in the freezer, the fridge and the pantry (kitchen/WallFreezer.tsx).
 */
import { useEffect, useRef, useState } from 'react';
import { api, type GroceryPanelState } from '../../api.ts';
import type { WallPanel } from '../contract.ts';
import { Keyboard } from '../kit/Keyboard.tsx';
import { WallViewBar } from './WallViewBar.tsx';
import { createWallGroceryList } from './WallDay.tsx';
import { WallRecipes } from './kitchen/WallRecipes.tsx';
import { CookingMode } from './kitchen/CookingMode.tsx';
import { WallFreezer } from './kitchen/WallFreezer.tsx';
import type { Recipe } from '../../api.ts';
import './kitchen/wall-kitchen.css';

export const KITCHEN_PAGES = [
  { id: 'recipes', label: 'Recipes' },
  { id: 'groceries', label: 'Groceries' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'freezer', label: 'Ingredients' },
] as const;
export type KitchenPage = (typeof KITCHEN_PAGES)[number]['id'];

/** The page KITCHEN opens on next time, when something asks for one (the home board's "+ Add item" asks for Groceries). */
let askedPage: KitchenPage | null = null;
export function openKitchenOn(page: KitchenPage): void { askedPage = page; }

export function WallKitchen({ panel, onHome }: { panel: WallPanel; onHome: () => void }) {
  const [page, setPage] = useState<KitchenPage>(() => { const asked = askedPage; askedPage = null; return asked ?? 'recipes'; });
  const [cooking, setCooking] = useState<Recipe | null>(null);
  // Cooking mode takes the whole stage, the door's bar too; Done brings the book back as it was.
  if (cooking) return <CookingMode recipe={cooking} onDone={() => setCooking(null)} />;
  return (
    <>
      <WallViewBar door="kitchen" onHome={onHome} pages={KITCHEN_PAGES} page={page} onPage={(id) => setPage(id as KitchenPage)} />
      <div className="wall-view-body wall-kitchen-body" hidden={page !== 'recipes'}>
        <WallRecipes panel={panel} visible={page === 'recipes'} onCook={setCooking} />
      </div>
      <div className="wall-view-body wall-kitchen-body" hidden={page !== 'groceries'}>
        {page === 'groceries' ? <KitchenGroceries /> : null}
      </div>
      <div className="wall-view-body wall-kitchen-body" hidden={page !== 'dinner'}>
        <KitchenDinner panel={panel} />
      </div>
      <div className="wall-view-body wall-kitchen-body wall-freezer-body" hidden={page !== 'freezer'}>
        {page === 'freezer' ? <WallFreezer visible /> : null}
      </div>
    </>
  );
}

/** How long a ticked item stays, crossed off in its own place, so a wrong tap can be tapped back. */
export const GROCERY_TICK_MS = 8_000;
type GroceryItem = GroceryPanelState['items'][number];
export type Ticked = { item: GroceryItem; at: number };

/** The list with the items ticked moments ago still in their places. */
export function withTicked(items: readonly GroceryItem[], ticked: readonly Ticked[]): { item: GroceryItem; done: boolean }[] {
  const out = items.filter((i) => !ticked.some((t) => t.item.id === i.id)).map((item) => ({ item, done: false }));
  for (const t of [...ticked].sort((a, b) => a.at - b.at)) out.splice(Math.min(t.at, out.length), 0, { item: t.item, done: true });
  return out;
}

/** The list, read every minute while the page is open, a tap to tick one off, and the add with the wall's keyboard. */
function KitchenGroceries() {
  const [state, setState] = useState<GroceryPanelState | null>(null);
  const [problem, setProblem] = useState('');
  const [draft, setDraft] = useState('');
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  const [list] = useState(() => createWallGroceryList({
    read: api.panelGroceryState,
    add: api.panelAddGroceryItem,
    show: (next) => { if (live.current) setState(next); },
    problem: (update) => { if (live.current) setProblem(update); },
    clear: () => setDraft(''),
    focus: () => {},
  }));
  useEffect(() => {
    live.current = true;
    void list.poll();
    const timer = window.setInterval(() => void list.poll(), 60_000);
    return () => { live.current = false; window.clearInterval(timer); };
  }, [list]);
  const add = async () => {
    const name = draft.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      await list.add(name);
      setDraft('');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The grocery list would not answer.');
    } finally {
      setBusy(false);
    }
  };
  const items = state?.items ?? [];
  const [ticked, setTicked] = useState<readonly Ticked[]>([]);
  const timers = useRef(new Map<string, number>());
  useEffect(() => { const all = timers.current; return () => { for (const t of all.values()) window.clearTimeout(t); }; }, []);
  const rows = withTicked(items, ticked);
  const settle = (id: string) => { window.clearTimeout(timers.current.get(id)); timers.current.delete(id); setTicked((was) => was.filter((t) => t.item.id !== id)); };
  const tick = async (item: GroceryItem, at: number, done: boolean) => {
    if (done) {
      setTicked((was) => [...was.filter((t) => t.item.id !== item.id), { item, at }]);
      timers.current.set(item.id, window.setTimeout(() => settle(item.id), GROCERY_TICK_MS));
    }
    try {
      await api.panelGroceryTick(item.id, done);
      await list.poll();
      if (!done) settle(item.id);
    } catch {
      if (done) settle(item.id);
      setProblem('That did not go through. Try again.');
    }
  };
  return (
    <div className={`wall-kg${typing ? ' is-typing' : ''}`}>
      <section className="wall-kg-list" aria-label="The grocery list">
        <h2 className="wall-kg-head">The list <em>{state === null ? 'looking…' : items.length === 0 ? '' : `${items.length === 1 ? '1 item' : `${items.length} items`} · tap one when you have it`}</em></h2>
        {state !== null && rows.length === 0 ? <p className="wall-kg-none">Nothing is needed right now.</p> : null}
        <ul>
          {rows.map(({ item, done }, at) => (
            <li key={item.id}>
              <button type="button" className={done ? 'is-done' : ''} aria-pressed={done} onClick={() => void tick(item, at, !done)}>
                <i aria-hidden="true" /><span>{item.name}</span>{item.qty_note ? <small>{item.qty_note}</small> : null}
              </button>
            </li>
          ))}
        </ul>
        {problem ? <p className="wall-kg-problem" role="alert">{problem}</p> : null}
      </section>
      {typing ? (
        <section className="wall-kg-add" aria-label="Add to the list">
          <div className="wall-kg-field">
            <span className="wall-kg-typed" aria-live="polite">{draft || <em>Type what's needed</em>}</span>
            <button type="button" className="wall-kg-go" disabled={!draft.trim() || busy} onClick={() => void add()}>{busy ? 'Adding…' : 'Add'}</button>
            <button type="button" className="wall-kg-close" onClick={() => { setTyping(false); setDraft(''); }}>Done</button>
          </div>
          <Keyboard value={draft} onChange={setDraft} max={60} label="Keyboard for the grocery item" />
        </section>
      ) : (
        <button type="button" className="wall-kg-open" onClick={() => setTyping(true)}>+ Add item</button>
      )}
    </div>
  );
}

const DAY_NAME = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** The week's dinners as the house has them: tonight first, then each day that has one. */
function KitchenDinner({ panel }: { panel: WallPanel }) {
  const dinners = panel.blocks.grocery?.dinner ?? [];
  const today = panel.today;
  return (
    <section className="wall-kd" aria-label="Dinner">
      <h2 className="wall-kg-head">Dinner this week</h2>
      {dinners.length === 0 ? <p className="wall-kg-none">No dinners are set yet. Pick one from a recipe with "Make it tonight's dinner", or set them on your phone.</p> : (
        <ul>
          {dinners.map((dinner) => (
            <li key={dinner.day} className={dinner.day === today ? 'is-tonight' : ''}>
              <span className="wall-kd-day">{dinner.day === today ? 'Tonight' : DAY_NAME.format(new Date(`${dinner.day}T12:00:00Z`))}</span>
              <b>{dinner.dish}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
