/**
 * THE DÉISE (Erik, Jan 1: "Should happen in my phone too. I don't need a notification. Just something on the phone
 * where I can tap the same thing"): from 10 PM, a card on Today above The House. One tap puts the house to bed,
 * the same as the wall's; then it's gone for the night, here and on the wall.
 */
import { useCallback, useState, type ReactElement } from 'react';
import { api, type BedtimeResult } from '../api.ts';
import { Goodnight } from './Goodnight.tsx';
import { Moon } from './Moon.tsx';
import { litWords, planWords, refreshBedtime, setBedtime, useBedtime } from './store.ts';
import './bedtime.css';

const readPhoneBedtime = () => api.bedtime();

export function HomeBedtime(): ReactElement | null {
  const state = useBedtime(readPhoneBedtime);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [result, setResult] = useState<BedtimeResult | null>(null);
  const close = useCallback(() => setResult(null), []);
  if (result) return <Goodnight result={result} surface="phone" onClose={close} />;
  if (!state?.window || state.done) return null;
  const go = async () => {
    setBusy(true); setProblem('');
    try {
      const done = await api.putHouseToBed();
      setBedtime({ ...done.state, tomorrow: done.tomorrow });
      setResult(done);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The house did not answer.');
      void refreshBedtime(readPhoneBedtime);
    } finally { setBusy(false); }
  };
  return (
    <button type="button" className="hb" disabled={busy} onClick={() => void go()} data-bedtime="offer">
      <Moon />
      <span className="hb-words">
        <span className="hb-k">Bedtime</span>
        <span className="hb-big">{busy ? 'Putting the house to bed…' : 'Put the house to bed'}</span>
        <span className="hb-line">{problem || [litWords(state.lit.length), planWords(state)].filter(Boolean).join(' · ')}</span>
      </span>
    </button>
  );
}
