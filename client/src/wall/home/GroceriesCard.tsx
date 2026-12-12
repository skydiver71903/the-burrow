import type { GroceryPanelBlock } from '../../api.ts';

/** How many names the card has room for: two columns of three at 25 px, above the Add button. */
export const GROCERIES_CARD_NAMES = 6;

/**
 * THE DÉISE: GROCERIES on the home board, where the verse used to be (Erik, 2026-12-04).
 * The list's first names in two columns, how many there are in all, and one big
 * "Add item" button that opens the Kitchen door's Groceries page, where the wall's
 * own add lives. The card is cream, so its words take the --ink scale.
 */
export function GroceriesCard({ block, onOpen }: { block: GroceryPanelBlock | null | undefined; onOpen: () => void }) {
  const items = block?.items ?? [];
  const shown = items.slice(0, GROCERIES_CARD_NAMES);
  const left = (block?.needs ?? items.length) - shown.length;
  return (
    <section className="wall-card wall-groceries" data-wall-card="groceries" aria-label="Groceries">
      {/* THE DÉISE (Erik, 2026-12-12): a tap anywhere on the card opens the Groceries page, not only the Add button. */}
      <button type="button" className="wall-groceries-open" data-wall-groceries-open="" aria-label="Open Groceries" onClick={onOpen} />
      <h2 className="wall-label">Groceries {block ? <em>{block.needs === 0 ? 'nothing needed' : block.needs === 1 ? '1 item' : `${block.needs} items`}</em> : null}</h2>
      {!block ? <p className="wall-groceries-none">The grocery list is not on the wall</p>
        : shown.length === 0 ? <p className="wall-groceries-none">Nothing is needed right now</p>
        : (
          <ul className="wall-groceries-list">
            {shown.map((item) => (
              <li key={item.id}><span>{item.name}</span>{item.qty_note ? <small>{item.qty_note}</small> : null}</li>
            ))}
          </ul>
        )}
      <div className="wall-groceries-foot">
        {left > 0 ? <span className="wall-groceries-more">+{left} more</span> : null}
        <button type="button" className="wall-groceries-add" data-wall-groceries-add="" onClick={onOpen}>+ Add item</button>
      </div>
    </section>
  );
}
