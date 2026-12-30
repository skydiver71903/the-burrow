/**
 * THE DÉISE (Erik, 2026-12-30): the reminders. "an alert starting at 630 going heyy… remember to do this", on the
 * phones too. The wall reads what is due from the panel; this file sends the phones theirs, through the Home
 * Assistant app (notify.mobile_app_*), with two buttons: "I gave him these" and "In 10 minutes".
 *
 * Each time gets one alert at its start and one more half an hour later if nobody has marked it; putting it off asks
 * again in ten minutes, on the wall and every phone. Once it is marked anywhere, the alert goes from every phone.
 * When a guest marks it, the family's phones get a quiet word instead, since they are likely out. The buttons carry
 * a one-day code, so an old alert does nothing.
 */
import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { sharedHomeAssistant } from '../../ha.ts';
import { notFound } from '../../lib/http.ts';
import { amountText, dayWords, heyLine, mealName, thingName } from '../../../shared/petcare.ts';
import { dayOf, tz } from '../calendar/time.ts';
import { dueSlot, give, givenOn, itemsOf, leftToGive, minuteOf, people, plans, SLOTS, withSupply, type CareAudit, type Slot } from './index.ts';

const TICK_MS = 15_000;
export const SNOOZE_MS = 10 * 60_000;
export const AGAIN_MS = 30 * 60_000;
const PHONE_ACTOR = { kind: 'agent', id: 'phone-alert', name: 'Phone alert', scopes: [] } as const satisfies Actor;

/** What the alerts need of Home Assistant (a stand-in in the tests). */
export type PhoneDoor = {
  deisePhones: () => Promise<string[]>;
  deiseNotify: (phone: string, payload: { title?: string; message: string; data?: Record<string, unknown> }) => Promise<void>;
  onPhoneAction: (listener: (action: string) => void) => void;
};
let door: () => Promise<PhoneDoor | undefined> = () => sharedHomeAssistant().catch(() => undefined);
/** Tests only. */
export function usePhoneDoor(next: (() => Promise<PhoneDoor | undefined>) | null): void {
  door = next ?? (() => sharedHomeAssistant().catch(() => undefined));
}

type AlertRow = { sent: number; next_at: number | null; snoozed_until: number | null };
const row = (db: DB, pet: string, day: string, slot: Slot) =>
  db.query<AlertRow, [string, string, string]>('SELECT sent, next_at, snoozed_until FROM petcare_alerts WHERE pet_id = ? AND day = ? AND slot = ?').get(pet, day, slot);

export function snoozedUntil(db: DB, pet: string, day: string, slot: Slot, at: number): string | null {
  const until = row(db, pet, day, slot)?.snoozed_until;
  return until && until > at ? new Date(until).toISOString() : null;
}

export function snooze(db: DB, pet: string, slot: Slot, record: CareAudit, at = Date.now()): void {
  db.transaction(() => {
    db.query(`INSERT INTO petcare_alerts (pet_id, day, slot, sent, next_at, snoozed_until) VALUES (?, ?, ?, 0, ?, ?)
              ON CONFLICT(pet_id, day, slot) DO UPDATE SET next_at = excluded.next_at, snoozed_until = excluded.snoozed_until`)
      .run(pet, dayOf(at, tz()), slot, at + SNOOZE_MS, at + SNOOZE_MS);
    record('petcare.snooze', pet, { slot });
  }).immediate();
}

// ── the phones ───────────────────────────────────────────────────────────────

export type CarePhone = { phone: string; label: string; user_id: string | null; alerts: boolean };

/** Whose phone it is, by its name in Home Assistant ("mobile_app_fionnas_iphone"), until someone says. */
export function guessOwner(phone: string, family: readonly { id: string; name: string }[]): string | null {
  // "iPhone 15 Pro Max" is a kind of phone, not Max's.
  const parts = phone.replace(/^(mobile_app_|notify\.)/, '').replace(/pro_?max/g, 'pro').split('_');
  return family.find((p) => {
    const name = p.name.toLowerCase().split(' ')[0]!.normalize('NFD').replace(/[^a-z]/g, '');
    return name && parts.some((part) => part === name || part === `${name}s`);
  })?.id ?? null;
}

