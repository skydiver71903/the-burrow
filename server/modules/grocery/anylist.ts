/**
 * THE DÉISE (Erik, 2026-12-12): the wall's Groceries kept in step with the family's AnyList "Store" list, both ways,
 * through Home Assistant's AnyList integration (BURROW_ANYLIST_TODO, e.g. todo.store).
 *
 * - Added on the wall or a phone here → added to AnyList (name, and the amount as AnyList's note).
 * - Added in AnyList → appears on the wall.
 * - Checked off (or removed) on either side → done on the other.
 * - Renamed, or its amount changed, on either side → changed on the other (Dec 31). The link remembers what both
 *   sides last agreed, so whichever side moved away from it is the one that changed; if both did, the wall wins.
 * - An item already on both sides by the same name is matched, not doubled.
 *
 * It runs every 20 seconds, and straight after any change here (kickAnyList). If AnyList or Home Assistant is down,
 * the wall's list goes on by itself and catches up afterwards. grocery_anylist only remembers which item is which.
 */
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { now, rid } from '../../lib/ids.ts';
import { sharedMapHomeAssistant } from '../../demo/index.ts';
import { rememberLists, syncedLists } from './lists.ts';

const EVERY_MS = 20_000;
const ACTOR = { kind: 'agent', id: 'anylist', name: 'AnyList', scopes: [] } as const satisfies Actor;

export function anyListEntity(): string | null {
  const named = process.env.BURROW_ANYLIST_TODO?.trim();
  return named && /^todo\.[a-z0-9_]+$/.test(named) ? named : null;
}

const norm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, ' ');

type WallItem = { id: string; name: string; norm_name: string; qty_note: string | null; state: 'active' | 'done' };
type Link = { item_id: string; uid: string | null; summary: string; note?: string | null; note_known?: number };
type ListItem = { uid: string; summary: string; status: string; description?: string | null };

/** What one pass would do, worked out without touching anything (exported for the test). */
export function plan(wall: readonly WallItem[], links: readonly Link[], list: readonly ListItem[]) {
  const byId = new Map(wall.map((w) => [w.id, w]));
  const byUid = new Map(list.map((a) => [a.uid, a]));
  const linkedUids = new Set(links.flatMap((l) => (l.uid ? [l.uid] : [])));
  const linkedItems = new Set(links.map((l) => l.item_id));
  const out = {
    doneHere: [] as string[], // wall item ids to mark done
    doneThere: [] as string[], // AnyList uids to complete
    unlink: [] as string[], // wall item ids whose link is finished with
    link: [] as { item_id: string; uid: string; summary: string }[],
    addHere: [] as ListItem[], // AnyList items new to the wall
    addThere: [] as WallItem[], // wall items new to AnyList
    changeThere: [] as { uid: string; item_id: string; name: string; note: string | null; renamed: boolean }[], // changed here → AnyList
    changeHere: [] as { item_id: string; name: string; note: string | null }[], // changed in AnyList → here
    agree: [] as { item_id: string; summary: string; note: string | null }[], // the link learns what both sides now hold
  };
  const clean = (v: string | null | undefined) => (v ?? '').trim();
  for (const l of links) {
    const w = byId.get(l.item_id);
    const a = l.uid ? byUid.get(l.uid) : undefined;
    if (!l.uid) continue; // added there a moment ago; matched by name below
    if (!w || w.state === 'done') {
      if (a && a.status === 'needs_action') out.doneThere.push(a.uid);
      out.unlink.push(l.item_id);
    } else if (!a || a.status !== 'needs_action') {
      out.doneHere.push(w.id);
      out.unlink.push(l.item_id);
    } else {
      const agreedNote = l.note_known ? clean(l.note) : clean(w.qty_note);
      const hereMoved = w.name !== l.summary || clean(w.qty_note) !== agreedNote;
      const thereMoved = a.summary !== l.summary || (l.note_known ? clean(a.description) !== agreedNote : false);
      if (hereMoved) {
        out.changeThere.push({ uid: a.uid, item_id: w.id, name: w.name, note: w.qty_note, renamed: a.summary !== w.name });
      } else if (thereMoved) {
        const name = a.summary.trim().slice(0, 120) || w.name;
        const note = l.note_known ? (clean(a.description).slice(0, 80) || null) : w.qty_note;
        out.changeHere.push({ item_id: w.id, name, note });
      } else if (!l.note_known) {
        out.agree.push({ item_id: w.id, summary: l.summary, note: w.qty_note });
      }
    }
  }
  const openHere = wall.filter((w) => w.state === 'active');
  const unlinkedHere = new Map<string, WallItem>();
  for (const w of openHere) if (!linkedItems.has(w.id) || links.some((l) => l.item_id === w.id && !l.uid)) unlinkedHere.set(w.norm_name, w);
  for (const a of list) {
    if (a.status !== 'needs_action' || linkedUids.has(a.uid)) continue;
    const same = unlinkedHere.get(norm(a.summary));
    if (same) { out.link.push({ item_id: same.id, uid: a.uid, summary: a.summary }); unlinkedHere.delete(same.norm_name); }
    else out.addHere.push(a);
  }
  for (const w of unlinkedHere.values()) if (!linkedItems.has(w.id)) out.addThere.push(w);
  return out;
}

