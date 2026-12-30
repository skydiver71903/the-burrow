/** THE DÉISE (Dec 30): the words for the dog's meals and medicines, the same on the wall, the phones and the alerts. */
export type CareSlot = 'morning' | 'evening';
type Thing = { kind: 'food' | 'med'; name: string };

export const mealName = (slot: CareSlot): string => (slot === 'morning' ? 'breakfast' : 'dinner');

/** A meal goes by its time; a medicine by its name. */
export const thingName = (item: Thing, slot: CareSlot): string =>
  (item.kind === 'food' ? (slot === 'morning' ? 'Breakfast' : 'Dinner') : item.name);

/** "4 pills", "1 pill", "½ pill", "1½ cups". */
export function amountText(n: number, unit: string): string {
  const whole = Math.floor(n);
  const part = ({ 0.25: '¼', 0.5: '½', 0.75: '¾' } as Record<number, string>)[Math.round((n - whole) * 100) / 100];
  return `${part ? `${whole || ''}${part}` : n} ${unit}${n > 1 && !/s$/.test(unit) ? 's' : ''}`;
}

/** "Hey… Whiskey needs his dinner and his meds", or only the part still to give. */
export function heyLine(name: string, pronoun: 'he' | 'she', slot: CareSlot, left: readonly Thing[]): string {
  const his = pronoun === 'he' ? 'his' : 'her';
  const parts = [
    ...(left.some((i) => i.kind === 'food') ? [`${his} ${mealName(slot)}`] : []),
    ...(left.some((i) => i.kind === 'med') ? [`${his} meds`] : []),
  ];
  return `Hey… ${name} needs ${parts.join(' and ')}`;
}

export type CareSupply = {
  /** How many are in the bottle. */
  left: number;
  /** Whole days they last. */
  days: number;
  /** The last day (YYYY-MM-DD) every dose is covered; null when today's isn't. */
  through: string | null;
  low: boolean;
};

/**
 * How long a bottle lasts: today's doses not given yet come out first, then a full day at a time.
 * `today` is the house's day; a dose already given today has already come out of the bottle.
 */
export function supplyOf(
  item: { morning: number | null; evening: number | null }, stock: number, givenToday: readonly CareSlot[], today: string, warnDays: number,
): CareSupply {
  const slots: CareSlot[] = ['morning', 'evening'];
  const perDay = (item.morning ?? 0) + (item.evening ?? 0);
  const todays = slots.reduce((sum, s) => sum + (givenToday.includes(s) ? 0 : item[s] ?? 0), 0);
  const days = perDay > 0 ? Math.floor(stock / perDay + 1e-9) : 0;
  const later = stock - todays;
  let through: string | null = null;
  if (perDay > 0 && later >= -1e-9) {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + Math.floor(later / perDay + 1e-9));
    through = d.toISOString().slice(0, 10);
  }
  return { left: Math.round(stock * 100) / 100, days, through, low: days <= warnDays };
}

/** "Monday" within the week, else "Monday 4 January". */
export function dayWords(day: string, today: string): string {
  if (day === today) return 'today';
  const d = new Date(`${day}T12:00:00Z`);
  const away = Math.round((d.getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86_400_000);
  if (away === 1) return 'tomorrow';
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  return away < 7 ? weekday : `${weekday} ${d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}`;
}
