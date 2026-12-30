/**
 * THE DÉISE: the family recipe book on a phone (approved mockup "Phone · Kitchen", Erik 2026-12-04).
 *
 * Kitchen's first page: the book, searchable and filtered by kind; a recipe to read, put on the
 * grocery list, change or take out; and a new recipe, typed or from a photo of the card. The photo
 * is kept with the recipe (the media store), and when the house has an AI key the card is read into
 * the form to check before saving (server/modules/recipes/read.ts).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, recipePhotoUrl, type Recipe, type RecipeBook, type RecipeIngredient, type RecipeInput, type RecipeKind } from '../api.ts';
import { findRecipes } from '../recipe-search.ts';
import { Masthead } from '../ui.tsx';
import '../recipes.css';

const KIND_WORDS: Record<RecipeKind, string> = { dinners: 'Dinners', baking: 'Baking', quick: 'Quick', sides: 'Sides', desserts: 'Desserts', breakfast: 'Breakfast' };
const ALL_KINDS = Object.keys(KIND_WORDS) as RecipeKind[];

type Screen = { at: 'book' } | { at: 'recipe'; id: string } | { at: 'edit'; id: string | null };

/** The Kitchen's two pages, side by side at the top of each. */
export function KitchenSwitch({ on, go }: { on: 'recipes' | 'grocery' | 'freezer'; go: (path: string) => void }) {
  return (
    <nav className="kitchen-switch" aria-label="Kitchen">
      <button type="button" className={on === 'recipes' ? 'is-on' : ''} aria-pressed={on === 'recipes'} onClick={() => go('/recipes')}>Recipes</button>
      <button type="button" className={on === 'grocery' ? 'is-on' : ''} aria-pressed={on === 'grocery'} onClick={() => go('/grocery')}>Groceries</button>
      <button type="button" className={on === 'freezer' ? 'is-on' : ''} aria-pressed={on === 'freezer'} onClick={() => go('/freezer')}>Ingredients</button>
    </nav>
  );
}

export function Recipes({ go }: { go: (path: string) => void }) {
  const [screen, setScreen] = useState<Screen>({ at: 'book' });
  const [book, setBook] = useState<RecipeBook | null>(null);
  const [problem, setProblem] = useState('');
  const reload = () => api.recipeBook().then((next) => { setBook(next); setProblem(''); }).catch((error) => setProblem(error instanceof Error ? error.message : 'The recipe book did not answer.'));
  useEffect(() => { void reload(); }, []);

  return (
    <main className="recipes-page">
      <Masthead title="Kitchen" sub="Recipes and groceries" />
      <KitchenSwitch on="recipes" go={go} />
      {screen.at === 'book' ? <Book book={book} problem={problem} onOpen={(id) => setScreen({ at: 'recipe', id })} onNew={() => setScreen({ at: 'edit', id: null })} />
        : screen.at === 'recipe' ? <OneRecipe id={screen.id} onBack={() => setScreen({ at: 'book' })} onEdit={() => setScreen({ at: 'edit', id: screen.id })} onGone={() => { void reload(); setScreen({ at: 'book' }); }} />
        : <EditRecipe id={screen.id} reader={book?.reader ?? false} onCancel={() => setScreen(screen.id ? { at: 'recipe', id: screen.id } : { at: 'book' })} onSaved={(saved) => { void reload(); setScreen({ at: 'recipe', id: saved.id }); }} />}
    </main>
  );
}

// ---------------------------------------------------------------- the book