let busy = false;
let again = false;
/** What was last said in the log about each list ('' = finding the lists), so a trouble is said once, not every 20 s. */
const said = new Map<string, string>();
function trouble(about: string, line: string): void {
  if (said.get(about) !== line) console.log(line);
  said.set(about, line);
}
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

const LISTS_EVERY_MS = 5 * 60_000;
let listsAt = 0;
let foundLine = '';

export async function pass(db: DB): Promise<void> {
  if (!anyListEntity()) return;
  const ha = await sharedMapHomeAssistant().catch(() => undefined);
  if (!ha) { trouble('pass', 'Groceries · no connection to Home Assistant, so AnyList waits'); return; }
  said.delete('pass');
  // THE DÉISE (Dec 31): which lists there are, asked again every few minutes (a new AnyList list shows up by itself)
  if (Date.now() - listsAt > LISTS_EVERY_MS) {
    try {
      const found = await ha.deiseAnyLists();
      if (found.length) {
        rememberLists(db, found);
        listsAt = Date.now();
        said.delete('');
        const names = `Groceries · AnyList lists found: ${found.map((l) => l.name).join(', ')}`;
        if (names !== foundLine) console.log(names);
        foundLine = names;
      } else trouble('', 'Groceries · Home Assistant has no AnyList lists (is its AnyList integration set up and signed in?)');
    } catch (error) {
      trouble('', `Groceries · could not ask Home Assistant for the AnyList lists: ${reason(error)}`);
    }
  }
  const lists = syncedLists(db);
  if (!lists.length) db.query("UPDATE grocery_items SET list = ? WHERE list = ''").run(anyListEntity()!);
  for (const entity of lists.length ? lists : [anyListEntity()!]) {
    // one list that won't answer must not stop the others
    try {
      await passList(db, ha, entity);
      if (said.delete(entity)) console.log(`Groceries · ${entity} is back in step`);
    } catch (error) {
      trouble(entity, `Groceries · ${entity} is not in step yet (the wall's list carries on): ${reason(error)}`);
    }
  }
}

type House = NonNullable<Awaited<ReturnType<typeof sharedMapHomeAssistant>>>;

