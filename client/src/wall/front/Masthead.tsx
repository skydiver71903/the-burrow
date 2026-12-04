/**
 * The Daily Burrow's masthead (run ISA wall-kit F5, ISC-40):
 * lane F's file. The family's own title, painted in the kit (lane B's root
 * picture `masthead`, 1800 by 250), drawn 1400 wide as the approved mockup
 * shows it, so its smallest lettering stays over 20 px. It is no photograph:
 * test/wall-memories.test.tsx names this file among the wall's pictures that
 * are not memories. When the kit holds no masthead, or its file will not load,
 * the title is set in the wall's own serif instead, never an empty box.
 */
import type { KitLists } from '../kit/kit.ts';
import { TrinityKnot } from '../../ui.tsx';

/** The masthead's size on the page, in CSS px: the kit's 1800 by 250 at 1400 wide. */
export const MASTHEAD_PX = { width: 1400, height: 194 } as const;

/**
 * THE DÉISE TIMES: the masthead is set in type, not the kit's painted picture
 * (which reads "The Daily Burrow"): blackletter between two trinity knots,
 * with the paper's motto under it.
 */
export function Masthead(_props: { kit?: KitLists }) {
  return (
    <div className="wall-front-title">
      <TrinityKnot className="wall-front-knot" size={96} />
      <div className="wall-front-titleblock">
        <h1 className="wall-front-name">The Déise Times</h1>
        <p className="wall-front-motto">Nuacht an Tí · The News of the House, Faithfully Reported</p>
      </div>
      <TrinityKnot className="wall-front-knot" size={96} />
    </div>
  );
}
