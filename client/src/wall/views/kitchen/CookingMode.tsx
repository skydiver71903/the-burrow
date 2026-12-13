/**
 * THE DÉISE: cooking mode (approved mockup "KITCHEN · Cooking mode", Erik 2026-12-04). One big step
 * at a time, readable across the kitchen; the ingredients to tick off as they go in; a timer from any
 * step that names a time, kept running and shown in the wall's header if cooking mode is left; Back and
 * Next; and the wall never goes home or to the newspaper by itself until Done cooking.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Recipe } from '../../../api.ts';
import { durationWords, kitchenTimers, setCooking, startKitchenTimer, stepSeconds, stopKitchenTimer, subscribeKitchenTimers, timerWords } from './timers.ts';

export function CookingMode({ recipe, onDone }: { recipe: Recipe; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [added, setAdded] = useState<ReadonlySet<number>>(new Set());
  const timers = useSyncExternalStore(subscribeKitchenTimers, kitchenTimers, kitchenTimers);
  const [, setTick] = useState(0);
  useEffect(() => {
    setCooking(true);
    const timer = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => { setCooking(false); window.clearInterval(timer); };
  }, []);

  // A card written with only its ingredients (Erik, Dec 13: every recipe gets Cook this) cooks as one page:
  // the ingredients to tick off, and the card's notes.
  const bare = recipe.steps.length === 0;
  const steps = bare ? ['This card lists only the ingredients. Tick each one off on the left as it goes in.'] : recipe.steps;
  const total = steps.length;
  const words = steps[step] ?? '';
  const seconds = bare ? null : stepSeconds(words);
  const label = `${recipe.title} · step ${step + 1}`;
  const running = timers.find((t) => t.label === label);
  const now = Date.now();
  const toggle = (index: number) => {
    const next = new Set(added);
    if (next.has(index)) next.delete(index); else next.add(index);
    setAdded(next);
  };

  return (
    <div className="wall-cook">
      <header className="wall-cook-bar">
        <button type="button" className="wall-cook-done" onClick={onDone}>✕ Done cooking</button>
        <div className="wall-cook-name">
          <h1>{recipe.title}</h1>
          <p>Cooking mode · the screen stays on until you tap Done</p>
        </div>
        <div className="wall-cook-timers" aria-label="Timers">
          {timers.map((t) => (
            <button key={t.id} type="button" className={`wall-cook-timer${t.rang ? ' is-done' : ''}`} onClick={() => stopKitchenTimer(t.id)} aria-label={`${t.label}: ${timerWords(t, now)}. Tap to stop it`}>
              <b>{timerWords(t, now)}</b><small>{t.label.replace(`${recipe.title} · `, '')}</small>
            </button>
          ))}
        </div>
      </header>
      <main className="wall-cook-main">
        <aside className="wall-cook-ing" aria-label="Ingredients">
          <div className="wall-cook-k"><span>Ingredients</span><em>tap when added</em></div>
          <div className="wall-cook-list">
            {recipe.ingredients.map((i, n) => (
              <button key={n} type="button" className={`wall-cook-li${added.has(n) ? ' is-added' : ''}`} aria-pressed={added.has(n)} onClick={() => toggle(n)}>
                <span className="wall-cook-box" aria-hidden="true">{added.has(n) ? '✓' : ''}</span>
                <span><b>{i.qty}</b> {i.item}</span>
              </button>
            ))}
          </div>
          <div className="wall-cook-foot">{[recipe.serves ? `Makes ${recipe.serves}` : null, recipe.source ? `from ${recipe.source}` : null].filter(Boolean).join(' · ')}</div>
        </aside>
        <section className="wall-cook-step" aria-live="polite">
          <div className="wall-cook-count">
            <span>{bare ? 'Ingredients only' : `Step ${step + 1} of ${total}`}</span>
            <div className="wall-cook-dots" aria-hidden="true">{steps.map((_, n) => <i key={n} className={n < step ? 'is-done' : n === step ? 'is-on' : ''} />)}</div>
          </div>
          <div className="wall-cook-card">
            <p>{words}</p>
            {step === total - 1 && recipe.notes ? <div className="wall-cook-note">{recipe.notes}</div> : null}
          </div>
          <div className="wall-cook-nav">
            <button type="button" className="wall-cook-back" disabled={step === 0} onClick={() => setStep(step - 1)}>‹ Back</button>
            {seconds ? (
              running
                ? <button type="button" className="wall-cook-time is-running" onClick={() => stopKitchenTimer(running.id)}><span>⏱ {timerWords(running, now)} left</span><small>tap to stop it</small></button>
                : <button type="button" className="wall-cook-time" onClick={() => startKitchenTimer(label, seconds)}><span>⏱ Start a {durationWords(seconds)} timer</span><small>this step says {durationWords(seconds)}</small></button>
            ) : <span className="wall-cook-time is-none" />}
            {step < total - 1
              ? <button type="button" className="wall-cook-next" onClick={() => setStep(step + 1)}>Next ›</button>
              : <button type="button" className="wall-cook-next" onClick={onDone}>Finished ✓</button>}
          </div>
        </section>
      </main>
    </div>
  );
}
