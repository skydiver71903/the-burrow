/**
 * THE DÉISE (Erik, 2026-12-30): whose birthday it is today, for the wall's birthday takeover: the family and the
 * animals, with who it's from and where the wall finds their family-card photo. Worked out on each read from the
 * birthdays in /admin, never stored. An animal's years are said; a person's are nobody's business but theirs.
 */
import type { DB } from '../../db.ts';
import { notFound } from '../../lib/http.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { getMedia } from '../../media.ts';
import type { PanelApiCtx } from '../../module.ts';
import { listPets, listPortraits } from './pets.ts';
import { dayOf, tz } from './time.ts';
import type { BirthdayToday } from './types.ts';

/** 29 February falls on the 28th in other years, as on the calendar. */
function isToday(birthday: string | null, day: string): boolean {
  const m = /^\d{4}-(\d{2}-\d{2})$/.exec(birthday ?? '');
  if (!m) return false;
  const year = Number(day.slice(0, 4));
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return (m[1] === '02-29' && !leap ? '02-28' : m[1]) === day.slice(5);
}

export function birthdaysToday(db: DB, at = Date.now()): BirthdayToday[] {
  const day = dayOf(at, tz());
  const people = db.query<{ id: string; name: string; birthday: string | null }, []>(
    // guests: a visitor's birthday is not the family's to announce
    "SELECT id, name, birthday FROM users WHERE role <> 'guest' AND disabled_at IS NULL ORDER BY sort, created_at, id").all();
  const pets = listPets(db);
  const portraits = listPortraits(db);
  const photo = (id: string, media: string | null | undefined) => (media ? `/api/panel/m/calendar/birthday-photo/${encodeURIComponent(id)}?v=${media.slice(0, 8)}` : null);
  const from = (id: string) => [...people, ...pets].filter((x) => x.id !== id).map((x) => x.name);
  return [
    ...people.filter((p) => isToday(p.birthday, day)).map((p): BirthdayToday => ({ id: p.id, name: p.name, kind: 'person', pronoun: null, years: null, photo: photo(p.id, portraits[p.id]), from: from(p.id) })),
    ...pets.filter((p) => isToday(p.birthday, day)).map((p): BirthdayToday => {
      const years = Number(day.slice(0, 4)) - Number(p.birthday!.slice(0, 4));
      return { id: p.id, name: p.name, kind: p.kind, pronoun: p.pronoun, years: years > 0 && years < 40 ? years : null, photo: photo(p.id, p.photo), from: from(p.id) };
    }),
  ];
}

/** The photo itself, for the wall, on the day only. */
export function birthdayPhoto(ctx: PanelApiCtx): Response | null {
  const match = /^\/birthday-photo\/([A-Za-z0-9_-]{1,80})$/.exec(ctx.subPath);
  if (ctx.method !== 'GET' || !match) return null;
  if (!inNets(ctx.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1') || !birthdaysToday(ctx.db).some((b) => b.id === match[1])) throw notFound('no such photo');
  const media = listPortraits(ctx.db)[match[1]!] ?? listPets(ctx.db).find((p) => p.id === match[1])?.photo;
  if (!media) throw notFound('no such photo');
  const { row, bytes } = getMedia(ctx.db, media);
  return new Response(new Uint8Array(bytes), { headers: { 'content-type': row.mime, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
}
