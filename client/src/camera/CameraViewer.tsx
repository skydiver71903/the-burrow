// THE DÉISE: the big live camera viewer, on the wall (over THE HOUSE) and on the phone (a sheet over The House).
// Mockup approved by Erik on Dec 25, 2026 ("Make it happen"): var/mockup-camera.html.

import { useEffect, useRef, useState, type ReactElement, type Ref } from 'react';
import { createPortal } from 'react-dom';
import type { MapDevice } from '../api.ts';
import { playLive, type LivePhase, type LiveTransport } from './live.ts';
import './camera-viewer.css';

/** A wired camera plays this long before it stops by itself; Keep watching adds the same again. */
export const WIRED_LIVE_MS = 2 * 60_000;
/** A battery camera plays a minute, to spare its battery. */
export const BATTERY_LIVE_MS = 60_000;
/** Keep watching shows when this much is left. */
export const KEEP_SHOWS_MS = 30_000;
/** The box ends any view at 10 minutes (server/camera-live.ts MAX_LIVE_MS); stop a little before. */
const MOST_MS = 10 * 60_000 - 5_000;

/** "Front Door Live view" → "Front Door": Ring names its entities after the device plus the feed. */
export function cameraName(name: string): string {
  return name.replace(/\s+(live view|last recording)$/i, '').trim() || name;
}

export function batteryOf(device: MapDevice): number | null {
  return typeof device.extra?.battery === 'number' ? device.extra.battery : null;
}

export function liveLength(device: MapDevice): number {
  return batteryOf(device) === null ? WIRED_LIVE_MS : BATTERY_LIVE_MS;
}

export function timeLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

type Props = {
  cameras: MapDevice[];
  entityId: string;
  surface: 'wall' | 'phone';
  transport: LiveTransport;
  onPick: (entityId: string) => void;
  onClose: () => void;
  /** The phone has an older picture-by-picture viewer for cameras that cannot play live. */
  onUnsupported?: (device: MapDevice) => void;
  sectionRef?: Ref<HTMLElement>;
};

function CloseIcon(): ReactElement {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>;
}

export function CameraViewer(props: Props): ReactElement | null {
  const device = props.cameras.find((camera) => camera.entity_id === props.entityId);
  if (!device) return null;
  return <LivePane key={device.entity_id} {...props} device={device} />;
}