/** One list's pass: the wall's items on that list against AnyList's items on it. */
async function passList(db: DB, ha: House, entity: string): Promise<void> {
  const list = await ha.deiseTodoItems(entity);
  const wall = db.query<WallItem, [string]>(
    `SELECT id, name, norm_name, qty_note, state FROM grocery_items
      WHERE list = ? AND (state = 'active' OR id IN (SELECT item_id FROM grocery_anylist))`,
  ).all(entity);
  const links = db.query<Link, [string]>(
    `SELECT l.item_id, l.uid, l.summary, l.note, l.note_known FROM grocery_anylist l
       JOIN grocery_items i ON i.id = l.item_id WHERE i.list = ?`).all(entity);
  const p = plan(wall, links, list);
  const at = now();

  for (const uid of p.doneThere) await ha.deiseTodo(entity, 'update_item', { item: uid, status: 'completed' });
  for (const c of p.changeThere) {
    try {
      await ha.deiseTodo(entity, 'update_item', { item: c.uid, ...(c.renamed ? { rename: c.name } : {}), description: c.note ?? '' });
    } catch (error) {
      // a list that won't take an amount still takes the new name; the amount then stays only on the wall
      if (!c.renamed) { console.log(`Groceries · AnyList did not take the new amount for ${c.name}`); }
      else await ha.deiseTodo(entity, 'update_item', { item: c.uid, rename: c.name });
      void error;
    }
    db.query('UPDATE grocery_anylist SET summary = ?, note = ?, note_known = 1, synced_at = ? WHERE item_id = ?').run(c.name, c.note, at, c.item_id);
  }
  for (const w of p.addThere) {
    await ha.deiseTodo(entity, 'add_item', { item: w.name, ...(w.qty_note ? { description: w.qty_note } : {}) });
    db.query('INSERT OR REPLACE INTO grocery_anylist(item_id, uid, summary, synced_at, note, note_known) VALUES (?, NULL, ?, ?, ?, 1)').run(w.id, w.name, at, w.qty_note);
  }

  db.transaction(() => {
    for (const id of p.doneHere) {
      db.query("UPDATE grocery_items SET state = 'done', resolved_at = ? WHERE id = ? AND state = 'active'").run(at, id);
      audit(db, ACTOR, 'grocery.anylist.done', id, {});
    }
    for (const id of p.unlink) db.query('DELETE FROM grocery_anylist WHERE item_id = ?').run(id);
    for (const c of p.changeHere) {
      const twin = db.query("SELECT 1 FROM grocery_items WHERE state = 'active' AND list = ? AND norm_name = ? AND id <> ?").get(entity, norm(c.name), c.item_id);
      const name = twin ? db.query<{ name: string }, [string]>('SELECT name FROM grocery_items WHERE id = ?').get(c.item_id)!.name : c.name;
      db.query('UPDATE grocery_items SET name = ?, norm_name = ?, qty_note = ? WHERE id = ?').run(name, norm(name), c.note, c.item_id);
      db.query('UPDATE grocery_anylist SET summary = ?, note = ?, note_known = 1, synced_at = ? WHERE item_id = ?').run(c.name, c.note, at, c.item_id);
      audit(db, ACTOR, 'grocery.anylist.edit', c.item_id, {});
    }
    for (const g of p.agree) db.query('UPDATE grocery_anylist SET note = ?, note_known = 1 WHERE item_id = ?').run(g.note, g.item_id);
    for (const l of p.link) {
      db.query('INSERT OR REPLACE INTO grocery_anylist(item_id, uid, summary, synced_at) VALUES (?, ?, ?, ?)').run(l.item_id, l.uid, l.summary, at);
    }
    for (const a of p.addHere) {
      const id = rid('gri');
      const name = a.summary.trim().slice(0, 120) || 'Something';
      const note = a.description?.trim() ? a.description.trim().slice(0, 80) : null;
      db.query(`INSERT INTO grocery_items (id, name, norm_name, qty_note, state, added_by, created_at, resolved_at, list)
        VALUES (?, ?, ?, ?, 'active', NULL, ?, NULL, ?)`).run(id, name, norm(name), note, at, entity);
      db.query('INSERT INTO grocery_anylist(item_id, uid, summary, synced_at, note, note_known) VALUES (?, ?, ?, ?, ?, 1)').run(id, a.uid, a.summary, at, note);
      audit(db, ACTOR, 'grocery.anylist.add', id, {});
    }
  }).immediate();

  // Items just added there get their AnyList id on a fresh read: matched by name.
  if (p.addThere.length) {
    const fresh = await ha.deiseTodoItems(entity);
    const taken = new Set(db.query<{ uid: string }, []>('SELECT uid FROM grocery_anylist WHERE uid IS NOT NULL').all().map((r) => r.uid));
    for (const l of db.query<Link, [string]>(`SELECT l.item_id, l.uid, l.summary FROM grocery_anylist l
        JOIN grocery_items i ON i.id = l.item_id WHERE l.uid IS NULL AND i.list = ?`).all(entity)) {
      const match = fresh.find((a) => a.status === 'needs_action' && !taken.has(a.uid) && norm(a.summary) === norm(l.summary));
      if (match) { db.query('UPDATE grocery_anylist SET uid = ? WHERE item_id = ?').run(match.uid, l.item_id); taken.add(match.uid); }
    }
  }
}


/** Run a pass now (one at a time; a request during one runs once more after it). */
export function kickAnyList(db: DB): void {
  if (!anyListEntity()) return;
  if (busy) { again = true; return; }
  busy = true;
  void pass(db)
    .catch((error) => trouble('pass', `Groceries · AnyList not in step yet (the wall's list carries on): ${reason(error)}`))
    .finally(() => { busy = false; if (again) { again = false; kickAnyList(db); } });
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startAnyList(db: DB): void {
  const entity = anyListEntity();
  if (!entity || timer) return;
  console.log(`Groceries are kept in step with AnyList (${entity})`);
  kickAnyList(db);
  timer = setInterval(() => kickAnyList(db), EVERY_MS);
  (timer as unknown as { unref?: () => void }).unref?.();
}
