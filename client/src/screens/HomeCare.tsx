/**
 * THE DÉISE (Dec 30): at the top of the phone's Today while the dog is waiting for his meal and medicines. A tap
 * opens his page. Gone once it's marked.
 */
import type { CareState } from '../api.ts';
import { heyLine } from '../../../shared/petcare.ts';
import { leftFor } from '../petcare/shared.ts';
import { Icon } from '../icons.tsx';
import './petcare.css';

export function HomeCare({ care, go }: { care: CareState | undefined; go: (href: string) => void }) {
  const pet = care?.pets?.find((p) => p.due);
  if (!pet?.due) return null;
  return (
    <button type="button" className="hc" onClick={() => go('/petcare')}>
      <Icon name="paw" /><span>{heyLine(pet.name, pet.pronoun, pet.due, leftFor(pet, pet.due))}</span>
    </button>
  );
}
