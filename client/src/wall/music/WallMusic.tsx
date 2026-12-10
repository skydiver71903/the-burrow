/**
 * THE DÉISE: the wall's music page (approved mockup, Dec 9), a view with no door,
 * opened from the home board's music card. Left: what's on, with skip, shuffle,
 * repeat and volume. Middle: the Echos and the Alexa groups; a tap moves the music
 * there (an asleep Echo is woken first, or the page says what to say). Right:
 * Erik's Spotify playlists, the pinned ones first; a tap plays it on the speaker
 * playing now (or the last one chosen).
 */
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { api, type DeisePlaylist, type DeiseTrack } from '../../api.ts';
import { WallDoorIcon } from '../views/WallViewBar.tsx';
import { deiseAsleep, deiseClock, deiseHere, deiseMusic, deisePosition, deiseSeekLocally, useDeiseMusic } from './deise-music.ts';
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

  // Scrubbing: a tap or a drag along the bar; the spot is sent when the finger lifts.
  const [drag, setDrag] = useState<number | null>(null);
  const seekBox = useRef<DOMRect | null>(null);
  const fraction = (clientX: number) => {
    const box = seekBox.current;
    return box && box.width > 0 ? Math.max(0, Math.min(1, (clientX - box.left) / box.width)) : 0;
  };
  const seekDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!on || !np?.duration) return;
    const target = event.currentTarget;
    const pointer = event.pointerId;
    const x = event.clientX;
    seekBox.current = target.getBoundingClientRect();
    target.setPointerCapture(pointer);
    setDrag(fraction(x));
  };
  const seekMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const x = event.clientX;
    if (drag !== null) setDrag(fraction(x));
  };
  const seekUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const x = event.clientX;
    if (drag === null || !np?.duration) return;
    const at = fraction(x) * np.duration;
    setDrag(null);
    deiseSeekLocally(at);
    void deiseMusic('seek', undefined, undefined, '', { position: at });
  };
  const shownPct = drag !== null ? drag * 100 : on ? pct : 0;
  const shownPos = drag !== null && np ? drag * np.duration : pos;

  // A playlist's songs: open it, then a tap plays a song (the rest of the list queues after it).
  const [openList, setOpenList] = useState<DeisePlaylist | null>(null);
  const [tracks, setTracks] = useState<{ list: string; tracks: DeiseTrack[]; problem: string | null } | null>(null);
  const [page, setPage] = useState(0);
  const PER_PAGE = 8;
  const openSongs = (list: DeisePlaylist) => {
    setOpenList(list); setPage(0); setTracks(null);
    void api.panelDeiseTracks(list.id)
      .then((answer) => setTracks({ list: list.id, ...answer }))
      .catch(() => setTracks({ list: list.id, tracks: [], problem: 'The songs could not be read just now.' }));
  };
  const songs = tracks && openList && tracks.list === openList.id ? tracks : null;
  const pages = songs ? Math.max(1, Math.ceil(songs.tracks.length / PER_PAGE)) : 1;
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
          <div className={`dmu-seek${on && np?.duration ? '' : ' is-still'}`} role="slider" aria-label="Where in the song: tap or drag"
            aria-valuemin={0} aria-valuemax={Math.round(np?.duration ?? 0)} aria-valuenow={Math.round(shownPos)}
            onPointerDown={seekDown} onPointerMove={seekMove} onPointerUp={seekUp} onPointerCancel={() => setDrag(null)}>
            <div className="dmu-bar dmu-bar-big"><i style={{ width: `${shownPct}%` }} /></div>
            {on && np?.duration ? <span className="dmu-knob" style={{ left: `${shownPct}%` }} /> : null}
          </div>
          <div className="dmu-times"><span>{on ? deiseClock(shownPos) : ''}</span><span>{on ? deiseClock(np!.duration) : ''}</span></div>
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
          {openList ? (
            <>
              <p className="wall-label">{openList.title} <em>{songs ? `${songs.tracks.length} songs` : 'reading…'}</em></p>
              <div className="dmu-songhead">
                <button type="button" className="dmu-pill dmu-ghost" onClick={() => setOpenList(null)}>← Playlists</button>
                <button type="button" className="dmu-pill" disabled={v.busy} onClick={() => void deiseMusic('play', target, openList.id)}>{PLAY}<span>Play all</span></button>
              </div>
              <div className="dmu-songs">
                {(songs?.tracks ?? []).slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE).map((t, i) => (
                  <button key={t.id} type="button" className={`dmu-song${on && np?.title === t.title ? ' is-on' : ''}`} disabled={v.busy}
                    onClick={() => void deiseMusic('track', target, openList.id, '', { track: t.id })}>
                    <span className="dmu-songno">{page * PER_PAGE + i + 1}</span>
                    <span className="dmu-songtitle">{t.title}</span>
                    {on && np?.title === t.title ? <span className="dmu-here">playing</span> : null}
                  </button>
                ))}
              </div>
              {songs?.problem ? <p className="dmu-empty">{songs.problem}</p> : null}
              {songs && pages > 1 ? (
                <div className="dmu-pager">
                  <button type="button" className="dmu-pill dmu-ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Back</button>
                  <span>{page * PER_PAGE + 1}–{Math.min(songs.tracks.length, (page + 1) * PER_PAGE)} of {songs.tracks.length}</span>
                  <button type="button" className="dmu-pill dmu-ghost" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>More ›</button>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <p className="wall-label">Your playlists <em>{s?.lists.some((l) => l.pinned) ? <><span className="dmu-star">{STAR}</span> pinned first</> : 'tap one for its songs'}</em></p>
              <div className="dmu-tiles">
                {(s?.lists ?? []).slice(0, 9).map((l) => (
                  <button key={l.id} type="button" className={`dmu-tile${np?.playlist === l.title && on ? ' is-on' : ''}`}
                    onClick={() => openSongs(l)}>
                    {l.art ? <img className="dmu-art dmu-art-tile" src={l.art} alt="" /> : <span className="dmu-art dmu-art-tile dmu-art-letter">{l.title.slice(0, 1)}</span>}
                    <span className="dmu-tname">{l.pinned ? <span className="dmu-star">{STAR}</span> : null}{l.title}</span>
                  </button>
                ))}
              </div>
              {s?.listsProblem ? <p className="dmu-empty">{s.listsProblem}</p> : null}
              {s && !s.listsProblem && s.lists.length === 0 ? <p className="dmu-empty">{s.connected ? 'No playlists found on your Spotify.' : 'Spotify is not connected to the house.'}</p> : null}
            </>
          )}
        </section>
      </div>
      {v.problem ? <p className="dmu-toast" role="status">{v.problem}</p> : null}
    </div>
  );
}
