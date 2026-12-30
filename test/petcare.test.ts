import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, type DB } from '../server/db.ts';
import { allMigrations } from '../server/modules/index.ts';
import { addItem, dueSlot, give, givenOn, itemsOf, leftToGive, petcare, restock, state } from '../server/modules/petcare/index.ts';
import { AGAIN_MS, guessOwner, phoneList, pressed, settled, SNOOZE_MS, tick, usePhoneDoor, type PhoneDoor } from '../server/modules/petcare/alerts.ts';
import { bestDog, letterbox } from '../server/modules/petcare/spot-worker.ts';
import { birthdaysToday } from '../server/modules/calendar/birthday-today.ts';
import { birthdayLine } from '../client/src/wall/birthday/BirthdayTakeover.tsx';
import { findRecipes } from '../client/src/recipe-search.ts';
import { amountText, dayWords, heyLine, supplyOf } from '../shared/petcare.ts';
import { careLines } from '../client/src/screens/HomeCare.tsx';
import { careSetup } from '../tools/care-setup.ts';
import type { RestorePeople } from '../server/module.ts';

// Everything here is a made-up dog: a real animal's medicines never go in the public code.
const SETUP = JSON.stringify({ name: 'Rex', url: 'http://10.0.0.5:7780', items: [
  { kind: 'food', name: 'Food', unit: 'cup', morning: 1, evening: 1.5 },
  { kind: 'med', name: 'Alphazole', unit: 'pill', strength: '1 mg each.', what: 'For testing.', morning: 3 },
  { kind: 'med', name: 'Betazole', unit: 'pill', morning: 1, evening: 1 },
] });
const quiet = () => {};
// July 1 2026, Chicago (the tests' zone, UTC-5)
const T = (h: number, m = 0) => Date.UTC(2026, 6, 1, h + 5, m);

function house(): { db: DB; pet: string; erik: string; fi: string } {
  const path = join(mkdtempSync(join(tmpdir(), 'care-')), 'b.sqlite');
  expect(careSetup(SETUP, path)).toContain('Rex is set up');
  expect(careSetup(SETUP, path)).toContain('already has a list');
  const db = openDb(path, allMigrations());
  for (const [i, name] of ['Erik', 'Fionna'].entries()) {
    db.query("INSERT INTO users (id, slug, name, username, glyph, role, auth_kind, secret_hash, created_at) VALUES (?, ?, ?, ?, 'x', 'admin', 'password', 'x', '2026-01-01T00:00:00.000Z')").run(`u${i}`, name.toLowerCase(), name, name.toLowerCase());
  }
  return { db, pet: state(db).pets[0]!.id, erik: 'u0', fi: 'u1' };
}

type Sent = { phone: string; title?: string; message: string; data?: Record<string, unknown> };
function phones(names = ['mobile_app_eriks_iphone', 'mobile_app_iphone_2']) {
  const sent: Sent[] = [];
  const box = { sent, down: false };
  const door: PhoneDoor = {
    deisePhones: async () => names,
    deiseNotify: async (phone, p) => { if (box.down) throw new Error('down'); sent.push({ phone, ...p }); },
    onPhoneAction: () => {},
  };
  usePhoneDoor(async () => door);
  return box;
}
const action = (s: Sent, n: number) => (s.data!.actions as { action: string }[])[n]!.action;

afterEach(() => usePhoneDoor(null));

