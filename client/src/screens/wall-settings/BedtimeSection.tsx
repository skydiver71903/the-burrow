/**
 * THE DÉISE (Jan 1): Wall settings → Bedtime. What the wall shows once the house is put to bed (the night sky or the
 * night clock), when the Bedtime card starts, and the Nest's night temperature. It saves as you tap.
 */
import { useEffect, useState, type ReactElement } from 'react';
import { api, type BedtimeSettings } from '../../api.ts';
import type { WallSettingsSectionProps } from './sections.ts';
import { timeWords } from '../../bedtime/Goodnight.tsx';
import './bedtime-section.css';

export const READY = true;
const step = (hhmm: string, by: number) => {
  const m = ((Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) + by) % 1440 + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export function BedtimeSection(_props: WallSettingsSectionProps): ReactElement {
  const [s, setS] = useState<BedtimeSettings | null>(null);
  const [said, setSaid] = useState('');
  useEffect(() => { api.bedtime().then((b) => setS(b.settings)).catch(() => setSaid('Bedtime did not load.')); }, []);
  const save = async (change: Partial<BedtimeSettings>, words: string) => {
    try { setS(await api.bedtimeSettings(change)); setSaid(words); } catch (e) { setSaid(e instanceof Error ? e.message : 'That did not save.'); }
  };
  if (!s) return <section className="bts"><p>{said || 'Loading…'}</p></section>;
  return (
    <section className="bts" aria-labelledby="bts-h">
      <h2 id="bts-h">Bedtime</h2>
      <p role="status" className="bts-said">{said}</p>
      <h3>At night, the wall shows</h3>
      <div className="bts-pick" role="group" aria-label="At night, the wall shows">
        <button type="button" aria-pressed={s.view === 'sky'} onClick={() => void save({ view: 'sky' }, 'The night sky it is.')}><b>Night sky</b><span>tonight's moon and stars</span></button>
        <button type="button" aria-pressed={s.view === 'clock'} onClick={() => void save({ view: 'clock' }, 'The night clock it is.')}><b>Night clock</b><span>a dim amber clock</span></button>
      </div>
      <h3>The Bedtime card starts at</h3>
      <div className="bts-step">
        <button type="button" onClick={() => void save({ start: step(s.start, -15) }, 'Saved.')}>Earlier</button>
        <b>{timeWords(s.start)}</b>
        <button type="button" onClick={() => void save({ start: step(s.start, 15) }, 'Saved.')}>Later</button>
      </div>
      <p className="bts-note">It goes at {timeWords(s.end)}, when To Do comes back.</p>
      <h3>The Nest at night</h3>
      <div className="bts-step">
        <button type="button" onClick={() => void save({ night_temp: s.night_temp - 1 }, 'Saved.')} disabled={s.night_temp <= 55}>Cooler</button>
        <b>{s.night_temp}°</b>
        <button type="button" onClick={() => void save({ night_temp: s.night_temp + 1 }, 'Saved.')} disabled={s.night_temp >= 80}>Warmer</button>
      </div>
    </section>
  );
}
