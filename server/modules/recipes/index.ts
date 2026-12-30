/**
 * THE DÉISE: the family's recipe book (Erik, 2026-12-04).
 *
 * Shared household content, like the grocery list: everyone in the family reads
 * and writes the same book. A recipe is a title, where it came from ("Nana's
 * card"), a few kinds (dinners, baking, quick), a time and a serving note, its
 * ingredients and its steps, and the picture of the original card when there is
 * one (a media id, server/media.ts).
 *
 * Phones add recipes three ways: typed, or from a photo of the card, which the
 * server can read with an AI model when the house has set ANTHROPIC_API_KEY
 * (read.ts); without a key the photo is kept and the words are typed. The wall
 * reads the book login-free on the LAN (`/api/panel/m/recipes/*`), and at the
 * wall a recipe's ingredients go onto the grocery list and a recipe becomes
 * tonight's dinner, both only from the kitchen's own network (BURROW_WALL_NETS).
 *
 * The whole book exports to recipes/book.md (each recipe readable, with a marker
 * line holding it exactly) and comes back through `restore`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentPerson } from '../../actor.ts';
import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { getMedia } from '../../media.ts';
import { badRequest, forbidden, json, notFound } from '../../lib/http.ts';
import { now, rid } from '../../lib/ids.ts';
import { decodeMarker, encodeMarker } from '../../lib/marker.ts';
import { inNets } from '../../lib/nets.ts';
import { readRequestBody } from '../../lib/request-body.ts';
import { remapUser } from '../../lib/restore.ts';
import type { BurrowModule, Ctx, ExportFile, PanelApiCtx, RestorePeople } from '../../module.ts';
import { addGroceryItem } from '../grocery/index.ts';
import { houseDayOf, setWallDinner } from '../grocery/dinner.ts';
import { readRecipePhoto, recipeReaderReady } from './read.ts';

export const RECIPE_KINDS = ['dinners', 'baking', 'quick', 'sides', 'desserts', 'breakfast'] as const;
export type RecipeKind = (typeof RECIPE_KINDS)[number];
export type RecipeIngredient = { qty: string; item: string };
export type Recipe = {
  id: string;
  title: string;
  source: string | null;
  kinds: RecipeKind[];
  time_note: string | null;
  serves: string | null;
  ingredients: RecipeIngredient[];
  steps: string[];
  notes: string | null;
  photo: string | null;
  added_by: string | null;
  added_by_name: string | null;
  created_at: string;
  updated_at: string;
};
export type RecipeSummary = Pick<Recipe, 'id' | 'title' | 'source' | 'kinds' | 'time_note' | 'serves' | 'photo'> & { steps: number; /** What's in it, for the search. */ has: string[] };

export const BOOK_FILE = 'recipes/book.md';
const MAX_INGREDIENTS = 60;
const MAX_STEPS = 40;
const PHOTO_MAX_BYTES = 12 * 1024 * 1024;

type Row = Omit<Recipe, 'kinds' | 'ingredients' | 'steps'> & { kinds: string; ingredients: string; steps: string };

const WALL = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;

// ---------------------------------------------------------------- the words, checked

function text(value: unknown, field: string, max: number, required = false): string | null {
  if (value === undefined || value === null || value === '') {
    if (required) throw badRequest(`${field} is required`);
    return null;
  }
  if (typeof value !== 'string') throw badRequest(`${field} must be text`);
  const clean = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[ \t]+/g, ' ').trim();
  if (!clean) {
    if (required) throw badRequest(`${field} is required`);
    return null;
  }
  if (clean.length > max) throw badRequest(`${field} is too long (${max} letters at most)`);
  return clean;
}

function kindsOf(value: unknown): RecipeKind[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('kinds must be a list');
  const kinds = new Set<RecipeKind>();
  for (const kind of value) {
    if (typeof kind !== 'string' || !(RECIPE_KINDS as readonly string[]).includes(kind)) throw badRequest(`kinds holds an unknown kind: ${String(kind)}`);
    kinds.add(kind as RecipeKind);
  }
  return [...kinds];
}