function Book({ book, problem, onOpen, onNew }: { book: RecipeBook | null; problem: string; onOpen: (id: string) => void; onNew: () => void }) {
  const [find, setFind] = useState('');
  const [kind, setKind] = useState<RecipeKind | null>(null);
  const shown = useMemo(() => {
    const list = (book?.recipes ?? []).filter((r) => !kind || r.kinds.includes(kind));
    if (!find.trim()) return list.map((r) => ({ r, has: null as string | null }));
    const { named, inside } = findRecipes(list, find);
    return [...named.map((r) => ({ r, has: null as string | null })), ...inside.map(({ recipe, has }) => ({ r: recipe, has: has as string | null }))];
  }, [book, find, kind]);
  const kinds = ALL_KINDS.filter((k) => book?.recipes.some((r) => r.kinds.includes(k)));
  return (
    <div className="recipes-stack">
      <button type="button" className="recipes-new" onClick={onNew}>+ Add a recipe <small>snap the card or type it in</small></button>
      {book && book.recipes.length > 0 ? (
        <>
          <input className="recipes-find" type="search" placeholder="Find a recipe, or something in it" value={find} onChange={(e) => setFind(e.currentTarget.value)} aria-label="Find a recipe" />
          {kinds.length ? (
            <div className="recipes-chips" role="group" aria-label="Show">
              <button type="button" className={kind === null ? 'is-on' : ''} aria-pressed={kind === null} onClick={() => setKind(null)}>All</button>
              {kinds.map((k) => <button key={k} type="button" className={kind === k ? 'is-on' : ''} aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)}>{KIND_WORDS[k]}</button>)}
            </div>
          ) : null}
        </>
      ) : null}
      {problem ? <p className="recipes-problem" role="alert">{problem}</p> : null}
      {book === null && !problem ? <p className="recipes-quiet">Opening the recipe book…</p> : null}
      {book && book.recipes.length === 0 ? <p className="recipes-quiet">No recipes yet. Add the first one: Nana's cards are a good place to start.</p> : null}
      <ul className="recipes-list">
        {shown.map(({ r, has }) => (
          <li key={r.id}>
            <button type="button" onClick={() => onOpen(r.id)}>
              {r.source ? <span className="recipes-from">{r.source}</span> : null}
              <b>{r.title}</b>
              <span className="recipes-meta">{[r.time_note, r.serves ? `serves ${r.serves}` : null, ...r.kinds.map((k) => KIND_WORDS[k])].filter(Boolean).join(' · ')}</span>
              {has ? <span className="recipes-meta">has {has}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      {book && book.recipes.length > 0 && shown.length === 0 ? <p className="recipes-quiet">Nothing matches.</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------- one recipe

function OneRecipe({ id, onBack, onEdit, onGone }: { id: string; onBack: () => void; onEdit: () => void; onGone: () => void }) {
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [said, setSaid] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => { api.recipe(id).then(setRecipe).catch((error) => setProblem(error instanceof Error ? error.message : 'That recipe did not open.')); }, [id]);
  const toGroceries = async () => {
    if (!recipe) return;
    try {
      const { added } = await api.recipeToGroceries(recipe.id);
      setSaid(added === 0 ? 'Everything is already on the list.' : `${added} added to the grocery list.`);
    } catch (error) {
      setSaid(error instanceof Error ? error.message : 'The grocery list did not answer.');
    }
  };
  // THE DÉISE (Erik, Dec 16): the full-size card opens over the page with a Close, not as a bare picture the
  // Home Screen app had no way back from.
  const [big, setBig] = useState(false);
  const remove = async () => {
    if (!recipe || !window.confirm(`Take "${recipe.title}" out of the recipe book? This can't be undone.`)) return;
    try { await api.removeRecipe(recipe.id); onGone(); } catch (error) { setProblem(error instanceof Error ? error.message : 'It did not come out.'); }
  };
  return (
    <div className="recipes-stack">
      <button type="button" className="recipes-back" onClick={onBack}>‹ All recipes</button>
      {problem ? <p className="recipes-problem" role="alert">{problem}</p> : null}
      {!recipe ? (problem ? null : <p className="recipes-quiet">Opening…</p>) : (
        <article className="recipes-card">
          {recipe.source ? <span className="recipes-from">from {recipe.source}</span> : null}
          <h2>{recipe.title}</h2>
          <p className="recipes-meta">{[recipe.time_note, recipe.serves ? `serves ${recipe.serves}` : null].filter(Boolean).join(' · ')}</p>
          {recipe.photo ? (
            <button type="button" className="recipes-photo-link" onClick={() => setBig(true)}>
              <img className="recipes-photo" src={recipePhotoUrl(recipe.photo, false)} alt={`The original card for ${recipe.title}`} />
              <span>Tap to see the card full size</span>
            </button>
          ) : null}
          {big && recipe.photo ? <CardViewer src={recipePhotoUrl(recipe.photo, false)} title={recipe.title} onClose={() => setBig(false)} /> : null}
          {recipe.ingredients.length ? (
            <>
              <h3>Ingredients</h3>
              <ul className="recipes-ing">{recipe.ingredients.map((i, n) => <li key={n}>{i.qty ? <b>{i.qty} </b> : null}{i.item}</li>)}</ul>
            </>
          ) : null}
          {recipe.steps.length ? (
            <>
              <h3>Steps</h3>
              <ol className="recipes-steps">{recipe.steps.map((s, n) => <li key={n}>{s}</li>)}</ol>
            </>
          ) : null}
          {recipe.notes ? <p className="recipes-notes">{recipe.notes}</p> : null}
          {said ? <p className="recipes-said" role="status">{said}</p> : null}
          <div className="recipes-acts">
            <button type="button" className="recipes-main" disabled={recipe.ingredients.length === 0} onClick={() => void toGroceries()}>+ Add ingredients to groceries</button>
            <button type="button" onClick={onEdit}>Change it</button>
            <button type="button" className="recipes-quiet-btn" onClick={() => void remove()}>Take it out</button>
          </div>
          <p className="recipes-quiet">To cook it, open Kitchen on the wall: it shows one big step at a time.</p>
        </article>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- a new or changed recipe

/** "2 cups flour" → { qty: "2 cups", item: "flour" }; a line with no amount is all item. */
export function ingredientLine(line: string): RecipeIngredient | null {
  const text = line.replace(/^[-•*\s]+/, '').trim();
  if (!text) return null;
  const match = /^((?:\d+(?:[./]\d+)?|[¼½¾⅓⅔⅛])(?:\s*(?:-|to)\s*\d+(?:[./]\d+)?)?(?:\s+\d\/\d)?\s*(?:cups?|c\.|tbsps?\.?|tablespoons?|tsps?\.?|teaspoons?|lbs?\.?|pounds?|oz\.?|ounces?|g|grams?|kg|ml|l|litres?|liters?|pinch(?:es)?|cloves?|cans?|tins?|packages?|pkgs?\.?|sticks?|heads?|bunch(?:es)?|slices?|large|medium|small)?\.?)\s+(.+)$/i.exec(text);
  return match ? { qty: match[1]!.trim(), item: match[2]!.trim() } : { qty: '', item: text };
}

function linesOf(text: string): string[] {
  return text.split('\n').map((line) => line.replace(/^\s*\d+[.)]\s+/, '').trim()).filter(Boolean);
}

/** A photo from the phone's camera, made small enough to send (and a JPEG, whatever the camera wrote). */
async function cardJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? file), 'image/jpeg', 0.85));
}

type Form = { title: string; source: string; time_note: string; serves: string; kinds: RecipeKind[]; ingredients: string; steps: string; notes: string; photo: string | null };
const EMPTY: Form = { title: '', source: '', time_note: '', serves: '', kinds: [], ingredients: '', steps: '', notes: '', photo: null };

function EditRecipe({ id, reader, onCancel, onSaved }: { id: string | null; reader: boolean; onCancel: () => void; onSaved: (saved: Recipe) => void }) {
  const [form, setForm] = useState<Form>(EMPTY);
  const [ready, setReady] = useState(id === null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const camera = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!id) return;
    api.recipe(id).then((r) => {
      setForm({
        title: r.title, source: r.source ?? '', time_note: r.time_note ?? '', serves: r.serves ?? '', kinds: r.kinds,
        ingredients: r.ingredients.map((i) => `${i.qty ? `${i.qty} ` : ''}${i.item}`).join('\n'), steps: r.steps.join('\n'), notes: r.notes ?? '', photo: r.photo,
      });
      setReady(true);
    }).catch((error) => setProblem(error instanceof Error ? error.message : 'That recipe did not open.'));
  }, [id]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((prev) => ({ ...prev, [key]: value }));

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setProblem('');
    setNote('');
    setReading(true);
    try {
      const jpeg = await cardJpeg(file);
      const stored = await api.uploadMedia(new File([jpeg], 'recipe-card.jpg', { type: 'image/jpeg' }));
      set('photo', stored.id);
      if (!reader) {
        setNote('The photo is kept with the recipe. Type the recipe in below.');
        return;
      }
      const draft = await api.readRecipeCard(jpeg);
      setForm((prev) => ({
        ...prev,
        title: prev.title || draft.title,
        time_note: prev.time_note || (draft.time_note ?? ''),
        serves: prev.serves || (draft.serves ?? ''),
        ingredients: prev.ingredients || draft.ingredients.map((i) => `${i.qty ? `${i.qty} ` : ''}${i.item}`).join('\n'),
        steps: prev.steps || draft.steps.join('\n'),
        notes: prev.notes || (draft.notes ?? ''),
        photo: stored.id,
      }));
      setNote(draft.unsure ? `Read from your photo. Check these: ${draft.unsure}` : 'Read from your photo. Check it over and fix anything the handwriting fooled it on.');
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'The photo did not go. Try again.');
    } finally {
      setReading(false);
    }
  };

  const save = async () => {
    if (!form.title.trim()) { setProblem('Give it a name first.'); return; }
    const input: RecipeInput = {
      title: form.title.trim(),
      source: form.source.trim() || null,
      kinds: form.kinds,
      time_note: form.time_note.trim() || null,
      serves: form.serves.trim() || null,
      ingredients: linesOf(form.ingredients).map(ingredientLine).filter((i): i is RecipeIngredient => i !== null),
      steps: linesOf(form.steps),
      notes: form.notes.trim() || null,
      photo: form.photo,
    };
    setBusy(true);
    setProblem('');
    try {
      onSaved(id ? await api.changeRecipe(id, input) : await api.addRecipe(input));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'It did not save. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!ready) return <div className="recipes-stack">{problem ? <p className="recipes-problem" role="alert">{problem}</p> : <p className="recipes-quiet">Opening…</p>}</div>;
  return (
    <div className="recipes-stack">
      <button type="button" className="recipes-back" onClick={onCancel}>‹ Back</button>
      <div className="recipes-card recipes-form">
        <h2>{id ? 'Change the recipe' : 'New recipe'}</h2>
        <div className="recipes-snap">
          {form.photo ? <img className="recipes-thumb" src={recipePhotoUrl(form.photo, false)} alt="The card's photo" /> : null}
          <div>
            <button type="button" className="recipes-main" disabled={reading} onClick={() => camera.current?.click()}>
              {reading ? 'Reading the card…' : form.photo ? 'Retake the photo' : 'Snap the recipe card'}
            </button>
            <p className="recipes-quiet">{reader ? 'It reads the card for you; you check it before saving.' : 'The photo is kept with the recipe.'}</p>
          </div>
          <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void onPhoto(file); }} />
        </div>
        {note ? <p className="recipes-said" role="status">{note}</p> : null}
        <label>Name<input value={form.title} maxLength={120} onChange={(e) => set('title', e.currentTarget.value)} placeholder="Colcannon" /></label>
        <div className="recipes-three">
          <label>From<input value={form.source} maxLength={60} onChange={(e) => set('source', e.currentTarget.value)} placeholder="Nana's card" /></label>
          <label>Time<input value={form.time_note} maxLength={40} onChange={(e) => set('time_note', e.currentTarget.value)} placeholder="40 min" /></label>
          <label>Serves<input value={form.serves} maxLength={40} onChange={(e) => set('serves', e.currentTarget.value)} placeholder="4" /></label>
        </div>
        <fieldset className="recipes-kinds">
          <legend>Kind</legend>
          {ALL_KINDS.map((k) => {
            const on = form.kinds.includes(k);
            return <button key={k} type="button" className={on ? 'is-on' : ''} aria-pressed={on} onClick={() => set('kinds', on ? form.kinds.filter((x) => x !== k) : [...form.kinds, k])}>{KIND_WORDS[k]}</button>;
          })}
        </fieldset>
        <label>Ingredients <small>one a line, amount first: "2 cups flour"</small><textarea rows={7} value={form.ingredients} onChange={(e) => set('ingredients', e.currentTarget.value)} /></label>
        <label>Steps <small>one a line</small><textarea rows={8} value={form.steps} onChange={(e) => set('steps', e.currentTarget.value)} /></label>
        <label>Notes<textarea rows={3} value={form.notes} maxLength={2000} onChange={(e) => set('notes', e.currentTarget.value)} /></label>
        {problem ? <p className="recipes-problem" role="alert">{problem}</p> : null}
        <button type="button" className="recipes-main recipes-save" disabled={busy || reading} onClick={() => void save()}>{busy ? 'Saving…' : id ? 'Save the changes' : 'Looks right · Save to the recipe book'}</button>
      </div>
    </div>
  );
}

/** THE DÉISE: the recipe card full size, over the page. Close, a tap outside the picture, or Escape goes back. */
function CardViewer({ src, title, onClose }: { src: string; title: string; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = was; };
  }, [onClose]);
  // On the page's own body, above the tab bar and the blackboard corner, whatever stacking the screen sits in.
  return createPortal(
    <div className="recipes-viewer" role="dialog" aria-modal="true" aria-label={`The card for ${title}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <button type="button" className="recipes-viewer-close" onClick={onClose} aria-label="Close the card">✕ Close</button>
      <div className="recipes-viewer-pic" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <img src={src} alt={`The original card for ${title}`} />
      </div>
    </div>,
    document.body,
  );
}
