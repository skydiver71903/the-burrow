/**
 * THE DÉISE (Erik, Jan 1: "it can take over the to do section… and can just come back at 6am"): from 10 PM the wall's
 * To Do card is Bedtime: how many candles are lit, what stays on, and one button. Once the house is put to bed it
 * says so, until 6 AM brings To Do back.
 */
import { useCallback, useState, type ReactElement } from 'react';
import { api, type BedtimeRead, type BedtimeResult } from '../api.ts';
import { Goodnight, timeWords } from './Goodnight.tsx';
import { Moon } from './Moon.tsx';
import { nightNow } from './NightView.tsx';
import { clock, litWords, planWords, refreshBedtime, setBedtime } from './store.ts';
import './bedtime.css';

export const readWallBedtime = () => api.panelBedtime();

export function BedtimeCard({ state }: { state: BedtimeRead }): ReactElement {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [result, setResult] = useState<BedtimeResult | null>(null);
  const close = useCallback(() => { setResult(null); nightNow(); }, []);
  const go = async () => {
    setBusy(true); setProblem('');
    try {
      const done = await api.panelPutHouseToBed();
      setResult(done);
      setBedtime({ ...done.state, tomorrow: done.tomorrow });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The house did not answer. Try again.');
      void refreshBedtime(readWallBedtime);
    } finally { setBusy(false); }
  };
  return (
    <section className={`wall-card wall-todo wall-bed${state.done ? ' is-asleep' : ''}`} data-wall-card="tasks" aria-label="Bedtime">
      {state.done ? (
        <div className="wall-bed-asleep">
          <span className="wall-bed-bigmoon" aria-hidden="true"><Moon /></span>
          <b>The house is asleep</b>
          <i>Put to bed {state.done.by === 'the wall' ? '' : `by ${state.done.by} `}at {clock(state.done.at)} · To Do back at {timeWords(state.settings.end)}</i>
        </div>
      ) : (
        <>
          <h2 className="wall-bed-label"><Moon />Bedtime</h2>
          <p className="wall-bed-lit">{litWords(state.lit.length)}</p>
          <p className="wall-bed-plan">{planWords(state)}</p>
          {problem ? <p className="wall-bed-problem" role="alert">{problem}</p> : null}
          <button type="button" className="wall-bed-go" disabled={busy} onClick={() => void go()}>{busy ? 'Putting it to bed…' : 'Put the house to bed'}</button>
        </>
      )}
      {result ? <Goodnight result={result} surface="wall" onClose={close} /> : null}
    </section>
  );
}
