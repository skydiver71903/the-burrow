/**
 * THE DÉISE (Erik, Dec 29; mockup var/mockup-light.html): a light's panel, opened by pressing and holding
 * its candle. On and off, brightness, warm-to-cool white, colours, four one-tap looks, and for a light group
 * its single bulbs. The same panel on the wall (a card on the stage) and the phone (a sheet from the bottom).
 * A slider sends when the finger lifts, never while it moves, so the house hears one change, not forty.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import type { LightPanelView, LightResult, LightSetting } from '../api.ts';
import './light-panel.css';

export type LightTransport = {
  read: (entityId: string) => Promise<LightPanelView>;
  write: (body: LightSetting) => Promise<LightResult>;
};

type Rgb = [number, number, number];

/** The colours a bulb is sent: data, so they live here rather than in the stylesheet. */
export const LIGHT_SWATCHES: readonly { name: string; rgb: Rgb }[] = [
  { name: 'Red', rgb: [229, 72, 77] },
  { name: 'Orange', rgb: [242, 153, 74] },
  { name: 'Yellow', rgb: [242, 201, 76] },
  { name: 'Green', rgb: [76, 175, 110] },
  { name: 'Teal', rgb: [43, 179, 177] },
  { name: 'Waterford blue', rgb: [58, 120, 194] },
  { name: 'Purple', rgb: [123, 92, 214] },
  { name: 'Pink', rgb: [228, 111, 176] },
];

export type LightLook = { name: string; brightness: number; kelvin?: number; rgb?: Rgb; dot: string };
/** One tap each. Brightness on Home Assistant's 1–255 scale. */
export const LIGHT_LOOKS: readonly LightLook[] = [
  { name: 'Reading', brightness: 255, kelvin: 4500, dot: 'var(--lamp-day)' },
  { name: 'Cosy', brightness: 90, kelvin: 2400, dot: 'var(--lamp-warm)' },
  { name: 'Waterford blue', brightness: 180, rgb: [58, 120, 194], dot: 'rgb(58,120,194)' },
  { name: 'Night light', brightness: 13, kelvin: 2200, dot: 'var(--fest-brown)' },
];