function ingredientsOf(value: unknown): RecipeIngredient[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('ingredients must be a list');
  if (value.length > MAX_INGREDIENTS) throw badRequest(`a recipe holds ${MAX_INGREDIENTS} ingredients at most`);
  return value.flatMap((one) => {
    if (typeof one === 'string') {
      const item = text(one, 'an ingredient', 160);
      return item ? [{ qty: '', item }] : [];
    }
    if (!one || typeof one !== 'object') throw badRequest('an ingredient must be text');
    const item = text((one as Record<string, unknown>).item, 'an ingredient', 160);
    if (!item) return [];
    return [{ qty: text((one as Record<string, unknown>).qty, 'an amount', 40) ?? '', item }];
  });
}

function stepsOf(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('steps must be a list');
  if (value.length > MAX_STEPS) throw badRequest(`a recipe holds ${MAX_STEPS} steps at most`);
  return value.flatMap((one) => {
    const step = text(one, 'a step', 600);
    return step ? [step] : [];
  });
}

function photoOf(db: DB, value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw badRequest('photo must be a picture id');
  const row = db.query<{ kind: string }, [string]>('SELECT kind FROM media WHERE id = ?').get(value);
  if (!row) throw badRequest('that picture is not in the house');
  if (row.kind !== 'image') throw badRequest('the card photo must be a picture');
  return value;
}

/** Everything a write may carry, checked as one. Exported for tools/import-recipes.ts. */
export function fieldsOf(db: DB, body: Record<string, unknown>) {
  return {
    title: text(body.title, 'title', 120, true)!,
    source: text(body.source, 'source', 60),
    kinds: kindsOf(body.kinds),
    time_note: text(body.time_note, 'time', 40),
    serves: text(body.serves, 'serves', 40),
    ingredients: ingredientsOf(body.ingredients),
    steps: stepsOf(body.steps),
    notes: text(body.notes, 'notes', 2000),
    photo: photoOf(db, body.photo),
  };
}

// ---------------------------------------------------------------- reads

function fromRow(row: Row): Recipe {
  const list = <T>(raw: string): T[] => { try { const value = JSON.parse(raw); return Array.isArray(value) ? value as T[] : []; } catch { return []; } };
  return { ...row, kinds: list<RecipeKind>(row.kinds), ingredients: list<RecipeIngredient>(row.ingredients), steps: list<string>(row.steps) };
}

const SELECT = `SELECT r.id, r.title, r.source, r.kinds, r.time_note, r.serves, r.ingredients, r.steps, r.notes, r.photo,
  r.added_by, u.name AS added_by_name, r.created_at, r.updated_at FROM recipes r LEFT JOIN users u ON u.id = r.added_by`;

export function allRecipes(db: DB): Recipe[] {
  return db.query<Row, []>(`${SELECT} ORDER BY r.title COLLATE NOCASE, r.id`).all().map(fromRow);
}

export function oneRecipe(db: DB, id: string): Recipe {
  const row = db.query<Row, [string]>(`${SELECT} WHERE r.id = ?`).get(id);
  if (!row) throw notFound('no such recipe');
  return fromRow(row);
}

function summary(recipe: Recipe): RecipeSummary {
  const { id, title, source, kinds, time_note, serves, photo } = recipe;
  return { id, title, source, kinds, time_note, serves, photo, steps: recipe.steps.length, has: recipe.ingredients.map((i) => i.item) };
}

function book(db: DB) {
  const recipes = allRecipes(db);
  return { recipes: recipes.map(summary), kinds: RECIPE_KINDS, sources: [...new Set(recipes.map((r) => r.source).filter((s): s is string => !!s))], reader: recipeReaderReady() };
}

// ---------------------------------------------------------------- writes

function personFor(ctx: Ctx): string {
  return ctx.actor.kind === 'user' ? ctx.actor.user.id : agentPerson(ctx.db, ctx.actor, null);
}

function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest('a recipe is required');
  return value as Record<string, unknown>;
}

