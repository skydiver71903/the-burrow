import { useSyncExternalStore } from 'react';
import { kitchenTimers, stopKitchenTimer, subscribeKitchenTimers, timerWords } from './timers.ts';

/**
 * THE DÉISE: the kitchen's cooking timers in the wall's header, beside the date, while any runs
 * (timers.ts). Each is a button: a tap stops it. A rung one says "done" for two minutes.
 */
export function KitchenTimerPills() {
  const timers = useSyncExternalStore(subscribeKitchenTimers, kitchenTimers, kitchenTimers);
  if (timers.length === 0) return null;
  const now = Date.now();
  return (
    <div className="wall-ktimers" aria-label="Cooking timers">
      {timers.slice(0, 2).map((t) => (
        <button key={t.id} type="button" className={`wall-ktimer${t.rang ? ' is-done' : ''}`} onClick={() => stopKitchenTimer(t.id)} aria-label={`${t.label}: ${timerWords(t, now)}. Tap to stop it`}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l3 2M9 2h6" /></svg>
          <span><b>{timerWords(t, now)}</b><small>{t.label.split(' · ')[0]}</small></span>
        </button>
      ))}
    </div>
  );
}
