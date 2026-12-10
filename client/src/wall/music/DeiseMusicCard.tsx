/**
 * THE DÉISE: the home board's music card (approved mockup, Dec 9). Erik's Spotify:
 * what's on and where, play/pause and skip, and the speaker button. A tap on the
 * cover or the words opens the music page. Quiet, it offers the last playlist again;
 * when an Echo is asleep it says what to say there.
 */
import { useEffect, useState } from 'react';
import { deiseAsleep, deiseHere, deiseMusic, deisePosition, useDeiseMusic } from './deise-music.ts';
import { NEXT, NOTE, PAUSE, PLAY, PREV, SPEAKER } from './icons.tsx';
import './wall-deise-music.css';

export function useTick(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function DeiseMusicCard({ onOpen }: { onOpen: () => void }) {
  const v = useDeiseMusic();
  const now = useTick(1000);
  const s = v.state;
  const np = s?.now ?? null;
  const here = deiseHere(s);
  const asleep = deiseAsleep(v, now);
  const lastSpeaker = s?.speakers.find((sp) => sp.id === s.last.speaker) ?? s?.speakers[0] ?? null;
  const on = np && np.state !== 'idle' && np.title;
  const where = here?.label ?? (np?.source || null);

  if (asleep) {
    return (
      <section className="wall-card wall-music dmu-card" data-wall-card="music" aria-label="Music">
        <h2 className="wall-label">Music <em>{asleep.label} · Asleep</em></h2>
        <div className="dmu-now">
          <div className="dmu-art dmu-art-empty">{SPEAKER}</div>
          <div className="dmu-words">
            <b>The {asleep.label.toLowerCase()} Echo is asleep</b>
            <span className="dmu-hint">Say <q>Alexa, play Spotify</q> there, then try again</span>
          </div>
        </div>
        <div className="dmu-row">
          <button type="button" className="dmu-pill dmu-ghost" disabled={v.busy} onClick={() => void deiseMusic('speaker', asleep.id, undefined, `Waking the ${asleep.label.toLowerCase()} Echo…`)}>Try again</button>
          <button type="button" className="dmu-spk" onClick={onOpen}>{SPEAKER}<span>{asleep.label}</span></button>
        </div>
      </section>
    );
  }

  if (!on) {
    const list = s?.last.list ?? null;
    return (
      <section className="wall-card wall-music dmu-card" data-wall-card="music" aria-label="Music">
        <h2 className="wall-label">Music <em>{s?.connected === false ? 'Spotify not connected' : `${lastSpeaker?.label ?? 'Kitchen'} · Quiet`}</em></h2>
        <button type="button" className="dmu-now dmu-open" onClick={onOpen} aria-label="Open the music page">
          <div className="dmu-art dmu-art-empty">{NOTE}</div>
          <div className="dmu-words">
            <b>Nothing playing</b>
            <span>{s ? (np?.playlist ? `Last on: ${np.playlist}` : 'Pick a playlist') : 'Asking Spotify…'}</span>
          </div>
        </button>
        <div className="dmu-row">
          {list ? (
            <button type="button" className="dmu-pill" disabled={v.busy || !s?.connected}
              onClick={() => void deiseMusic('play', lastSpeaker?.id, list.id)}>{PLAY}<span>Play {list.title}</span></button>
          ) : <button type="button" className="dmu-pill" onClick={onOpen}>{PLAY}<span>Choose music</span></button>}
          <button type="button" className="dmu-spk" onClick={onOpen}>{SPEAKER}<span>{lastSpeaker?.label ?? 'Kitchen'}</span></button>
        </div>
        {v.problem ? <p className="dmu-problem" role="status">{v.problem}</p> : null}
      </section>
    );
  }

  const pos = deisePosition(v, now);
  const pct = np.duration ? Math.min(100, (pos / np.duration) * 100) : 0;
  const playing = np.state === 'playing';
  return (
    <section className="wall-card wall-music dmu-card" data-wall-card="music" data-playing={playing ? 'true' : 'false'} aria-label="Music">
      <h2 className="wall-label">Music <em>{where ?? 'Spotify'} · {playing ? 'Playing' : 'Paused'}</em></h2>
      <button type="button" className="dmu-now dmu-open" onClick={onOpen} aria-label="Open the music page">
        {np.art ? <img className="dmu-art" src={np.art} alt="" /> : <div className="dmu-art dmu-art-empty">{NOTE}</div>}
        <div className="dmu-words">
          <b>{np.title}</b>
          <span>{np.artist}</span>
          <div className="dmu-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>
        </div>
      </button>
      <div className="dmu-row">
        <button type="button" className="dmu-btn" aria-label="Back" disabled={v.busy} onClick={() => void deiseMusic('back')}>{PREV}</button>
        <button type="button" className="dmu-btn dmu-big" aria-label={playing ? 'Pause' : 'Play'} onClick={() => void deiseMusic('toggle')}>{playing ? PAUSE : PLAY}</button>
        <button type="button" className="dmu-btn" aria-label="Next" disabled={v.busy} onClick={() => void deiseMusic('next')}>{NEXT}</button>
        <button type="button" className="dmu-spk" onClick={onOpen} aria-label={`Playing on ${where ?? 'Spotify'}: choose a speaker`}>{SPEAKER}<span>{where ?? 'Speaker'}</span></button>
      </div>
      {v.problem ? <p className="dmu-problem" role="status">{v.problem}</p> : null}
    </section>
  );
}
