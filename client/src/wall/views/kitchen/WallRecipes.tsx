import type { WallPanel } from '../../contract.ts';

/** THE DÉISE: the family's recipe book on the wall. Filled in by the recipes module. */
export function WallRecipes(_props: { panel: WallPanel; visible: boolean }) {
  return (
    <section className="wall-kr-empty" aria-label="Recipes">
      <h2>The recipe book is coming</h2>
      <p>Snap Nana's cards on your phone and they will land here.</p>
    </section>
  );
}