function LivePane({ cameras, device, surface, transport, onPick, onClose, onUnsupported, sectionRef }: Props & { device: MapDevice }): ReactElement {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const player = useRef<{ stop: () => void } | null>(null);
  const [phase, setPhase] = useState<LivePhase>({ kind: 'connecting' });
  const [attempt, setAttempt] = useState(0);
  const [still, setStill] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const liveSince = useRef<number | null>(null);
  const name = cameraName(device.display_name);
  const battery = batteryOf(device);

  // The last picture, at once, under the video until the video plays.
  useEffect(() => {
    let gone = false;
    let url: string | null = null;
    transport.snapshot(device.entity_id).then((blob) => {
      if (gone) return;
      url = URL.createObjectURL(blob);
      setStill(url);
    }).catch(() => {});
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [device.entity_id, transport]);

  // One live view per attempt; it always ends when this pane goes (closed, another camera picked, page left).
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    setPhase({ kind: 'connecting' });
    setEndsAt(null);
    liveSince.current = null;
    const handle = playLive(device.entity_id, video, transport, (next) => {
      setPhase(next);
      if (next.kind === 'live') {
        const started = Date.now();
        liveSince.current = started;
        setEndsAt(started + liveLength(device));
      }
    });
    player.current = handle;
    return () => { handle.stop(); if (player.current === handle) player.current = null; };
    // The device object changes on every map poll; only a new camera or a new attempt starts a new view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device.entity_id, attempt, transport]);

  useEffect(() => {
    if (phase.kind === 'unsupported' && onUnsupported) onUnsupported(device);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase.kind]);

  // The countdown: it stops the view by itself when time is up.
  useEffect(() => {
    if (phase.kind !== 'live' || endsAt === null) return undefined;
    const tick = window.setInterval(() => {
      const at = Date.now();
      setNow(at);
      if (at >= endsAt) {
        player.current?.stop();
        player.current = null;
        setPhase({ kind: 'ended', why: 'time' });
      }
    }, 500);
    return () => window.clearInterval(tick);
  }, [phase.kind, endsAt]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const left = endsAt === null ? null : endsAt - now;
  const keepShown = phase.kind === 'live' && left !== null && left <= KEEP_SHOWS_MS
    && liveSince.current !== null && endsAt! < liveSince.current + MOST_MS;
  const keepWatching = () => {
    const since = liveSince.current;
    if (since === null) return;
    setEndsAt((at) => (at === null ? at : Math.min(at + WIRED_LIVE_MS, since + MOST_MS)));
  };
  const again = () => setAttempt((n) => n + 1);

  let pill: ReactElement;
  let when: string | null = null;
  if (phase.kind === 'live') {
    pill = <span className="cam-pill is-live"><i aria-hidden="true" />LIVE</span>;
    when = left === null ? null : `${timeLeft(left)} left`;
  } else if (phase.kind === 'connecting') {
    pill = <span className="cam-pill is-wait">CONNECTING</span>;
    when = still ? 'last picture' : null;
  } else if (phase.kind === 'ended') {
    pill = <span className="cam-pill is-off">ENDED</span>;
    when = battery !== null ? `battery ${battery}%` : null;
  } else {
    pill = <span className="cam-pill is-off">NOT LIVE</span>;
    when = still ? 'last picture' : null;
  }

  let veil: ReactElement | null = null;
  if (phase.kind === 'connecting') {
    veil = (
      <div className="cam-veil" role="status">
        <div className="cam-spin" aria-hidden="true" />
        <p className="cam-veil-big">Waking the camera…</p>
        {surface === 'wall' ? <p>The last picture shows until the live video arrives, usually a few seconds.</p> : null}
      </div>
    );
  } else if (phase.kind === 'ended') {
    const why = phase.why === 'server'
      ? 'The live view was ended.'
      : battery !== null
        ? `The ${name.toLowerCase()} camera runs on battery, so it stops after a minute.`
        : 'It stops by itself after a couple of minutes.';
    veil = (
      <div className="cam-veil">
        <p className="cam-veil-big">Live view ended</p>
        <p>{why}</p>
        <button type="button" className="cam-again" onClick={again}>Watch again</button>
      </div>
    );
  } else if (phase.kind === 'failed') {
    veil = (
      <div className="cam-veil" role="alert">
        <p className="cam-veil-big">The camera didn’t answer</p>
        <p>Ring may be busy, or the camera may be offline{still ? '. This is the last picture it took.' : '.'}</p>
        <button type="button" className="cam-again" onClick={again}>Try again</button>
      </div>
    );
  } else if (phase.kind === 'unsupported') {
    veil = (
      <div className="cam-veil">
        <p className="cam-veil-big">This camera can’t play live here</p>
        <p>It sends pictures, not live video. This is the last one.</p>
      </div>
    );
  }

  const video = (
    <div className={`cam-video${phase.kind === 'live' ? ' is-live' : ''}`}>
      {still ? <img className="cam-still" src={still} alt="" /> : null}
      <video ref={videoRef} className="cam-feed" muted playsInline autoPlay aria-label={`${name}, live`} />
      {veil}
    </div>
  );

  const close = (
    <button type="button" className="cam-close" aria-label="Close" onClick={onClose} data-cam-close="">
      <CloseIcon />
    </button>
  );

  if (surface === 'phone') {
    // Over everything on the phone, the bottom tabs included: the page's own layers cannot hold it under them.
    return createPortal(
      <div className="cam-phone-scrim" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <section ref={sectionRef} tabIndex={-1} className="cam-view cam-view-phone" role="dialog" aria-modal="true" aria-label={name} data-cam-viewer="phone">
          <button type="button" className="cam-back" onClick={onClose}>‹ The House</button>
          <div className="cam-head">
            <h2>{name.toUpperCase()}</h2>
            {pill}
            {when ? <span className="cam-when">{when}</span> : null}
          </div>
          {video}
          {keepShown ? <button type="button" className="cam-keep" onClick={keepWatching}>Keep watching · 2 more minutes</button> : null}
          <div className="cam-list">
            {cameras.map((camera) => {
              const b = batteryOf(camera);
              return (
                <button
                  key={camera.entity_id}
                  type="button"
                  className={`cam-row${camera.entity_id === device.entity_id ? ' is-on' : ''}`}
                  aria-pressed={camera.entity_id === device.entity_id}
                  onClick={() => onPick(camera.entity_id)}
                >
                  <span className="cam-eye" aria-hidden="true">◉</span>
                  <b>{cameraName(camera.display_name)}</b>
                  <span className="cam-bat">{b === null ? 'wired' : `battery ${b}%`}</span>
                </button>
              );
            })}
          </div>
          <button type="button" className="cam-stop" onClick={onClose}>Stop watching</button>
        </section>
      </div>,
      document.body,
    );
  }

  return (
    <div className="cam-wall-scrim" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }} data-cam-scrim="">
      <section ref={sectionRef} tabIndex={-1} className="cam-view cam-view-wall" role="dialog" aria-modal="true" aria-label={name} data-cam-viewer="wall">
        <header className="cam-head">
          <h2>{name.toUpperCase()}</h2>
          {pill}
          {when ? <span className="cam-when">{when}</span> : null}
          <span className="cam-grow" />
          {keepShown ? <button type="button" className="cam-keep" onClick={keepWatching}>Keep watching · 2 more minutes</button> : null}
          {close}
        </header>
        {video}
        <footer className="cam-foot">
          {cameras.map((camera) => {
            const b = batteryOf(camera);
            return (
              <button
                key={camera.entity_id}
                type="button"
                className={`cam-tab${camera.entity_id === device.entity_id ? ' is-on' : ''}`}
                aria-pressed={camera.entity_id === device.entity_id}
                onClick={() => onPick(camera.entity_id)}
                data-cam-tab={camera.entity_id}
              >
                <span className="cam-eye" aria-hidden="true">◉</span>
                <span><b>{cameraName(camera.display_name)}</b><span className="cam-bat">{b === null ? 'wired' : `battery ${b}%`}</span></span>
              </button>
            );
          })}
          <span className="cam-grow" />
          <span className="cam-hint">Tap outside or ✕ to close · it stops by itself</span>
        </footer>
      </section>
    </div>
  );
}
