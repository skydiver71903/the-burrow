/**
 * THE DÉISE: the family's recipe book on the wall (approved mockup "KITCHEN · Recipes", Erik 2026-12-04).
 *
 * The book on the left, nine cards a page, filtered by kind or by who it came from; the open recipe on
 * the right with its card photo, ingredients, the first steps, and three things to do: Cook this
 * (cooking mode, CookingMode.tsx), + Add to groceries, and Make it tonight's dinner. The wall has no
 * login: it reads the book through the LAN-only panel routes, and its two writes answer only from the
 * kitchen's own network.
 */
import { useEffect, useMemo, useState } from 'react';
import { api, recipePhotoUrl, type Recipe, type RecipeBook, type RecipeKind, type RecipeSummary } from '../../../api.ts';
import type { WallPanel } from '../../contract.ts';

const PAGE = 9;
const KIND_WORDS: Record<RecipeKind, string> = { dinners: 'Dinners', baking: 'Baking', quick: 'Quick', sides: 'Sides', desserts: 'Desserts', breakfast: 'Breakfast' };
type Filter = { kind: RecipeKind } | { source: string } | null;

export function WallRecipes({ visible, onCook }: { panel: WallPanel; visible: boolean; onCook: (recipe: Recipe) => void }) {
  const [book, setBook] = useState<RecipeBook | null>(null);
  const [problem, setProblem] = useState('');
  const [filter, setFilter] = useState<Filter>(null);
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [open, setOpen] = useState<Recipe | null>(null);
  const [said, setSaid] = useState('');
  // The original card, shown as large as the stage allows (Erik, 2026-12-05: "keep the original photo so I could look at it").
  const [cardOpen, setCardOpen] = useState(false);

  // The book is read when the page shows, and again every five minutes while it does.
  useEffect(() => {
    if (!visible) return;
    let live = true;
    const read = () => api.panelRecipeBook().then((next) => { if (live) { setBook(next); setProblem(''); } }).catch(() => { if (live) setProblem('The recipe book did not answer.'); });
    void read();
    const timer = window.setInterval(read, 5 * 60_000);
    return () => { live = false; window.clearInterval(timer); };
  }, [visible]);

  const shown = useMemo(() => (book?.recipes ?? []).filter((r) => !filter || ('kind' in filter ? r.kinds.includes(filter.kind) : r.source === filter.source)), [book, filter]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const onPage = shown.slice(page * PAGE, page * PAGE + PAGE);
  const chosen = openId ?? onPage[0]?.id ?? null;

  useEffect(() => {
    if (!chosen) { setOpen(null); return; }
    let live = true;
    api.panelRecipe(chosen).then((one) => { if (live) setOpen(one); }).catch(() => { if (live) setOpen(null); });
    return () => { live = false; };
  }, [chosen, book]);
  useEffect(() => { setSaid(''); setCardOpen(false); }, [chosen]);

  const kindsUsed = (book?.kinds ?? []).filter((kind) => book?.recipes.some((r) => r.kinds.includes(kind)));
  const sources = (book?.sources ?? []).filter((s) => (book?.recipes.filter((r) => r.source === s).length ?? 0) > 1).slice(0, 2);
  const choose = (next: Filter) => { setFilter(next); setPage(0); setOpenId(null); };
  const isOn = (f: Filter) => JSON.stringify(f) === JSON.stringify(filter);

  const toGroceries = async () => {
    if (!open) return;
    try {
      const { added } = await api.panelRecipeGroceries(open.id);
      setSaid(added === 0 ? 'Everything is already on the list.' : `${added} added to the grocery list.`);
    } catch (error) {
      setSaid(error instanceof Error ? error.message : 'The grocery list did not answer.');
    }
  };
  const toDinner = async () => {
    if (!open) return;
    try {
      await api.panelRecipeDinner(open.id);
      setSaid(`${open.title} is tonight's dinner.`);
    } catch (error) {
      setSaid(error instanceof Error ? error.message : 'Dinner did not answer.');
    }
  };

  if (cardOpen && open?.photo) {
    return (
      <div className="wall-kr-card" role="dialog" aria-label={`The original card for ${open.title}`}>
        <img src={recipePhotoUrl(open.photo, true)} alt={`The original card for ${open.title}`} />
        <button type="button" className="wall-kr-card-close" onClick={() => setCardOpen(false)}>✕ Close the card</button>
      </div>
    );
  }

  return (
    <div className="wall-kr">
      <section className="wall-kr-book" aria-label="The recipe book">
        <div className="wall-kr-chips" role="group" aria-label="Show">
          <button type="button" className={`wall-kr-chip${filter === null ? ' is-on' : ''}`} aria-pressed={filter === null} onClick={() => choose(null)}>All {book ? book.recipes.length : ''}</button>
          {kindsUsed.map((kind) => (
            <button key={kind} type="button" className={`wall-kr-chip${isOn({ kind }) ? ' is-on' : ''}`} aria-pressed={isOn({ kind })} onClick={() => choose({ kind })}>{KIND_WORDS[kind]}</button>
          ))}
          {sources.map((source) => (
            <button key={source} type="button" className={`wall-kr-chip${isOn({ source }) ? ' is-on' : ''}`} aria-pressed={isOn({ source })} onClick={() => choose({ source })}>{source.endsWith('card') ? `${source}s` : source}</button>
          ))}
        </div>
        {book === null ? <p className="wall-kr-none">{problem || 'Opening the recipe book…'}</p> : book.recipes.length === 0 ? (
          <div className="wall-kr-none"><b>The recipe book is empty.</b><span>On your phone, open Kitchen → Recipes and snap a recipe card to add the first one.</span></div>
        ) : (
          <div className="wall-kr-grid">
            {onPage.map((r) => <RecipeTile key={r.id} recipe={r} on={r.id === chosen} onOpen={() => setOpenId(r.id)} />)}
            {onPage.length < PAGE ? <div className="wall-kr-add"><b>+</b><span>Add a recipe</span><small>snap the card on your phone</small></div> : null}
          </div>
        )}
        {pages > 1 ? (
          <div className="wall-kr-pager">
            <button type="button" disabled={page === 0} onClick={() => { setPage(page - 1); setOpenId(null); }} aria-label="The page before">‹</button>
            <span>page {page + 1} of {pages}</span>
            <button type="button" disabled={page >= pages - 1} onClick={() => { setPage(page + 1); setOpenId(null); }} aria-label="The page after">›</button>
          </div>
        ) : null}
      </section>
      <aside className="wall-kr-open" aria-label="The recipe">
        {!open ? <p className="wall-kr-none-ink">Pick a recipe to see it here.</p> : (
          <>
            <div className="wall-kr-head">
              {open.photo ? (
                <button type="button" className="wall-kr-photo-btn" onClick={() => setCardOpen(true)} aria-label={`See the original card for ${open.title}`}>
                  <img className="wall-kr-photo" src={recipePhotoUrl(open.photo, true)} alt="" />
                  <span>See the card</span>
                </button>
              ) : null}
              <div>
                {open.source ? <span className="wall-kr-from">from {open.source}</span> : null}
                <h2>{open.title}</h2>
                <span className="wall-kr-meta">{[open.time_note, open.serves ? `serves ${open.serves}` : null].filter(Boolean).join(' · ')}</span>
              </div>
            </div>
            <span className="wall-kr-k">Ingredients</span>
            <div className="wall-kr-ing">
              {open.ingredients.slice(0, 8).map((i, n) => <div key={n}><b>{i.qty}</b><span>{i.item}</span></div>)}
            </div>
            {open.ingredients.length > 8 ? <span className="wall-kr-more">+ {open.ingredients.length - 8} more</span> : null}
            <span className="wall-kr-k">Steps</span>
            <ol className="wall-kr-steps">{open.steps.slice(0, 3).map((s, n) => <li key={n}>{s}</li>)}</ol>
            {open.steps.length > 3 ? <span className="wall-kr-more">+ {open.steps.length - 3} more steps</span> : null}
            <div className="wall-kr-acts">
              {said ? <p className="wall-kr-said" role="status">{said}</p> : null}
              <button type="button" className="wall-kr-cook" disabled={open.steps.length === 0} onClick={() => onCook(open)}>▶ Cook this <small>screen stays on</small></button>
              <div className="wall-kr-two">
                <button type="button" className="wall-kr-act" disabled={open.ingredients.length === 0} onClick={() => void toGroceries()}>+ Add to groceries</button>
                <button type="button" className="wall-kr-act" onClick={() => void toDinner()}>Make it tonight's dinner</button>
              </div>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

function RecipeTile({ recipe, on, onOpen }: { recipe: RecipeSummary; on: boolean; onOpen: () => void }) {
  return (
    <button type="button" className={`wall-kr-tile${on ? ' is-on' : ''}`} aria-pressed={on} onClick={onOpen}>
      {recipe.source ? <span className="wall-kr-from">{recipe.source}</span> : null}
      <b>{recipe.title}</b>
      <span className="wall-kr-meta">{[recipe.time_note, recipe.serves ? `serves ${recipe.serves}` : null].filter(Boolean).join(' · ')}</span>
    </button>
  );
}