async function readPhotoBytes(req: Request): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of await readRequestBody(req, { format: 'binary', maxBytes: PHOTO_MAX_BYTES })) {
    size += chunk.byteLength;
    chunks.push(chunk);
  }
  if (size === 0) throw badRequest('the photo is empty');
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
  return bytes;
}

/** Ingredients as grocery lines: the item, with its amount as the note. */
function groceryLines(recipe: Recipe, only?: unknown): RecipeIngredient[] {
  if (only === undefined) return recipe.ingredients;
  if (!Array.isArray(only) || only.some((i) => !Number.isInteger(i) || i < 0 || i >= recipe.ingredients.length)) throw badRequest('pick ingredients by their place in the list');
  return (only as number[]).map((i) => recipe.ingredients[i]!);
}

// ---------------------------------------------------------------- export and restore

const MARKER_KEYS = ['id', 'title', 'source', 'kinds', 'time_note', 'serves', 'ingredients', 'steps', 'notes', 'photo', 'added_by', 'created_at', 'updated_at'];

function exportRecipes(db: DB): ExportFile[] {
  const recipes = allRecipes(db);
  if (recipes.length === 0) return [];
  const body = recipes.map((r) => {
    const lines = [`## ${r.title}`, ''];
    const meta = [r.source ? `From ${r.source}` : null, r.time_note, r.serves ? `serves ${r.serves}` : null, r.kinds.length ? r.kinds.join(', ') : null].filter(Boolean);
    if (meta.length) lines.push(`_${meta.join(' · ')}_`, '');
    if (r.ingredients.length) lines.push('### Ingredients', '', ...r.ingredients.map((i) => `- ${i.qty ? `${i.qty} ` : ''}${i.item}`), '');
    if (r.steps.length) lines.push('### Steps', '', ...r.steps.map((s, n) => `${n + 1}. ${s}`), '');
    if (r.notes) lines.push('### Notes', '', r.notes, '');
    if (r.photo) lines.push(`Card photo: media/${r.photo}`, '');
    const marker = { id: r.id, title: r.title, source: r.source, kinds: r.kinds, time_note: r.time_note, serves: r.serves, ingredients: r.ingredients, steps: r.steps, notes: r.notes, photo: r.photo, added_by: r.added_by_name, created_at: r.created_at, updated_at: r.updated_at };
    lines.push(`<!-- recipe:${encodeMarker(marker)} -->`);
    return lines.join('\n');
  }).join('\n\n');
  return [{ path: BOOK_FILE, content: `# The family recipe book\n\n${body}\n` }];
}

