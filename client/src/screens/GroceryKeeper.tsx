/**
 * THE DÉISE (Erik, Dec 31): /admin → Groceries. The family's AnyList lists, as Home Assistant has them: each shown
 * on the Déise or not, and one the main list (the home board's card, and Ingredients' "add to Groceries").
 */
import { useEffect, useState, type ReactElement } from 'react';
import { api, isRefusal, type GroceryListSetting } from '../api.ts';
import './grocery-keeper.css';

export function GroceryKeeperArea(): ReactElement {
  const [lists, setLists] = useState<GroceryListSetting[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    api.groceryLists().then((answer) => { if (current) setLists(answer.lists); })
      .catch((error) => { if (current) { setLists(isRefusal(error) ? [] : null); setMessage(error instanceof Error ? error.message : 'The lists did not load.'); } });
    return () => { current = false; };
  }, []);
  const change = async (id: string, what: { shown?: boolean; main?: boolean }, said: string) => {
    setBusy(true); setMessage('');
    try { setLists((await api.changeGroceryList(id, what)).lists); setMessage(said); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'That did not save.'); }
    finally { setBusy(false); }
  };
  return (
    <section className="gk" aria-labelledby="gk-heading">
      <h2 id="gk-heading">Groceries · your AnyList lists</h2>
      <p>Switch a list on to show it on the wall and the phone. The <b>main</b> list is the one on the home board, and where Ingredients' "add to Groceries" goes.</p>
      <p role="status" className="gk-said">{message}</p>
      {lists === null ? <p>Looking for the lists…</p> : lists.length === 0 ? (
        <p>No AnyList lists yet. The Déise asks Home Assistant every few minutes; if AnyList is set up there, they'll appear here soon.</p>
      ) : (
        <ul>
          {lists.map((l) => (
            <li key={l.entity_id} className={l.is_main ? 'is-main' : ''}>
              <label className="gk-show">
                <input type="checkbox" checked={l.shown} disabled={busy || l.is_main}
                  onChange={(event) => { const on = event.currentTarget.checked; void change(l.entity_id, { shown: on }, on ? `${l.name} shows on the Déise.` : `${l.name} is hidden.`); }} />
                <span><b>{l.name}</b><small>{l.count === 1 ? '1 thing on it' : `${l.count} things on it`}</small></span>
              </label>
              {l.is_main ? <span className="gk-main">Main list</span> : (
                <button type="button" className="gk-make" disabled={busy} onClick={() => void change(l.entity_id, { main: true }, `${l.name} is the main list now.`)}>Make main</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