const rgbCss = (rgb: Rgb) => `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
export const percentOf = (brightness: number | null) => (brightness === null ? 0 : Math.max(1, Math.round(brightness / 2.55)));
export const brightnessOf = (percent: number) => Math.max(1, Math.min(255, Math.round(percent * 2.55)));
export function whiteWord(kelvin: number): string {
  return kelvin < 3300 ? 'warm' : kelvin < 4600 ? 'in between' : 'cool';
}

/** A hue, 0–360, at full colour: the rainbow strip's pick. */
export function hueRgb(hue: number): Rgb {
  const h = ((hue % 360) + 360) % 360 / 60;
  const x = Math.round(255 * (1 - Math.abs((h % 2) - 1)));
  const table: Rgb[] = [[255, x, 0], [x, 255, 0], [0, 255, x], [0, x, 255], [x, 0, 255], [255, 0, x]];
  return table[Math.min(5, Math.floor(h))]!;
}

/** One slider: a wide HTML track (never an <svg> root, for the iPad), its value 0–1, sent on release. */
function Track({ label, value, onLive, onDone, className, disabled, words }: {
  label: string; value: number; onLive: (v: number) => void; onDone: (v: number) => void;
  className: string; disabled?: boolean; words: string;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const last = useRef(value);
  const at = (clientX: number, rect: DOMRect) => Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const v = at(event.clientX, rect);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = true; last.current = v; onLive(v);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const v = at(event.clientX, rect);
    last.current = v; onLive(v);
  };
  const up = () => { if (!dragging.current) return; dragging.current = false; onDone(last.current); };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? .05 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -.05 : 0;
    if (!step || disabled) return;
    event.preventDefault();
    const v = Math.max(0, Math.min(1, value + step));
    onLive(v); onDone(v);
  };
  return (
    <div ref={box} className={`lp-track ${className}${disabled ? ' is-disabled' : ''}`} role="slider" tabIndex={disabled ? -1 : 0}
      aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} aria-valuetext={words}
      aria-disabled={disabled || undefined}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
      <div className="lp-fill" style={{ width: `${value * 100}%` }} />
      <div className="lp-thumb" style={{ left: `calc(${value} * (100% - var(--lp-thumb)))` }} />
    </div>
  );
}

function CloseIcon(): ReactElement {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>;
}

export function LightPanel({ entityId, surface, transport, onClose }: {
  entityId: string; surface: 'wall' | 'phone'; transport: LightTransport; onClose: () => void;
}): ReactElement | null {
  const [shown, setShown] = useState(entityId);
  const [view, setView] = useState<LightPanelView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [liveBright, setLiveBright] = useState<number | null>(null);
  const [liveWhite, setLiveWhite] = useState<number | null>(null);
  const [liveHue, setLiveHue] = useState<number | null>(null);
  const [rainbow, setRainbow] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async (id: string) => {
    try {
      const next = await transport.read(id);
      if (alive.current) { setView(next); setProblem(null); }
    } catch (error) {
      if (alive.current) setProblem(error instanceof Error ? error.message : 'That light is not answering.');
    }
  }, [transport]);
  useEffect(() => { setView(null); setRainbow(false); void load(shown); }, [shown, load]);
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const send = async (setting: Omit<LightSetting, 'entity_id'>) => {
    if (!view) return;
    setBusy(true);
    try {
      const result = await transport.write({ entity_id: view.entity_id, ...setting });
      if (!alive.current) return;
      if (!result.ok) setProblem(result.message || 'The light did not take that.');
      else {
        setProblem(null);
        if (result.light) setView(result.light);
        // the bulb may still be getting there: look again in a moment
        if (result.outcome !== 'confirmed') setTimeout(() => { if (alive.current) void load(view.entity_id); }, 1200);
      }
    } catch (error) {
      if (alive.current) setProblem(error instanceof Error ? error.message : 'The light did not take that.');
    } finally {
      if (alive.current) { setBusy(false); setLiveBright(null); setLiveWhite(null); setLiveHue(null); }
    }
  };

  const caps = view?.capabilities;
  const on = view?.state === 'on';
  const na = !view || view.state === 'unavailable' || view.state === 'unknown';
  const minK = caps?.min_color_temp_kelvin ?? 2000;
  const maxK = caps?.max_color_temp_kelvin ?? 6500;
  const kelvin = view?.color_temp_kelvin ?? 2700;
  const showingWhite = !view?.color_mode || view.color_mode === 'color_temp';
  const brightV = liveBright ?? (on ? percentOf(view?.brightness ?? null) / 100 : 0);
  const whiteV = liveWhite ?? (maxK > minK ? (kelvin - minK) / (maxK - minK) : 0);
  const kelvinAt = (v: number) => Math.round((minK + v * (maxK - minK)) / 50) * 50;
  const shownKelvin = liveWhite !== null ? kelvinAt(liveWhite) : kelvin;
  const looks = LIGHT_LOOKS.filter((look) => (look.rgb ? caps?.rgb_color : true));
  const current = view?.rgb_color && !showingWhite ? view.rgb_color : null;
  const sameRgb = (a: Rgb | null, b: Rgb) => !!a && a.every((v, i) => Math.abs(v - b[i]!) < 12);

  const lookSetting = (look: LightLook): Omit<LightSetting, 'entity_id'> => {
    const out: Omit<LightSetting, 'entity_id'> = { state: 'on' };
    if (caps?.brightness) out.brightness = look.brightness;
    if (look.rgb && caps?.rgb_color) out.rgb_color = look.rgb;
    else if (look.kelvin && caps?.color_temp_kelvin) out.color_temp_kelvin = look.kelvin;
    return out;
  };

  const status = na ? 'not answering' : !on ? 'off'
    : `${caps?.brightness ? `${percentOf(view?.brightness ?? null)}%, ` : ''}${showingWhite ? `${whiteWord(kelvin)} white` : 'colour'}`;
  const title = view ? view.name : 'Light';
  const subtitle = view?.group ? `one bulb of ${view.group.name}` : view?.members.length ? 'both bulbs together' : '';

  const body = (
    <section className={`lp lp-${surface}`} role="dialog" aria-modal="true" aria-label={`${title} light`} data-light-panel={surface}>
      {surface === 'phone' ? <div className="lp-grab" aria-hidden="true" /> : null}
      <div className="lp-head">
        <h2>{title} light{subtitle ? <em>{subtitle}</em> : null}</h2>
        <button type="button" className="lp-close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
      </div>

      <div className="lp-power">
        <button type="button" className={`lp-switch${on ? ' is-on' : ''}`} aria-pressed={on} disabled={na || busy}
          onClick={() => void send({ state: on ? 'off' : 'on' })}>
          <span className="lp-bulb" aria-hidden="true" />
          {on ? 'On · tap to turn off' : 'Off · tap to turn on'}
        </button>
        <p className="lp-now" role="status">now <b>{status}</b></p>
      </div>

      {caps?.brightness ? (
        <div className="lp-row">
          <div className="lp-label"><span>Brightness</span><span>{on || liveBright !== null ? `${Math.max(1, Math.round(brightV * 100))}%` : 'off'}</span></div>
          <Track label="Brightness" className="lp-bright" value={brightV} disabled={na || busy}
            words={`${Math.max(1, Math.round(brightV * 100))} percent`}
            onLive={setLiveBright} onDone={(v) => void send({ state: 'on', brightness: brightnessOf(Math.max(1, v * 100)) })} />
          <div className="lp-ends"><span>dim</span><span>bright</span></div>
        </div>
      ) : null}

      {caps?.color_temp_kelvin ? (
        <div className="lp-row">
          <div className="lp-label"><span>White</span><span>{showingWhite || liveWhite !== null ? `${whiteWord(shownKelvin)} · ${shownKelvin} K` : 'showing a colour'}</span></div>
          <Track label="White, warm to cool" className="lp-white" value={whiteV} disabled={na || busy}
            words={`${whiteWord(shownKelvin)}, ${shownKelvin} kelvin`}
            onLive={setLiveWhite} onDone={(v) => void send({ state: 'on', color_temp_kelvin: kelvinAt(v) })} />
          <div className="lp-ends"><span>warm, like a lamp</span><span>cool, like daylight</span></div>
        </div>
      ) : null}

      {caps?.rgb_color ? (
        <div className="lp-row">
          <div className="lp-label"><span>Colour</span><span>{rainbow ? 'slide to any colour' : 'or pick any colour'}</span></div>
          {rainbow ? (
            <div className="lp-rainbow-row">
              <button type="button" className="lp-sw lp-sw-back" aria-label="Back to the colours" onClick={() => setRainbow(false)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
              </button>
              <Track label="Any colour" className="lp-hue" value={(liveHue ?? 0) / 360} disabled={na || busy}
                words={`hue ${Math.round(liveHue ?? 0)}`}
                onLive={(v) => setLiveHue(v * 360)} onDone={(v) => void send({ state: 'on', rgb_color: hueRgb(v * 360) })} />
            </div>
          ) : (
            <div className="lp-swatches">
              {LIGHT_SWATCHES.map((sw) => (
                <button key={sw.name} type="button" className={`lp-sw${sameRgb(current, sw.rgb) ? ' is-on' : ''}`} aria-label={sw.name}
                  aria-pressed={sameRgb(current, sw.rgb)} disabled={na || busy} style={{ background: rgbCss(sw.rgb) }}
                  onClick={() => void send({ state: 'on', rgb_color: sw.rgb })} />
              ))}
              <button type="button" className="lp-sw lp-sw-any" aria-label="Any colour" disabled={na || busy} onClick={() => setRainbow(true)} />
            </div>
          )}
        </div>
      ) : null}

      {caps?.brightness ? (
        <div className="lp-row lp-row-looks">
          <div className="lp-label"><span>Looks</span><span>one tap</span></div>
          <div className="lp-looks">
            {looks.map((look) => (
              <button key={look.name} type="button" className="lp-look" disabled={na || busy} onClick={() => void send(lookSetting(look))}>
                <i style={{ background: look.dot }} aria-hidden="true" />{look.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {problem ? <p className="lp-problem" role="alert">{problem}</p> : null}

      {view?.members.length || view?.group ? (
        <div className="lp-foot">
          {view.group ? (
            <>
              <p>Changes {view.name} alone.</p>
              <button type="button" className="lp-one" onClick={() => setShown(view.group!.entity_id)}>‹ Back to both</button>
            </>
          ) : (
            <>
              <p>Changes {view.members.map((m) => m.name).join(' and ')} together.</p>
              <div className="lp-ones">
                <span>Just one bulb:</span>
                {view.members.map((m) => (
                  <button key={m.entity_id} type="button" className="lp-one" onClick={() => setShown(m.entity_id)}>{m.name}</button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : null}
    </section>
  );

  const scrim = (
    <div className={`lp-scrim lp-scrim-${surface}`} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      {body}
    </div>
  );
  const home = surface === 'wall' ? document.querySelector('[data-wall="stage"]') : document.body;
  return home ? createPortal(scrim, home) : scrim;
}
