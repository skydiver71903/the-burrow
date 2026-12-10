/**
 * THE DÉISE: the wall's music page (approved mockup, Dec 9), a view with no door,
 * opened from the home board's music card. Left: what's on, with skip, shuffle,
 * repeat and volume. Middle: the Echos and the Alexa groups; a tap moves the music
 * there (an asleep Echo is woken first, or the page says what to say). Right:
 * Erik's Spotify playlists, the pinned ones first; a tap plays it on the speaker
 * playing now (or the last one chosen).
 */
import { WallDoorIcon } from '../views/WallViewBar.tsx';
import { deiseAsleep, deiseClock, deiseHere, deiseMusic, deisePosition, useDeiseMusic } from './deise-music.ts';
import { useTick } from './DeiseMusicCard.tsx';
import { MINUS, NEXT, NOTE, PAUSE, PLAY, PLUS, PREV, REPEAT, SHUFFLE, SPEAKER, STAR } from './icons.tsx';
import './wall-deise-music.css';

export function WallMusic({ onHome }: { onHome: () => void }) {
  const v = useDeiseMusic();
  const now = useTick(1000);
  const s = v.state;
  const np = s?.now ?? null;
  const here = deiseHere(s);
  const asleep = deiseAsleep(v, now);
  const on = !!(np && np.state !== 'idle' && np.title);
  const playing = np?.state === 'playing';
  const pos = deisePosition(v, now);
  const pct = np?.duration ? Math.min(100, (pos / np.duration) * 100) : 0;
  const target = here?.id ?? s?.last.speaker;
  return (
    <div className="dmu-page">
      <header className="wall-view-bar">
        <button type="button" className="wall-home-btn" data-wall-home="" aria-label="Home: back to the board" onClick={onHome}>
          <WallDoorIcon door="home" />
          <span>HOME</span>
        </button>
        <div className="wall-view-name">
          <span className="dmu-title-icon">{NOTE}</span>
          <div>
            <h1>MUSIC</h1>
            <p>your spotify · the echos</p>
          </div>
        </div>
      </header>
      <div className="dmu-body">
        <section className="dmu-panel dmu-nowp" aria-label="Now playing">
          <p className="wall-label">Now playing <em>{on ? here?.label ?? np?.source ?? 'Spotify' : 'nothing yet'}</em></p>
          {on && np?.art ? <img className="dmu-art dmu-art-big" src={np.art} alt="" /> : <div className="dmu-art dmu-art-big dmu-art-empty">{NOTE}</div>}
          <b className="dmu-pt">{on ? np!.title : 'Nothing playing'}</b>
          <span className="dmu-pa">{on ? [np!.artist, np!.playlist || np!.album].filter(Boolean).join(' · ') : 'Pick a playlist on the right'}</span>
          <div className="dmu-bar dmu-bar-big" aria-hidden="true"><i style={{ width: `${on ? pct : 0}%` }} /></div>
          <div className="dmu-times"><span>{on ? deiseClock(pos) : ''}</span><span>{on ? deiseClock(np!.duration) : ''}</span></div>
          <div className="dmu-ctl">
            <button type="button" className={`dmu-btn${np?.shuffle ? ' is-on' : ''}`} aria-pressed={!!np?.shuffle} aria-label="Shuffle" disabled={!on || v.busy} onClick={() => void deiseMusic('shuffle')}>{SHUFFLE}</button>
            <button type="button" className="dmu-btn" aria-label="Back" disabled={!on || v.busy} onClick={() => void deiseMusic('back')}>{PREV}</button>
            <button type="button" className="dmu-btn dmu-big dmu-huge" aria-label={playing ? 'Pause' : 'Play'} disabled={!on} onClick={() => void deiseMusic('toggle')}>{playing ? PAUSE : PLAY}</button>
            <button type="button" className="dmu-btn" aria-label="Next" disabled={!on || v.busy} onClick={() => void deiseMusic('next')}>{NEXT}</button>
            <button type="button" className={`dmu-btn${np?.repeat && np.repeat !== 'off' ? ' is-on' : ''}`} aria-pressed={!!np?.repeat && np.repeat !== 'off'} aria-label={`Repeat: ${np?.repeat ?? 'off'}`} disabled={!on || v.busy} onClick={() => void deiseMusic('repeat')}>{REPEAT}{np?.repeat === 'one' ? <small className="dmu-one">1</small> : null}</button>
          </div>
          <div className="dmu-vol">
            <button type="button" className="dmu-btn" aria-label="Quieter" disabled={!on || v.busy} onClick={() => void deiseMusic('quieter')}>{MINUS}</button>
            <div className="dmu-vbar" aria-label={`Volume ${Math.round((np?.volume ?? 0) * 100)}%`} role="img"><i style={{ width: `${Math.round((np?.volume ?? 0) * 100)}%` }} /></div>
            <button type="button" className="dmu-btn" aria-label="Louder" disabled={!on || v.busy} onClick={() => void deiseMusic('louder')}>{PLUS}</button>
          </div>
        </section>

        <section className="dmu-panel dmu-sp" aria-label="Play it on">
          <p className="wall-label">Play it on <em>tap to move the music</em></p>
          {(s?.speakers ?? []).map((sp) => {
            const isHere = sp.state === 'here';
            const sleepy = sp.state === 'asleep' || asleep?.id === sp.id;
            return (
              <button key={sp.id} type="button" className={`dmu-sprow${isHere ? ' is-here' : ''}${sleepy ? ' is-asleep' : ''}${sp.state === 'offline' ? ' is-off' : ''}`}
                aria-pressed={isHere} disabled={v.busy || sp.state === 'offline'} onClick={() => void deiseMusic('speaker', sp.id, undefined, sleepy ? `Waking the ${sp.label.toLowerCase()} Echo…` : '')}>
                <span className="dmu-spicon">{SPEAKER}{sp.group ? SPEAKER : null}</span>
                <span className="dmu-sptext">
                  <b>{sp.label}</b>
                  <small>{isHere ? `${playing ? 'Playing' : 'Paused'}${np?.artist ? ` · ${np.artist}` : ''}`
                    : sp.state === 'offline' ? 'Not answering · check it’s plugged in'
                    : sleepy ? 'Asleep · say “Alexa, play Spotify” there'
                    : sp.group ?? 'Ready'}</small>
                </span>
                {isHere ? <span className="dmu-here">here now</span> : null}
              </button>
            );
          })}
          {s && s.speakers.length === 0 ? <p className="dmu-empty">No Echos found in Home Assistant yet.</p> : null}
        </section>

        <section className="dmu-panel dmu-pl" aria-label="Your playlists">
          <p className="wall-label">Your playlists <em>{s?.lists.some((l) => l.pinned) ? <><span className="dmu-star">{STAR}</span> pinned first</> : 'from Spotify'}</em></p>
          <div className="dmu-tiles">
            {(s?.lists ?? []).slice(0, 9).map((l) => (
              <button key={l.id} type="button" className={`dmu-tile${np?.playlist === l.title && on ? ' is-on' : ''}`} disabled={v.busy}
                onClick={() => void deiseMusic('play', target, l.id)}>
                {l.art ? <img className="dmu-art dmu-art-tile" src={l.art} alt="" /> : <span className="dmu-art dmu-art-tile dmu-art-letter">{l.title.slice(0, 1)}</span>}
                <span className="dmu-tname">{l.pinned ? <span className="dmu-star">{STAR}</span> : null}{l.title}</span>
              </button>
            ))}
          </div>
          {s?.listsProblem ? <p className="dmu-empty">{s.listsProblem}</p> : null}
          {s && !s.listsProblem && s.lists.length === 0 ? <p className="dmu-empty">{s.connected ? 'No playlists found on your Spotify.' : 'Spotify is not connected to the house.'}</p> : null}
        </section>
      </div>
      {v.problem ? <p className="dmu-toast" role="status">{v.problem}</p> : null}
    </div>
  );
}
