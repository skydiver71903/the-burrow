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