const label = (phone: string) => phone.replace(/^(mobile_app_|notify\.)/, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** The last list Home Assistant gave, so a moment without it doesn't lose a phone. */
let seen: string[] = [];
export async function phoneList(db: DB): Promise<CarePhone[]> {
  const ha = await door();
  if (ha) seen = await ha.deisePhones().catch(() => seen);
  const family = people(db);
  const set = new Map(db.query<{ phone: string; user_id: string | null; alerts: number }, []>('SELECT phone, user_id, alerts FROM petcare_phones').all().map((p) => [p.phone, p]));
  return seen.map((phone) => {
    const s = set.get(phone);
    return { phone, label: label(phone), user_id: s ? s.user_id : guessOwner(phone, family), alerts: s ? !!s.alerts : true };
  });
}

export function setPhone(db: DB, phone: string, user: string | null, alerts: boolean): void {
  if (!/^(mobile_app_|notify\.)[a-z0-9_]{1,80}$/.test(phone) || !seen.includes(phone)) throw notFound('that phone is not in Home Assistant');
  db.query('INSERT INTO petcare_phones (phone, user_id, alerts) VALUES (?, ?, ?) ON CONFLICT(phone) DO UPDATE SET user_id = excluded.user_id, alerts = excluded.alerts')
    .run(phone, user, alerts ? 1 : 0);
}

/** A phone with only Home Assistant's newer, plain notifications: words, no buttons, and nothing to take back. */
const isPlain = (phone: string) => phone.startsWith('notify.');

const tagOf = (pet: string, slot: Slot) => `deise-care-${pet}-${slot}`;

function button(db: DB, phone: string, pet: string, day: string, slot: Slot): string {
  const code = crypto.randomUUID().replace(/-/g, '').toUpperCase();
  db.query('DELETE FROM petcare_buttons WHERE day < ?').run(day);
  db.query('INSERT INTO petcare_buttons (code, phone, pet_id, day, slot) VALUES (?, ?, ?, ?, ?)').run(code, phone, pet, day, slot);
  return code;
}

/** Sends to every phone that wants alerts; how many took it. */
async function toPhones(db: DB, payload: (phone: string) => { title?: string; message: string; data: Record<string, unknown> }, to: (phone: string) => boolean = () => true): Promise<{ asked: number; took: number }> {
  const ha = await door();
  if (!ha) return { asked: 0, took: 0 };
  const phones = (await phoneList(db)).filter((p) => p.alerts && to(p.phone));
  const results = await Promise.allSettled(phones.map((p) => ha.deiseNotify(p.phone, payload(p.phone))));
  for (const [i, r] of results.entries()) if (r.status === 'rejected') console.log(`Phones · ${phones[i]!.label}: ${r.reason instanceof Error ? r.reason.message : r.reason}`);
  return { asked: phones.length, took: results.filter((r) => r.status === 'fulfilled').length };
}

let busy = false;
/** One look at the clock: send what is due, on the wall's own idea of due. */
export async function tick(db: DB, at = Date.now()): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const day = dayOf(at, tz());
    db.query('DELETE FROM petcare_alerts WHERE day < ?').run(day);
    for (const plan of plans(db)) {
      if (!plan.alerts) continue;
      const items = itemsOf(db, plan.id);
      const given = givenOn(db, plan.id, day);
      await tellLow(db, plan, withSupply(items, given, day, plan.warn_days), day, minuteOf(at));
      const slot = dueSlot(plan, items, given, minuteOf(at));
      if (!slot) continue;
      const was = row(db, plan.id, day, slot);
      if (was && (was.next_at === null || was.next_at > at)) continue;
      const left = leftToGive(items, given, slot);
      const { asked, took } = await toPhones(db, (phone) => {
        const code = button(db, phone, plan.id, day, slot);
        return {
          title: heyLine(plan.name, plan.pronoun, slot, left),
          message: left.map((i) => `${thingName(i, slot)}: ${amountText(i[slot]!, i.unit)}`).join('\n') + (isPlain(phone) ? '\nOpen The Déise to mark it done.' : ''),
          data: {
            tag: tagOf(plan.id, slot),
            ...(plan.home_url ? { url: `${plan.home_url}/petcare`, clickAction: `${plan.home_url}/petcare` } : {}),
            push: { 'interruption-level': 'time-sensitive' },
            actions: [
              { action: `DEISE_CARE_GIVEN_${code}`, title: `I gave ${plan.pronoun === 'he' ? 'him' : 'her'} these` },
              { action: `DEISE_CARE_LATER_${code}`, title: 'In 10 minutes' },
            ],
          },
        };
      });
      // Every phone refused: try again on the next look rather than let the reminder go missing.
      if (asked > 0 && took === 0) continue;
      const sent = (was?.sent ?? 0) + 1;
      db.query(`INSERT INTO petcare_alerts (pet_id, day, slot, sent, next_at) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(pet_id, day, slot) DO UPDATE SET sent = excluded.sent, next_at = excluded.next_at, snoozed_until = NULL`)
        .run(plan.id, day, slot, sent, sent === 1 ? at + AGAIN_MS : null);
      // Marked while it was on its way: take it straight back.
      if (!leftToGive(items, givenOn(db, plan.id, day), slot).length) await clear(db, plan.id, slot);
    }
  } finally { busy = false; }
}

