/**
 * FAMILY: THE DÉISE (2026-12-25) — the house's To Do list, big (the home board's card holds three rows).
 * The Burrow's chore boards, PINs and Zone Mode are gone; the second page (Verses · typing · TV) stays hidden.
 */
import { useState } from 'react';
import { formatStudiedToday, type PanelProgress } from '../../api.ts';
import { PersonMark } from '../people/PersonMark.tsx';
import { TellyPanelSection } from '../../screens/Panel.tsx';
import { WallCarePage } from '../care/WallCare.tsx';
import { TodoWallPage } from '../home/TodoCard.tsx';
import type { WallPanel } from '../contract.ts';
import { WallFit } from './WallFit.tsx';
import { WallViewBar, type WallPage } from './WallViewBar.tsx';
import type { WallAutoView } from './auto-view.ts';

export const FAMILY_PAGES: readonly WallPage[] = [
  { id: 'tasks', label: 'To Do' },
];

/** The shell hands over its auto-view (WallViewHost); FAMILY no longer reads Zone Mode, so it is kept and unused. */
export function shareWallZone(_auto: WallAutoView | null): void {}

function due(p: PanelProgress) {
  if ('mode' in p) {
    return <div className="meta">{p.due === null ? ('state' in p.status && p.status.state === 'switching' ? 'moving to Anki' : 'Anki not connected') : `${p.due} due in Anki`}</div>;
  }
  return p.due === 0 ? <div className="pill done">✓ done</div> : <div className="num">{p.due} <small>due</small></div>;
}

/** The Remembrall counts the old wall carried: due now, studied today, known by heart, one row per person. */
export function WallRemembrall({ people }: { people: readonly PanelProgress[] }) {
  if (people.length === 0) return <p className="wall-pane-empty">Nobody has verses on the wall yet.</p>;
  return (
    <section className="wall-remembrall" aria-label="The Remembrall">
      <p className="label">The Remembrall</p>
      <div className="wall-remembrall-head" aria-hidden="true"><span /><span>due</span><span>studied today</span><span>by heart</span></div>
      {people.map((p) => (
        <div className="wall-remembrall-row" key={p.id}>
          <div className="wall-remembrall-who"><PersonMark shape="avatar" id={p.id} glyph={p.glyph} /><span className="name">{p.name}</span></div>
          {due(p)}
          <div className="meta">{'mode' in p ? 'See Anki' : formatStudiedToday(p.studied_today)}</div>
          <div className="meta">{'mode' in p ? 'See Anki' : p.mastered}</div>
        </div>
      ))}
    </section>
  );
}

export function WallFamily({
  panel,
  onHome,
}: {
  panel: WallPanel;
  /** When the read that brought `panel` was asked (answer-order.ts). */
  panelAsked?: number;
  reload: () => Promise<void>;
  onHome: () => void;
  focusPerson: string | null;
}) {
  const blocks = panel.blocks;
  const [page, setPage] = useState('tasks');
  // THE DÉISE (Dec 30): the dog has a page of his own, under his own name, once he has a list.
  const pets = blocks.petcare?.pets ?? [];
  const pages = [...FAMILY_PAGES, ...pets.map((pet) => ({ id: pet.id, label: pet.name }))];
  return (
    <div className="wall-family">
      <WallViewBar door="family" onHome={onHome} pages={pages} page={page} onPage={setPage} />
      <div className="wall-view-body wall-family-tasks" hidden={page !== 'tasks'}>
        <TodoWallPage block={blocks.todo} />
      </div>
      {pets.map((pet) => (
        <div key={pet.id} className="wall-view-body" hidden={page !== pet.id}>
          {page === pet.id ? <WallCarePage block={blocks.petcare} petId={pet.id} /> : null}
        </div>
      ))}
      <div className="wall-view-body wall-family-more" hidden={page !== 'more'}>
        <WallFit className="wall-family-verses" label="The Remembrall">
          <WallRemembrall people={blocks.scriptorium?.people ?? []} />
        </WallFit>
        <div className="wall-family-side">
          <WallFit className="wall-family-typing" label="Typing">
            <p className="wall-pane-empty">No typing runs this week.</p>
          </WallFit>
          <WallFit className="wall-family-telly" label="The Telly">
            {blocks.telly ? <TellyPanelSection block={blocks.telly} /> : <p className="wall-pane-empty">The Telly is not on the wall.</p>}
          </WallFit>
        </div>
      </div>
    </div>
  );
}