describe('the dog’s meals and medicines', () => {
  test('words', () => {
    expect(amountText(1, 'pill')).toBe('1 pill');
    expect(amountText(4, 'pill')).toBe('4 pills');
    expect(amountText(0.5, 'pill')).toBe('½ pill');
    expect(amountText(1.5, 'cup')).toBe('1½ cups');
    expect(heyLine('Rex', 'he', 'evening', [{ kind: 'food', name: 'Food' }, { kind: 'med', name: 'A' }])).toBe('Hey… Rex needs his dinner and his meds');
    expect(heyLine('Rex', 'he', 'morning', [{ kind: 'med', name: 'A' }])).toBe('Hey… Rex needs his meds');
  });

  test('due from its start until it is given or four hours pass; a second giver never doubles a dose', () => {
    const { db, pet, erik, fi } = house();
    const at = (h: number, m = 0) => state(db, T(h, m)).pets[0]!.due;
    expect(at(6, 29)).toBeNull();
    expect(at(6, 30)).toBe('morning');
    expect(at(10, 29)).toBe('morning');
    expect(at(10, 30)).toBeNull();
    expect(at(18, 30)).toBe('evening');
    const alpha = itemsOf(db, pet).find((i) => i.name === 'Alphazole')!.id;
    expect(give(db, pet, 'morning', [alpha], { user: erik, guest: false }, quiet, T(6, 40)).new).toBe(1);
    expect(at(6, 41)).toBe('morning');
    expect(give(db, pet, 'morning', null, { user: fi, guest: false }, quiet, T(6, 42)).new).toBe(2);
    expect(give(db, pet, 'morning', null, { user: erik, guest: false }, quiet, T(6, 43)).new).toBe(0);
    expect(at(6, 44)).toBeNull();
    const given = givenOn(db, pet, '2026-07-01');
    expect(given.find((g) => g.item_id === alpha)!.by).toBe('Erik');
    expect(given.filter((g) => g.by === 'Fionna')).toHaveLength(2);
    expect(() => give(db, pet, 'evening', [alpha], { user: erik, guest: false }, quiet, T(18, 40))).toThrow('not on the list');
    expect(state(db, T(24 + 6, 31)).pets[0]!.due).toBe('morning');
    db.close();
  });

  test('phones: one alert at 6:30, one more at 7:00, none after; the button marks it as that person; every phone is cleared', async () => {
    const { db, pet } = house();
    const box = phones();
    await tick(db, T(6, 29));
    expect(box.sent).toHaveLength(0);
    await tick(db, T(6, 30));
    await tick(db, T(6, 31));
    expect(box.sent.map((s) => s.phone)).toEqual(['mobile_app_eriks_iphone', 'mobile_app_iphone_2']);
    expect(box.sent[0]).toMatchObject({ title: 'Hey… Rex needs his breakfast and his meds', message: 'Breakfast: 1 cup\nAlphazole: 3 pills\nBetazole: 1 pill' });
    expect(box.sent[0]!.data).toMatchObject({ url: 'http://10.0.0.5:7780/petcare' });
    await tick(db, T(6, 30) + AGAIN_MS);
    expect(box.sent).toHaveLength(4);
    await tick(db, T(8));
    expect(box.sent).toHaveLength(4);
    expect(pressed(db, action(box.sent[0]!, 0), T(8, 1))).toBe(true);
    expect(givenOn(db, pet, '2026-07-01').map((g) => g.by)).toEqual(['Erik', 'Erik', 'Erik']);
    await settled(db, undefined, T(8, 1));
    expect(box.sent.slice(4).map((s) => s.message)).toEqual(['clear_notification', 'clear_notification']);
    await settled(db, undefined, T(8, 2));
    expect(box.sent).toHaveLength(6);
    expect(pressed(db, action(box.sent[0]!, 0), T(24 + 7))).toBe(false);
    expect(pressed(db, 'DEISE_CARE_GIVEN_NOPE', T(8))).toBe(false);
    db.close();
  });

  test('ten minutes later hides the wall and asks everyone again; a house that is down is tried again', async () => {
    const { db } = house();
    const box = phones();
    box.down = true;
    await tick(db, T(18, 30));
    box.down = false;
    await tick(db, T(18, 31));
    expect(box.sent).toHaveLength(2);
    expect(pressed(db, action(box.sent[1]!, 1), T(18, 32))).toBe(true);
    expect(state(db, T(18, 33)).pets[0]!.snoozed).not.toBeNull();
    await tick(db, T(18, 41));
    expect(box.sent).toHaveLength(2);
    await tick(db, T(18, 32) + SNOOZE_MS);
    expect(box.sent).toHaveLength(4);
    expect(state(db, T(18, 43)).pets[0]).toMatchObject({ due: 'evening', snoozed: null });
    db.close();
  });

  test('a guest: marked as a guest, and the family’s phones hear about it', async () => {
    const { db, pet } = house();
    const box = phones();
    await tick(db, T(18, 30));
    give(db, pet, 'evening', null, { user: null, guest: true }, quiet, T(18, 38));
    await settled(db, { petId: pet, slot: 'evening' }, T(18, 38));
    expect(givenOn(db, pet, '2026-07-01').every((g) => g.guest && g.by === 'a guest')).toBe(true);
    expect(box.sent.slice(4)[0]).toMatchObject({ title: 'Rex is looked after', message: 'A guest gave him his dinner and meds at 6:38 PM.' });
    db.close();
  });

  test('a phone with plain notifications only gets the words, with where to mark it, and never a "clear" message', async () => {
    const { db, pet, erik } = house();
    const box = phones(['mobile_app_eriks_iphone', 'notify.fionnas_iphone']);
    await tick(db, T(6, 30));
    expect(box.sent[1]!.message).toEndWith('Betazole: 1 pill\nOpen The Déise to mark it done.');
    expect(box.sent[0]!.message).toEndWith('Betazole: 1 pill');
    expect((await phoneList(db)).map((p) => p.user_id)).toEqual(['u0', 'u1']);
    give(db, pet, 'morning', null, { user: erik, guest: false }, quiet, T(6, 40));
    await settled(db, undefined, T(6, 40));
    expect(box.sent.slice(2).map((s) => s.phone)).toEqual(['mobile_app_eriks_iphone']);
    db.close();
  });

  test('whose phone: by its name, never a guess at a nameless one', async () => {
    const family = [{ id: 'u0', name: 'Erik' }, { id: 'u1', name: 'Fionna' }, { id: 'u2', name: 'Max' }];
    expect(guessOwner('mobile_app_eriks_iphone', family)).toBe('u0');
    expect(guessOwner('mobile_app_fionna_s_iphone', family)).toBe('u1');
    expect(guessOwner('mobile_app_iphone_15_pro_max', family)).toBeNull();
    expect(guessOwner('mobile_app_iphone181', family)).toBeNull();
    const { db } = house();
    phones();
    expect((await phoneList(db)).map((p) => p.user_id)).toEqual(['u0', null]);
    db.close();
  });

  test('export and restore carry the plan, the marks, the photos and the phones', () => {
    const { db, pet, erik } = house();
    give(db, pet, 'morning', null, { user: erik, guest: false }, quiet, T(6, 40));
    db.query('INSERT INTO petcare_photos VALUES (?, ?, 0)').run(pet, 'x');
    db.query('INSERT INTO petcare_phones VALUES (?, ?, 1)').run('mobile_app_a', erik);
    const files = petcare.exportContent!(db);
    const other = house();
    for (const t of ['petcare_plans', 'petcare_items', 'petcare_given']) other.db.query(`DELETE FROM ${t}`).run();
    const people = { byName: (n: unknown) => (n === null ? null : n === 'Erik' ? 'u0' : undefined) } as unknown as RestorePeople;
    petcare.restore!(other.db, files, people, undefined as never);
    expect(petcare.exportContent!(other.db).filter((f) => f.path.endsWith('.json'))).toEqual(files.filter((f) => f.path.endsWith('.json')));
    db.close(); other.db.close();
  });

  test('the dog’s place in a picture comes back as percent of the picture', () => {
    const { scale } = letterbox(new Uint8Array(4 * 1280 * 640), 1280, 640);
    expect(scale).toBe(0.5);
    const out = new Float32Array(8400 * 85);
    const row = 6400 + 1600 + 5 * 20 + 10; // the coarse grid, cell x 10, y 5
    out[row * 85 + 4] = 0.9; out[row * 85 + 5 + 16] = 0.9;
    expect(bestDog(out, 1280, 640, scale)).toEqual({ score: 0.81, x: 50, y: 50 });
  });

  test('Today’s card: what he needs while it is time, who gave it after, and what comes next', () => {
    const { db, pet, erik } = house();
    const card = (h: number, m = 0) => careLines(state(db, T(h, m)).pets[0]!, new Date(2026, 6, 1, h, m));
    expect(card(5)).toEqual({ big: 'Rex', small: 'Breakfast and meds from 6:30 AM' });
    expect(card(6, 45).big).toBe('Hey… Rex needs his breakfast and his meds');
    expect(card(6, 45).small.replace(/\u00a0/g, ' ')).toBe('Breakfast: 1 cup · Alphazole: 3 pills · Betazole: 1 pill');
    expect(card(12)).toEqual({ big: 'Breakfast and meds not marked', small: 'Dinner and meds from 6:30 PM' });
    give(db, pet, 'morning', null, { user: erik, guest: false }, quiet, T(6, 50));
    expect(card(12).big).toBe('All done this morning');
    expect(card(12).small).toMatch(/^Erik at .* · Dinner and meds from 6:30 PM$/);
    give(db, pet, 'evening', null, { user: null, guest: true }, quiet, T(18, 40));
    expect(card(20).big).toBe('All done for today');
    db.close();
  });

  test('how long a bottle lasts', () => {
    const pred = { morning: 4, evening: null };
    expect(supplyOf(pred, 20, ['morning'], '2026-12-30', 7)).toEqual({ left: 20, days: 5, through: '2027-01-04', low: true });
    expect(supplyOf(pred, 20, [], '2026-12-30', 7).through).toBe('2027-01-03');
    expect(supplyOf(pred, 3, [], '2026-12-30', 7)).toEqual({ left: 3, days: 0, through: null, low: true });
    expect(supplyOf(pred, 0, ['morning'], '2026-12-30', 7).through).toBe('2026-12-30');
    expect(supplyOf({ morning: 2, evening: 2 }, 32, ['morning'], '2026-12-30', 7)).toEqual({ left: 32, days: 8, through: '2027-01-06', low: false });
    expect(supplyOf({ morning: 0.5, evening: 0.5 }, 1.5, ['morning', 'evening'], '2026-12-30', 1).days).toBe(1);
    expect([dayWords('2026-12-30', '2026-12-30'), dayWords('2026-12-31', '2026-12-30'), dayWords('2027-01-04', '2026-12-30'), dayWords('2027-01-20', '2026-12-30')]).toEqual(['today', 'tomorrow', 'Monday', 'Wednesday January 20']);
  });

  test('giving takes pills out, undo puts back exactly those, a bottle adds, a refill lands on To Do once', async () => {
    const { db, pet, erik } = house();
    const alpha = () => itemsOf(db, pet).find((i) => i.name === 'Alphazole')!;
    give(db, pet, 'morning', [alpha().id], { user: erik, guest: false }, quiet);
    expect(alpha().stock).toBeNull();
    restock(db, pet, alpha().id, { set: 10 }, quiet);
    const wall = async (what: string, body: unknown) => petcare.panelApi!({ db, method: 'POST', subPath: `/pets/${pet}/${what}`, ip: '127.0.0.1', body: async () => body } as never);
    await wall('undo', { slot: 'morning' });
    expect(alpha().stock).toBe(10); // that dose was given before counting began
    await wall('given', { slot: 'morning', user_id: erik });
    await wall('given', { slot: 'morning', guest: true });
    expect(alpha().stock).toBe(7);
    await wall('undo', { slot: 'morning' });
    expect(alpha().stock).toBe(10);
    restock(db, pet, alpha().id, { add: 30 }, quiet);
    expect(alpha().stock).toBe(40);
    restock(db, pet, alpha().id, { set: 2 }, quiet);
    await wall('given', { slot: 'morning', user_id: erik });
    expect(alpha().stock).toBe(0);
    await wall('undo', { slot: 'morning' });
    expect(alpha().stock).toBe(2);
    await wall('refill', { item: alpha().id });
    await wall('refill', { item: alpha().id });
    expect(db.query('SELECT text FROM todo_items').all()).toEqual([{ text: "Refill Rex's Alphazole" }]);
    expect(() => restock(db, pet, alpha().id, { add: -1 }, quiet)).toThrow();
    db.close();
  });

  test('phones hear once that a bottle is low, in the daytime', async () => {
    const { db, pet } = house();
    const box = phones(['mobile_app_eriks_iphone']);
    const alpha = itemsOf(db, pet).find((i) => i.name === 'Alphazole')!;
    restock(db, pet, alpha.id, { set: 18 }, quiet);
    await tick(db, T(5));
    expect(box.sent).toHaveLength(0);
    await tick(db, T(12));
    await tick(db, T(12, 1));
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0]).toMatchObject({ title: 'Rex’s Alphazole is running low', message: '18 pills left, enough through Monday. Time for a refill.' });
    restock(db, pet, alpha.id, { add: 90 }, quiet);
    await tick(db, T(13));
    expect(box.sent).toHaveLength(1);
    db.close();
  });

  test('birthdays today: people without their age, animals with, who it is from', () => {
    const { db, pet } = house();
    db.query("UPDATE users SET birthday = '1980-07-01' WHERE id = 'u1'").run();
    db.query("UPDATE deise_pets SET birthday = '2025-07-01' WHERE id = ?").run(pet);
    const two = birthdaysToday(db, T(12));
    expect(two.map((b) => [b.name, b.years])).toEqual([['Fionna', null], ['Rex', 1]]);
    expect(birthdayLine(two[0]!)).toBe('With love from Erik and Rex.');
    expect(birthdayLine(two[1]!)).toBe('One year old today, and still the best boy in Bethlehem.');
    expect(birthdaysToday(db, T(24 + 12))).toEqual([]);
    db.query("UPDATE deise_pets SET birthday = '2024-02-29' WHERE id = ?").run(pet);
    expect(birthdaysToday(db, Date.UTC(2027, 1, 28, 18)).map((b) => b.name)).toEqual(['Rex']);
    db.close();
  });

  test('recipes are found by name, then by what is in them', () => {
    const book = [
      { title: 'Peanut Butter Cookies', source: null, has: ['butter, softened', 'flour'] },
      { title: 'Colcannon', source: null, has: ['potatoes', 'Kerrygold butter', 'cream'] },
      { title: 'Buttermilk Bread', source: null, has: ['buttermilk'] },
      { title: 'Crème Brûlée', source: null, has: ['cream', 'sugar'] },
    ];
    const names = (typed: string) => { const f = findRecipes(book, typed); return [f.named.map((r) => r.title), f.inside.map((i) => `${i.recipe.title}: ${i.has}`)]; };
    expect(names('butter')).toEqual([['Peanut Butter Cookies', 'Buttermilk Bread'], ['Colcannon: Kerrygold butter']]);
    expect(names('potato cream')).toEqual([[], ['Colcannon: potatoes, cream']]);
    expect(names('creme')).toEqual([['Crème Brûlée'], []]);
    expect(names(' ')).toEqual([[], []]);
    expect(names('utter')).toEqual([[], []]);
  });

  test('nothing left means nothing due', () => {
    expect(leftToGive([], [], 'morning')).toEqual([]);
    expect(dueSlot({ morning: '06:30', evening: '18:30' }, [], [], 400)).toBeNull();
  });
});