function restoreRecipes(db: DB, files: readonly ExportFile[], people: RestorePeople): void {
  const unknown = files.filter((f) => f.path !== BOOK_FILE);
  if (unknown.length) throw new Error(`recipes export holds files no reader knows: ${unknown.map((f) => f.path).join(', ')}`);
  const file = files.find((f) => f.path === BOOK_FILE);
  if (!file?.content) return;
  const markers = [...file.content.matchAll(/<!-- recipe:([A-Za-z0-9_-]+) -->/g)];
  const ids = new Set<string>();
  const rows = markers.map((m, index) => {
    const malformed = `recipe marker ${index} is malformed`;
    const row = decodeMarker(m[1]!, malformed);
    if (Object.keys(row).sort().join() !== [...MARKER_KEYS].sort().join()) throw new Error(malformed);
    if (typeof row.id !== 'string' || !row.id || ids.has(row.id)) throw new Error(malformed);
    ids.add(row.id);
    let fields: ReturnType<typeof fieldsOf>;
    try {
      fields = { ...fieldsOf(db, { ...row, photo: null }), photo: typeof row.photo === 'string' && /^[0-9a-f]{64}$/.test(row.photo) ? row.photo : null };
    } catch {
      throw new Error(malformed);
    }
    if (typeof row.created_at !== 'string' || typeof row.updated_at !== 'string') throw new Error(malformed);
    return { id: row.id, ...fields, added_by: row.added_by === null ? null : remapUser(people, row.added_by, malformed), created_at: row.created_at, updated_at: row.updated_at };
  });
  db.transaction(() => {
    for (const r of rows) {
      db.query(`INSERT INTO recipes (id, title, source, kinds, time_note, serves, ingredients, steps, notes, photo, added_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(r.id, r.title, r.source, JSON.stringify(r.kinds), r.time_note, r.serves,
        JSON.stringify(r.ingredients), JSON.stringify(r.steps), r.notes, r.photo, r.added_by, r.created_at, r.updated_at);
    }
  }).immediate();
}

// ---------------------------------------------------------------- the wall's doors

async function panelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/book') return json(book(ctx.db));
  const one = /^\/recipe\/([A-Za-z0-9_-]+)$/.exec(ctx.subPath);
  if (ctx.method === 'GET' && one) return json(oneRecipe(ctx.db, one[1]!));
  const photo = /^\/photo\/([0-9a-f]{64})$/.exec(ctx.subPath);
  if (ctx.method === 'GET' && photo) {
    // Only a picture the book holds is served here: the wall has no login, so it reaches no other media.
    const used = ctx.db.query<{ id: string }, [string]>('SELECT id FROM recipes WHERE photo = ? LIMIT 1').get(photo[1]!);
    if (!used) throw notFound('no such card photo');
    const { row, bytes } = getMedia(ctx.db, photo[1]!);
    return new Response(new Uint8Array(bytes), { headers: { 'content-type': row.mime, 'cache-control': 'private, max-age=86400' } });
  }
  const groceries = /^\/recipe\/([A-Za-z0-9_-]+)\/groceries$/.exec(ctx.subPath);
  if (ctx.method === 'POST' && groceries) {
    if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw forbidden('the grocery list is added to only at the kitchen wall');
    const recipe = oneRecipe(ctx.db, groceries[1]!);
    const body = objectBody(await ctx.body<unknown>({ optional: true }) ?? {});
    const lines = groceryLines(recipe, body.only);
    const added = addToGroceries(ctx.db, null, lines);
    audit(ctx.db, WALL, 'recipes.panel.groceries', recipe.id, { lines: lines.length });
    return json({ added });
  }
  const dinner = /^\/recipe\/([A-Za-z0-9_-]+)\/dinner$/.exec(ctx.subPath);
  if (ctx.method === 'POST' && dinner) {
    if (!inNets(ctx.ip, process.env.BURROW_WALL_NETS)) throw forbidden("tonight's dinner is set only at the kitchen wall");
    const recipe = oneRecipe(ctx.db, dinner[1]!);
    const day = houseDayOf(new Date());
    setWallDinner(ctx.db, day, recipe.title, () => audit(ctx.db, WALL, 'recipes.panel.dinner', recipe.id, { day }));
    return json({ day, dish: recipe.title.slice(0, 60) });
  }
  return null;
}

/**
 * Puts each line on the shared grocery list the way the list's own add does (a line already on it is
 * not added twice). `userId` is the person on a phone, or null at the wall.
 */
function addToGroceries(db: DB, userId: string | null, lines: readonly RecipeIngredient[]): number {
  let added = 0;
  for (const line of lines) {
    const name = line.item.slice(0, 120);
    if (userId) {
      addGroceryItem(db, userId, { name, qty_note: line.qty || undefined }, () => {});
    } else {
      const normName = name.toLowerCase().trim().replace(/\s+/g, ' ');
      const existing = db.query<{ id: string }, [string]>(`SELECT id FROM grocery_items WHERE state='active' AND norm_name=? LIMIT 1`).get(normName);
      if (existing) continue;
      db.query(`INSERT INTO grocery_items(id,name,norm_name,qty_note,state,added_by,created_at,resolved_at) VALUES(?,?,?,?,'active',NULL,?,NULL)`)
        .run(rid('gri'), name, normName, line.qty || null, now());
    }
    added += 1;
  }
  return added;
}

// ---------------------------------------------------------------- the module

export const recipes: BurrowModule = {
  id: 'recipes',
  title: 'Recipes',
  nav: { label: 'Recipes', glyph: '🍲', href: '/recipes', order: 75 },
  migrations: [
    { name: 'recipes/001_schema.sql', sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8') },
  ],
  routes: [
    { method: 'GET', path: '/book', scope: 'recipes:read', handler: (ctx) => book(ctx.db) },
    { method: 'GET', path: '/recipe/:id', scope: 'recipes:read', handler: (ctx) => oneRecipe(ctx.db, ctx.params.id!) },
    {
      method: 'POST', path: '/recipe', scope: 'recipes:write',
      handler: async (ctx) => {
        const fields = fieldsOf(ctx.db, objectBody(await ctx.body<unknown>()));
        const id = rid('rcp');
        const at = now();
        ctx.db.transaction(() => {
          ctx.db.query(`INSERT INTO recipes (id, title, source, kinds, time_note, serves, ingredients, steps, notes, photo, added_by, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, fields.title, fields.source, JSON.stringify(fields.kinds), fields.time_note, fields.serves,
            JSON.stringify(fields.ingredients), JSON.stringify(fields.steps), fields.notes, fields.photo, personFor(ctx), at, at);
          audit(ctx.db, ctx.actor, 'recipes.add', id, { title: fields.title });
        }).immediate();
        return oneRecipe(ctx.db, id);
      },
    },
    {
      method: 'PUT', path: '/recipe/:id', scope: 'recipes:write',
      handler: async (ctx) => {
        const id = ctx.params.id!;
        oneRecipe(ctx.db, id);
        const fields = fieldsOf(ctx.db, objectBody(await ctx.body<unknown>()));
        ctx.db.transaction(() => {
          ctx.db.query(`UPDATE recipes SET title = ?, source = ?, kinds = ?, time_note = ?, serves = ?, ingredients = ?, steps = ?, notes = ?, photo = ?, updated_at = ? WHERE id = ?`)
            .run(fields.title, fields.source, JSON.stringify(fields.kinds), fields.time_note, fields.serves, JSON.stringify(fields.ingredients),
              JSON.stringify(fields.steps), fields.notes, fields.photo, now(), id);
          audit(ctx.db, ctx.actor, 'recipes.change', id, { title: fields.title });
        }).immediate();
        return oneRecipe(ctx.db, id);
      },
    },
    {
      method: 'DELETE', path: '/recipe/:id', scope: 'recipes:write',
      handler: (ctx) => {
        const recipe = oneRecipe(ctx.db, ctx.params.id!);
        ctx.db.transaction(() => {
          ctx.db.query('DELETE FROM recipes WHERE id = ?').run(recipe.id);
          audit(ctx.db, ctx.actor, 'recipes.remove', recipe.id, { title: recipe.title });
        }).immediate();
        return { removed: recipe.id };
      },
    },
    {
      method: 'POST', path: '/recipe/:id/groceries', scope: 'recipes:write',
      handler: async (ctx) => {
        const recipe = oneRecipe(ctx.db, ctx.params.id!);
        const body = objectBody(await ctx.body<unknown>({ optional: true }) ?? {});
        const lines = groceryLines(recipe, body.only);
        // Each line goes on through the list's own add (its own transaction); the audit row follows.
        const added = addToGroceries(ctx.db, personFor(ctx), lines);
        audit(ctx.db, ctx.actor, 'recipes.groceries', recipe.id, { lines: lines.length, added });
        return { added };
      },
    },
    {
      // The card's photo, read into a recipe to check before saving. Nothing is saved here.
      method: 'POST', path: '/read', scope: 'recipes:write',
      handler: async (ctx) => {
        const bytes = await readPhotoBytes(ctx.req);
        audit(ctx.db, ctx.actor, 'recipes.read', null, { bytes: bytes.byteLength });
        return readRecipePhoto(bytes);
      },
    },
  ],
  widget: (ctx) => ({ count: (ctx.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM recipes').get()?.n ?? 0) }),
  panelApi,
  exportContent: exportRecipes,
  restore: restoreRecipes,
};