/** Once per bottle, in the daytime: a medicine is down to its last week. */
async function tellLow(db: DB, plan: { id: string; name: string; home_url: string | null }, items: ReturnType<typeof withSupply>, day: string, minute: number): Promise<void> {
  if (minute < 9 * 60 || minute >= 20 * 60) return;
  for (const i of items) {
    if (!i.supply?.low || db.query('SELECT 1 FROM petcare_items WHERE id = ? AND low_told IS NOT NULL').get(i.id)) continue;
    const { asked, took } = await toPhones(db, () => ({
      title: `${plan.name}’s ${i.name} is running low`,
      message: `${amountText(i.supply!.left, i.unit)} left${i.supply!.through ? `, enough through ${dayWords(i.supply!.through, day)}` : ', not enough for today'}. Time for a refill.`,
      data: { tag: `deise-care-low-${i.id}`, ...(plan.home_url ? { url: `${plan.home_url}/petcare`, clickAction: `${plan.home_url}/petcare` } : {}) },
    }));
    if (asked > 0 && took === 0) continue;
    if (asked > 0) db.query('UPDATE petcare_items SET low_told = ? WHERE id = ?').run(day, i.id);
  }
}

async function clear(db: DB, pet: string, slot: Slot): Promise<void> {
  await toPhones(db, () => ({ message: 'clear_notification', data: { tag: tagOf(pet, slot) } }), (phone) => !isPlain(phone));
}

/** After something was marked: a finished time's alert goes from every phone, and a guest's gets a word. */
export async function settled(db: DB, guest?: { petId: string; slot: Slot }, at = Date.now()): Promise<void> {
  const day = dayOf(at, tz());
  for (const plan of plans(db)) {
    const items = itemsOf(db, plan.id);
    const given = givenOn(db, plan.id, day);
    for (const slot of SLOTS) {
      if (leftToGive(items, given, slot).length) continue;
      if (row(db, plan.id, day, slot)?.sent) {
        await clear(db, plan.id, slot);
        db.query('UPDATE petcare_alerts SET sent = 0, next_at = NULL, snoozed_until = NULL WHERE pet_id = ? AND day = ? AND slot = ?').run(plan.id, day, slot);
      }
    }
    if (guest?.petId === plan.id) {
      const left = leftToGive(items, given, guest.slot);
      const time = new Date(at).toLocaleTimeString('en-US', { timeZone: tz(), hour: 'numeric', minute: '2-digit' });
      await toPhones(db, () => ({
        title: left.length ? `A guest gave ${plan.name} some of ${plan.pronoun === 'he' ? 'his' : 'her'} things` : `${plan.name} is looked after`,
        message: left.length ? `Still to give: ${left.map((i) => (i.kind === 'food' ? mealName(guest.slot) : i.name)).join(', ')}.`
          : `A guest gave ${plan.pronoun === 'he' ? 'him his' : 'her her'} ${mealName(guest.slot)} and meds at ${time}.`,
        data: { tag: `deise-care-guest-${plan.id}`, push: { 'interruption-level': 'passive' } },
      }));
    }
  }
}

let started = false;
/** From a write: settle the phones without making the tap wait. Only the running house has phones to settle. */
export function kickAlerts(db: DB, guest?: { petId: string; slot: Slot }): void {
  if (started) void settled(db, guest).catch((error) => console.log(`Phones · ${error instanceof Error ? error.message : error}`));
}

/** A button on somebody's alert. */
export function pressed(db: DB, action: string, at = Date.now()): boolean {
  const match = /^DEISE_CARE_(GIVEN|LATER)_([0-9A-F]{32})$/.exec(action.toUpperCase());
  if (!match) return false;
  const b = db.query<{ phone: string; pet_id: string; day: string; slot: Slot }, [string]>('SELECT phone, pet_id, day, slot FROM petcare_buttons WHERE code = ?').get(match[2]!);
  if (!b || b.day !== dayOf(at, tz()) || !plans(db).some((p) => p.id === b.pet_id)) return false;
  const record: CareAudit = (name, id, meta) => audit(db, PHONE_ACTOR, name, id, { ...meta, phone: b.phone });
  if (match[1] === 'LATER') { snooze(db, b.pet_id, b.slot, record, at); return true; }
  const set = db.query<{ user_id: string | null }, [string]>('SELECT user_id FROM petcare_phones WHERE phone = ?').get(b.phone);
  give(db, b.pet_id, b.slot, null, { user: set ? set.user_id : guessOwner(b.phone, people(db)), guest: false }, record, at);
  return true;
}

export function startAlerts(db: DB): void {
  if (started) return;
  started = true;
  const look = () => void tick(db).catch((error) => console.log(`Phones · reminder not sent: ${error instanceof Error ? error.message : error}`));
  void door().then((ha) => ha?.onPhoneAction((action) => { try { pressed(db, action); } catch (error) { console.log(`Phones · button: ${error instanceof Error ? error.message : error}`); } }));
  setInterval(look, TICK_MS).unref?.();
  look();
}
