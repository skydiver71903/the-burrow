/**
 * THE DÉISE: reading a photo of a recipe card into a recipe to check (Erik, 2026-12-04).
 *
 * Only when the house has set ANTHROPIC_API_KEY in .env: the photo goes to
 * Anthropic's Messages API with a request to transcribe the card, and the answer
 * comes back as a draft recipe the family checks and fixes before saving.
 * Nothing is stored by this step. Without the key the phone is told so, and the
 * recipe is typed (the photo is still kept with it).
 *
 * BURROW_RECIPE_MODEL picks the model; it defaults to a current Sonnet.
 */
import { classifyMedia } from '../../media.ts';
import { HttpError } from '../../lib/http.ts';

export type RecipeDraft = {
  title: string;
  source: string | null;
  time_note: string | null;
  serves: string | null;
  ingredients: { qty: string; item: string }[];
  steps: string[];
  notes: string | null;
  /** What the reader could not make out, in its own words, for the family to check. */
  unsure: string | null;
};

const MODEL = process.env.BURROW_RECIPE_MODEL || 'claude-sonnet-5-5';
const API = 'https://api.anthropic.com/v1/messages';

export function recipeReaderReady(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

const ASK = `This is a photo of a family recipe card, often handwritten. Transcribe it faithfully.
Answer with ONE JSON object and nothing else, with these keys:
"title" (string), "time_note" (string or null, e.g. "1 hr 15 min"), "serves" (string or null),
"ingredients" (array of {"qty": string, "item": string}; qty may be ""),
"steps" (array of strings, one instruction each, in order; split a run-on paragraph into steps),
"notes" (string or null: anything else written on the card),
"unsure" (string or null: words you could not read for certain, so the family can check them).
Keep the card's own words and amounts; do not invent anything that is not on the card.`;

/** Pulls the first JSON object out of the model's answer. */
export function draftFrom(answer: string): RecipeDraft {
  const start = answer.indexOf('{');
  const end = answer.lastIndexOf('}');
  if (start < 0 || end <= start) throw new HttpError(502, 'The card could not be read. Try a closer, brighter photo, or type it in.', 'bad_gateway');
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(answer.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    throw new HttpError(502, 'The card could not be read. Try a closer, brighter photo, or type it in.', 'bad_gateway');
  }
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const ingredients = Array.isArray(raw.ingredients)
    ? raw.ingredients.flatMap((i) => {
      if (typeof i === 'string') return i.trim() ? [{ qty: '', item: i.trim().slice(0, 160) }] : [];
      if (!i || typeof i !== 'object') return [];
      const item = str((i as Record<string, unknown>).item, 160);
      return item ? [{ qty: str((i as Record<string, unknown>).qty, 40) ?? '', item }] : [];
    }).slice(0, 60)
    : [];
  const steps = Array.isArray(raw.steps) ? raw.steps.flatMap((s) => (str(s, 600) ? [str(s, 600)!] : [])).slice(0, 40) : [];
  return {
    title: str(raw.title, 120) ?? 'A recipe card',
    source: null,
    time_note: str(raw.time_note, 40),
    serves: str(raw.serves, 40),
    ingredients,
    steps,
    notes: str(raw.notes, 2000),
    unsure: str(raw.unsure, 600),
  };
}

export async function readRecipePhoto(bytes: Uint8Array): Promise<RecipeDraft> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new HttpError(503, "Reading cards from a photo isn't set up on this house yet. Type the recipe in; the photo is kept with it.", 'unavailable');
  const kind = classifyMedia(bytes.subarray(0, 32));
  if (!kind || kind.kind !== 'image' || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(kind.mime)) {
    throw new HttpError(400, 'That is not a photo this can read. Take the picture again.', 'bad_request');
  }
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 2000,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: kind.mime, data: Buffer.from(bytes).toString('base64') } },
          { type: 'text', text: ASK },
        ],
      }],
    }),
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null);
  if (!res) throw new HttpError(502, 'The card reader did not answer. Try again in a minute, or type it in.', 'bad_gateway');
  if (!res.ok) {
    console.warn(`[recipes] the card reader answered ${res.status}`);
    throw new HttpError(502, res.status === 401 ? 'The card reader key was refused. Check ANTHROPIC_API_KEY in .env.' : 'The card reader did not answer. Try again in a minute, or type it in.', 'bad_gateway');
  }
  const answer = await res.json() as { content?: { type: string; text?: string }[] };
  const text = (answer.content ?? []).filter((part) => part.type === 'text').map((part) => part.text ?? '').join('\n');
  return draftFrom(text);
}
