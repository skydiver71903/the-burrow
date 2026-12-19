/**
 * THE DÉISE: the phone's Music page (Erik, Dec 12: "No Spotify on the phone"). The wall's music page
 * (wall/music/WallMusic.tsx) in one column: what's on (with the scrub bar), where it plays, and Erik's
 * playlists and their songs. Same store and commands as the wall, through the phone's logged-in routes.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { DeisePlaylist, DeiseTrack } from '../api.ts';
import { Masthead } from '../ui.tsx';
import {
  deiseAsleep, deiseClock, deiseHere, deiseMusic, deisePosition, deiseSeekLocally, deiseSrc, deiseTracks,
  useDeiseMusic, useDeiseMusicSource,
} from '../wall/music/deise-music.ts';
import { useTick } from '../wall/music/DeiseMusicCard.tsx';
import { MINUS, NEXT, NOTE, PAUSE, PLAY, PLUS, PREV, REPEAT, SHUFFLE, SPEAKER, STAR } from '../wall/music/icons.tsx';
import '../deise-music-phone.css';

export function DeiseMusicPhone() {
  // Set before the store's first read (on subscribe, after this render). Never at import: the wall shares the bundle.
  useDeiseMusicSource('portal');
  const [fromMap] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('from') === 'map');
  const v = useDeiseMusic();
  const now = useTick(1000);
  const s = v.state;
  const np = s?.now ?? null;
  const here = deiseHere(s);
  const asleep = deiseAsleep(v, now);
  const on = !!(np && np.state !== 'idle' && np.title);
  const playing = np?.state === 'playing';
  const pos = deisePosition(v, now);
  const target = here?.id ?? s?.last.speaker;

  // Scrubbing: a tap or a drag along the bar; the spot is sent when the finger lifts.
  const [drag, setDrag] = useState<number | null>(null);
  const box = useRef<DOMRect | null>(null);
  const fraction = (x: number) => (box.current && box.current.width > 0 ? Math.max(0, Math.min(1, (x - box.current.left) / box.current.width)) : 0);
  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!on || !np?.duration) return;
    const el = event.currentTarget; const id = event.pointerId; const x = event.clientX;
    box.current = el.getBoundingClientRect(); el.setPointerCapture(id); setDrag(fraction(x));
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => { const x = event.clientX; if (drag !== null) setDrag(fraction(x)); };
  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    const x = event.clientX;
    if (drag === null || !np?.duration) return;
    const at = fraction(x) * np.duration;
    setDrag(null); deiseSeekLocally(at);
    void deiseMusic('seek', undefined, undefined, '', { position: at });
  };
  const pct = drag !== null ? drag * 100 : on && np?.duration ? Math.min(100, (pos / np.duration) * 100) : 0;
  const shownPos = drag !== null && np ? drag * np.duration : pos;

  // A playlist's songs, opened in place.
  const [open, setOpen] = useState<DeisePlaylist | null>(null);
  const [songs, setSongs] = useState<{ list: string; tracks: DeiseTrack[]; problem: string | null } | null>(null);
  const openList = (list: DeisePlaylist) => {
    setOpen(list); setSongs(null);
    void deiseTracks(list.id)
      .then((answer) => setSongs({ list: list.id, ...answer }))
      .catch(() => setSongs({ list: list.id, tracks: [], problem: 'The songs could not be read just now.' }));
  };
  const listRef = useRef<HTMLElement | null>(null);
  useEffect(() => { if (open) listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [open]);
  const shownSongs = songs && open && songs.list === open.id ? songs : null;

  return (
    <main className="pm-page">
      {/* THE DÉISE (Erik, Dec 18): opened from a speaker on the house map, Music leads back to the map; the
          Home Screen app has no browser Back. */}
      {fromMap ? <a className="pm-back" href="/map">‹ Back to the map</a> : null}
      <Masthead title="Music" sub="Your Spotify · the Echos" />

      <section className="pm-card pm-now" aria-label="Now playing">
        <p className="pm-label">Now playing <em>{on ? here?.label ?? np?.source ?? 'Spotify' : s?.connected === false ? 'Spotify not connected' : 'nothing yet'}</em></p>
        <div className="pm-nowrow">
          {on && np?.art ? <img className="pm-art" src={deiseSrc(np.art)!} alt="" /> : <div className="pm-art pm-art-empty">{NOTE}</div>}
          <div className="pm-words">
            <b>{on ? np!.title : 'Nothing playing'}</b>
            <span>{on ? [np!.artist, np!.playlist || np!.album].filter(Boolean).join(' · ') : s?.last.list ? `Last on: ${s.last.list.title}` : 'Pick a playlist below'}</span>
          </div>
        </div>
        <div className={`pm-seek${on && np?.duration ? '' : ' is-still'}`} role="slider" aria-label="Where in the song: tap or drag"
          aria-valuemin={0} aria-valuemax={Math.round(np?.duration ?? 0)} aria-valuenow={Math.round(shownPos)}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
          <div className="pm-bar"><i style={{ width: `${pct}%` }} /></div>
          {on && np?.duration ? <span className="pm-knob" style={{ left: `${pct}%` }} /> : null}
        </div>
        <div className="pm-times"><span>{on ? deiseClock(shownPos) : ''}</span><span>{on ? deiseClock(np!.duration) : ''}</span></div>
        {on ? (
          <div className="pm-ctl">
            <button type="button" className={`pm-btn${np?.shuffle ? ' is-on' : ''}`} aria-pressed={!!np?.shuffle} aria-label="Shuffle" disabled={v.busy} onClick={() => void deiseMusic('shuffle')}>{SHUFFLE}</button>
            <button type="button" className="pm-btn" aria-label="Back" disabled={v.busy} onClick={() => void deiseMusic('back')}>{PREV}</button>
            <button type="button" className="pm-btn pm-big" aria-label={playing ? 'Pause' : 'Play'} onClick={() => void deiseMusic('toggle')}>{playing ? PAUSE : PLAY}</button>
            <button type="button" className="pm-btn" aria-label="Next" disabled={v.busy} onClick={() => void deiseMusic('next')}>{NEXT}</button>
            <button type="button" className={`pm-btn${np?.repeat && np.repeat !== 'off' ? ' is-on' : ''}`} aria-pressed={!!np?.repeat && np.repeat !== 'off'} aria-label={`Repeat: ${np?.repeat ?? 'off'}`} disabled={v.busy} onClick={() => void deiseMusic('repeat')}>{REPEAT}{np?.repeat === 'one' ? <small className="pm-one">1</small> : null}</button>
          </div>
        ) : s?.last.list ? (
          <button type="button" className="pm-pill" disabled={v.busy || !s.connected} onClick={() => void deiseMusic('play', target, s.last.list!.id)}>{PLAY}<span>Play {s.last.list.title}</span></button>
        ) : null}
        {on ? (
          <div className="pm-vol">
            <button type="button" className="pm-btn pm-sm" aria-label="Quieter" disabled={v.busy} onClick={() => void deiseMusic('quieter')}>{MINUS}</button>
            <div className="pm-vbar" role="img" aria-label={`Volume ${Math.round((np?.volume ?? 0) * 100)}%`}><i style={{ width: `${Math.round((np?.volume ?? 0) * 100)}%` }} /></div>
            <button type="button" className="pm-btn pm-sm" aria-label="Louder" disabled={v.busy} onClick={() => void deiseMusic('louder')}>{PLUS}</button>
          </div>
        ) : null}
        {v.problem ? <p className="pm-said" role="status">{v.problem}</p> : null}
      </section>

      <section className="pm-card" aria-label="Play it on">
        <p className="pm-label">Play it on <em>tap to move the music</em></p>
        <div className="pm-speakers">
          {(s?.speakers ?? []).map((sp) => {
            const isHere = sp.state === 'here';
            const sleepy = sp.state === 'asleep' || asleep?.id === sp.id;
            return (
              <button key={sp.id} type="button" className={`pm-sp${isHere ? ' is-here' : ''}${sleepy ? ' is-asleep' : ''}${sp.state === 'offline' ? ' is-off' : ''}`}
                aria-pressed={isHere} disabled={v.busy || sp.state === 'offline'}
                onClick={() => void deiseMusic('speaker', sp.id, undefined, sleepy ? `Waking the ${sp.label.toLowerCase()} Echo…` : '')}>
                <span className="pm-spicon">{SPEAKER}{sp.group ? SPEAKER : null}</span>
                <span className="pm-sptext">
                  <b>{sp.label}</b>
                  <small>{isHere ? (playing ? 'Playing here' : 'Paused here') : sp.state === 'offline' ? 'Not answering' : sleepy ? 'Asleep · say “Alexa, play Spotify”' : sp.group ?? 'Ready'}</small>
                </span>
              </button>
            );
          })}
          {s && s.speakers.length === 0 ? <p className="pm-empty">No Echos found in Home Assistant yet.</p> : null}
        </div>
      </section>

      <section className="pm-card" aria-label="Your playlists" ref={listRef}>
        {open ? (
          <>
            <p className="pm-label">{open.title} <em>{shownSongs ? `${shownSongs.tracks.length} songs` : 'reading…'}</em></p>
            <div className="pm-songhead">
              <button type="button" className="pm-pill pm-ghost" onClick={() => setOpen(null)}>← Playlists</button>
              <button type="button" className="pm-pill" disabled={v.busy} onClick={() => void deiseMusic('play', target, open.id)}>{PLAY}<span>Play all</span></button>
            </div>
            <ol className="pm-songs">
              {(shownSongs?.tracks ?? []).map((t, i) => (
                <li key={t.id}>
                  <button type="button" className={`pm-song${on && np?.title === t.title ? ' is-on' : ''}`} disabled={v.busy}
                    onClick={() => void deiseMusic('track', target, open.id, '', { track: t.id })}>
                    <span className="pm-songno">{i + 1}</span><span className="pm-songtitle">{t.title}</span>
                  </button>
                </li>
              ))}
            </ol>
            {shownSongs?.problem ? <p className="pm-empty">{shownSongs.problem}</p> : null}
          </>
        ) : (
          <>
            <p className="pm-label">Your playlists <em>{s?.lists.some((l) => l.pinned) ? 'pinned first' : 'tap one for its songs'}</em></p>
            <div className="pm-tiles">
              {(s?.lists ?? []).map((l) => (
                <button key={l.id} type="button" className={`pm-tile${on && np?.playlist === l.title ? ' is-on' : ''}`} onClick={() => openList(l)}>
                  {l.art ? <img className="pm-tileart" src={deiseSrc(l.art)!} alt="" /> : <span className="pm-tileart pm-letter">{l.title.slice(0, 1)}</span>}
                  <span className="pm-tname">{l.pinned ? <span className="pm-star">{STAR}</span> : null}{l.title}</span>
                </button>
              ))}
            </div>
            {s?.listsProblem ? <p className="pm-empty">{s.listsProblem}</p> : null}
            {s && !s.listsProblem && s.lists.length === 0 ? <p className="pm-empty">{s.connected ? 'No playlists found on your Spotify.' : 'Spotify is not connected to the house.'}</p> : null}
          </>
        )}
      </section>
    </main>
  );
}
