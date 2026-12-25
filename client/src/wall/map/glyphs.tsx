/**
 * The wall Map's hand-drawn marks, from the approved mockup (mockups/previews/wall-map-v1.html,
 * Alex's yes 2026-11-21). Every state is told by SHAPE, never by colour alone (Alex is
 * colourblind): a lit candle has a flame and rays, a sleeping one a snuffed wick; a shut eye
 * has lashes and no iris; resting dogs lie down with a "z", awake ones sit up.
 * No colour lives here: every fill and stroke is a class the floor's CSS gives a token.
 */
import { type ReactElement } from 'react';
import './tree-glyph.css';

/** The footprint, the mockup's PRINT path (viewBox 0 0 9 15). */
export const PRINT_PATH = 'M4.5 0.8c1.8 0 3 1.7 3 3.9 0 1.7-.9 2.8-1.6 3.4-.5.5-.9 1-.9 1.9h-1c0-.9-.4-1.4-.9-1.9C2.4 7.5 1.5 6.4 1.5 4.7c0-2.2 1.2-3.9 3-3.9zM3.4 11.2h2.2c.5 0 .9.4.9 1s-.6 2-2 2-2-1.4-2-2 .4-1 .9-1z';

export type CandleState = 'on' | 'off' | 'na';

function Flame({ left, top }: { left: number; top: number }): ReactElement {
  return (
    <span className="wmf-flame" style={{ left, top }} aria-hidden="true">
      <svg viewBox="0 0 20 30">
        <path className="wmf-flame-outer" d="M10 1C14 8 19 13 19 19a9 9 0 0 1-18 0C1 13 6 8 10 1z" />
        <path className="wmf-flame-inner" d="M10 13c2 3 4 5 4 8a4 4 0 0 1-8 0c0-3 2-5 4-8z" />
      </svg>
    </span>
  );
}

function Smoke({ left }: { left: number }): ReactElement {
  return (
    <span className="wmf-smoke" style={{ left }} aria-hidden="true">
      <svg viewBox="0 0 22 36"><path d="M11 34c-6-6 6-10 0-16s6-10 0-16" /></svg>
    </span>
  );
}

/**
 * THE DÉISE (Erik, Dec 20): the Christmas tree in the living room, a lamp drawn as a tree. Lit = the star shines
 * with rays and the bulbs glow; asleep = no rays and the bulbs are hollow; out of reach = dashed.
 */
export function TreeGlyph({ state }: { state: CandleState }): ReactElement {
  return (
    <span className={`wmf-gl wmf-tree is-${state}`} aria-hidden="true">
      {state === 'on' ? <span className="wmf-tree-halo" /> : null}
      <svg viewBox="0 0 46 60">
        {state === 'on' ? <path className="wmf-tree-rays" d="M23 -8v-5M13 -2l-4 -3M33 -2l4 -3" /> : null}
        <path className="wmf-tree-star" d="M23 0l2.4 5 5.4.6-4 3.7 1.1 5.4-4.9-2.7-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z" />
        <path className="wmf-tree-body" d="M23 10L33 24h-5l9 12h-6l10 13H5l10-13H9l9-12h-5z" />
        <rect className="wmf-tree-trunk" x="19" y="49" width="8" height="8" rx="1.5" />
        <circle className="wmf-tree-bulb wmf-tree-b0" cx="19" cy="21" r="2.4" />
        <circle className="wmf-tree-bulb wmf-tree-b1" cx="27" cy="29" r="2.4" />
        <circle className="wmf-tree-bulb wmf-tree-b2" cx="16" cy="34" r="2.4" />
        <circle className="wmf-tree-bulb wmf-tree-b0" cx="30" cy="41" r="2.4" />
        <circle className="wmf-tree-bulb wmf-tree-b1" cx="21" cy="43" r="2.4" />
        <circle className="wmf-tree-bulb wmf-tree-b2" cx="12" cy="45" r="2.4" />
      </svg>
    </span>
  );
}

/** THE DÉISE (Erik, Dec 25): a star, for a light picked to be one at /admin → The Map. Lit = gold with rays. */
export function StarGlyph({ state }: { state: CandleState }): ReactElement {
  return (
    <span className={`wmf-gl wmf-star is-${state}`} aria-hidden="true">
      {state === 'on' ? <span className="wmf-tree-halo" /> : null}
      <svg viewBox="0 0 46 46">
        {state === 'on' ? <path className="wmf-tree-rays" d="M23 -4v-6M3 8l-5-3M43 8l5-3M6 40l-4 4M40 40l4 4" /> : null}
        <path className="wmf-star-body" d="M23 3l5.9 12.3 13.5 1.6-10 9.2 2.7 13.3L23 32.8l-12.1 6.6 2.7-13.3-10-9.2 13.5-1.6z" />
      </svg>
    </span>
  );
}

/** THE DÉISE (Erik, Dec 25): a lantern, for a porch or outside light. Lit = warm glass with a flame; off = clear glass. */
export function LanternGlyph({ state }: { state: CandleState }): ReactElement {
  return (
    <span className={`wmf-gl wmf-lantern is-${state}`} aria-hidden="true">
      {state === 'on' ? <span className="wmf-tree-halo" /> : null}
      <svg viewBox="0 0 46 60">
        <circle className="wmf-lantern-ring" cx="23" cy="5" r="3.5" />
        <path className="wmf-lantern-cap" d="M12 17L23 9l11 8z" />
        <rect className="wmf-lantern-glass" x="13" y="17" width="20" height="28" rx="2" />
        <path className="wmf-lantern-frame" d="M23 17v28M13 31h20" />
        {state === 'on' ? <path className="wmf-lantern-flame" d="M23 23c3 4 5 6 5 9a5 5 0 0 1-10 0c0-3 2-5 5-9z" /> : null}
        <rect className="wmf-lantern-base" x="10" y="45" width="26" height="6" rx="1.5" />
      </svg>
    </span>
  );
}

export type LightIcon = 'candle' | 'tree' | 'star' | 'lantern';
export const LIGHT_ICONS: readonly { id: LightIcon; label: string }[] = [
  { id: 'candle', label: 'Candle' },
  { id: 'tree', label: 'Christmas tree' },
  { id: 'star', label: 'Star' },
  { id: 'lantern', label: 'Lantern' },
];

/**
 * How a light or plug is drawn: the icon a parent picked at /admin → The Map, else a tree when its name says
 * "tree" (Erik, Dec 25: "Street light" doesn't), else the candle.
 */
export function lightIconOf(device: { icon?: string | null; display_name: string }): LightIcon {
  if (device.icon === 'candle' || device.icon === 'tree' || device.icon === 'star' || device.icon === 'lantern') return device.icon;
  return isChristmasTree(device.display_name) ? 'tree' : 'candle';
}

/** The light drawn as its icon. */
export function LightGlyph({ icon, state }: { icon: LightIcon; state: CandleState }): ReactElement {
  if (icon === 'tree') return <TreeGlyph state={state} />;
  if (icon === 'star') return <StarGlyph state={state} />;
  if (icon === 'lantern') return <LanternGlyph state={state} />;
  return <CandleGlyph state={state} />;
}

/** THE DÉISE (Erik, Dec 25): any light or plug with the word "tree" in its name is drawn as a tree ("Street light" isn't). */
export function isChristmasTree(name: string | null | undefined): boolean {
  return /\btrees?\b/i.test(name ?? '');
}

/** One lamp: a candle. Lit = flame and rays; asleep = snuffed wick and a puff of smoke; out of reach = dashed. */
export function CandleGlyph({ state }: { state: CandleState }): ReactElement {
  return (
    <span className={`wmf-gl wmf-candle is-${state}`} aria-hidden="true">
      <span className="wmf-halo" />
      <svg viewBox="0 0 46 56">
        {state === 'on' ? <path className="wmf-rays" d="M23 -16v-6M8 -6l-5-4M38 -6l5-4M3 8h-6M43 8h6" /> : null}
        <ellipse className="wmf-dish" cx="23" cy="50" rx="19" ry="5.5" />
        <rect className="wmf-stick" x="14" y="16" width="18" height="34" rx="2.5" />
        <path className="wmf-wick" d="M23 16v-6" />
        {state === 'off' ? <path className="wmf-snuff" d="M17 8l12 -6" /> : null}
      </svg>
      {/* centred on the wick of the 18 x 22 candle (wall-map-floor.css .wmf-gl, .wmf-flame 8 px, .wmf-smoke 10 px; ISC-18) */}
      {state === 'on' ? <Flame left={5} top={-6} /> : null}
      {state === 'off' ? <Smoke left={4} /> : null}
    </span>
  );
}

/** A switch that is not a lamp: a lever, up for on, down for off. */
export function SwitchGlyph({ on, reachable }: { on: boolean; reachable: boolean }): ReactElement {
  return (
    <span className={`wmf-gl wmf-switch is-${reachable ? (on ? 'on' : 'off') : 'na'}`} aria-hidden="true">
      <svg viewBox="0 0 46 56">
        <rect className="wmf-plate" x="9" y="6" width="28" height="44" rx="4" />
        <circle className="wmf-pivot" cx="23" cy="28" r="4" />
        <path className="wmf-lever" d={on ? 'M23 28V10' : 'M23 28V46'} />
        <circle className="wmf-knob" cx="23" cy={on ? 10 : 46} r="4.5" />
      </svg>
    </span>
  );
}

/** A camera: an eye that looks about; shut, with lashes, when the camera cannot be reached. */
export function EyeGlyph({ open }: { open: boolean }): ReactElement {
  return (
    <span className={`wmf-gl wmf-eye is-${open ? 'open' : 'shut'}`} aria-hidden="true">
      <svg viewBox="0 0 50 34">
        {open ? (
          <>
            <path className="wmf-lid" d="M2 17Q25 -3 48 17Q25 37 2 17Z" />
            <circle className="wmf-iris" cx="25" cy="17" r="7" />
          </>
        ) : <path className="wmf-shut" d="M3 15Q25 30 47 15M10 21l-3 6M18 24l-1 6M26 25v6M34 24l1 6M42 21l3 6" />}
      </svg>
    </span>
  );
}

/** A music note, drawn (not a font glyph, so the Pi's P052 never needs one). */
function Note({ step }: { step: number }): ReactElement {
  return (
    <span className={`wmf-note wmf-note-${step}`} aria-hidden="true">
      <svg viewBox="0 0 16 22"><path d="M6 17V3l8-2v12" /><ellipse cx="4" cy="17" rx="3.6" ry="2.8" /><ellipse cx="12" cy="13" rx="3.6" ry="2.8" /></svg>
    </span>
  );
}

/** A speaker or TV: a gramophone; notes rise from it while it plays. */
export function GramophoneGlyph({ playing }: { playing: boolean }): ReactElement {
  return (
    <span className={`wmf-gl wmf-gramophone${playing ? ' is-playing' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 54 54">
        <rect x="8" y="34" width="26" height="14" rx="2" />
        <circle cx="15" cy="41" r="2" />
        <path d="M24 34V22q0-8 8-10" />
        <path className="wmf-bell" d="M30 12q10-12 20-6q4 10-8 16q-6 3-12-10z" />
      </svg>
      {playing ? [0, 1, 2].map((step) => <Note key={step} step={step} />) : null}
    </span>
  );
}

// ------------------------------------------------------------------------ the dog (run ISA ISC-21)
// One viewBox unit is half a CSS pixel: he is drawn in 144 x 72 inside the 72 x 36 box the layout
// keeps (marks.ts DOGS_DRAWN). Every fill and stroke is a class wall-map-dogs.css gives a token.

/**
 * THE DÉISE: Whiskey, the family's English cream golden retriever (Erik, 2026-12-09), in the
 * same etched ink, told by line, never colour: his pale cream coat is bare paper, his feathering
 * (chest, legs, tail, ears) fine wavy strokes of the fine ink, his nose and eye solid. Resting:
 * lying down facing left, chin on his paws, eyes shut, breathing, with a "z". Awake: sitting up.
 * He is drawn in the middle of the 144 x 72 box the pair once filled.
 */
function WhiskeyLying(): ReactElement {
  const body = 'M56 70C50 62 53 51 64 47C78 42 100 42 114 46C126 49 132 57 131 64C131 67 130 69 129 70Z';
  const paws = 'M60 70C55 67 41 66 31 67C27 67.5 26 70 28 70Z';
  const head = 'M49 51C51 44 60 40 68 43C73 45 75 50 74 56C73 61 68 64 62 64L45 64C39 64 35 62 35 59C35 56 39 55 44 55C46 54 48 53 49 51Z';
  return (
    <g className="wmd-dog wmd-whiskey" data-dog="Whiskey">
      <title>Whiskey</title>
      <path className="wmd-under" d={body} />
      <path className="wmd-under" d={paws} />
      <path className="wmd-line" d={body.slice(0, -1)} />
      {/* his hind leg, folded under */}
      <path className="wmd-line" d="M104 70C102 60 110 53 120 55C127 57 129 64 127 70" />
      {/* the feathered tail, sweeping out behind */}
      <path className="wmd-line" d="M129 62C136 59 141 64 142 70" />
      <path className="wmd-fine" d="M133 62.5l1.5 3.5M136.5 63l1 3.5M139.5 65l.5 3.5M131 67l2 2" />
      {/* feathering along the belly and the chest */}
      <path className="wmd-fine" d="M68 69l-1.5-3M76 69.5l-1-3M84 69.5l-.5-3M92 69.5v-3M60 52l-3 1.5M59 57l-3 1M86 44.5q4-1.4 8 0M100 45q4-1 8 .5" />
      <path className="wmd-line" d={paws} />
      <path className="wmd-fine" d="M33 70v-2M36.5 70v-2" />
      <path className="wmd-under" d={head} />
      <path className="wmd-line" d={head} />
      {/* the soft ear falling against his cheek, feathered at the tip */}
      <path className="wmd-line" d="M60 45C56 49 56 57 59 62C63 61 65 53 63 47" />
      <path className="wmd-fine" d="M58.5 59l-1.5 2.5M61 60.5l-.5 2.5" />
      <ellipse className="wmd-solid" cx={36.6} cy={58.2} rx={2.2} ry={1.7} />
      {/* the shut eye and the line of his mouth */}
      <path className="wmd-fine" d="M47.5 55q2.5 1.6 5 0M37.5 61.5q4 1.2 8 0" />
    </g>
  );
}

function WhiskeySitting(): ReactElement {
  const body = 'M70 70C66 60 66 48 72 39C76 32 84 29 92 31C100 33 104 41 104 51C104 59 102 64 100 70Z';
  const head = 'M71 33C69 23 75 14 85 14C93 14 98 20 97 28C97 33 94 36 90 37L73 39C65 40 59 38 58 34C58 31 61 29 65 29C68 29 70 31 71 33Z';
  return (
    <g className="wmd-dog wmd-whiskey" data-dog="Whiskey">
      <title>Whiskey</title>
      <path className="wmd-under" d={body} />
      <path className="wmd-line" d={body.slice(0, -1)} />
      {/* his haunch and front legs */}
      <path className="wmd-line" d="M88 70C86 61 92 53 101 55M75 70V53M81 70V55" />
      <path className="wmd-fine" d="M73 70h3M79 70h3" />
      {/* the feathered chest and the tail along the floor */}
      <path className="wmd-fine" d="M71 45l-3 2M70.5 50l-3 1.5M71 55l-3 1.5M74.5 60l-2.5 1.5" />
      <path className="wmd-line" d="M103 66C110 64 117 66 121 70" />
      <path className="wmd-fine" d="M108 64.5l1 3M112 64.5l1 3M116 66l1 3" />
      <path className="wmd-under" d={head} />
      <path className="wmd-line" d={head} />
      {/* the soft ear, feathered at the tip */}
      <path className="wmd-line" d="M81 17C76 20 75 29 78 34C83 33 86 25 85 18" />
      <path className="wmd-fine" d="M77.5 31l-1.5 2.5M80 32.5l-.5 2.5" />
      <ellipse className="wmd-solid" cx={59.6} cy={31.4} rx={2.2} ry={1.7} />
      <circle className="wmd-eye" cx={69} cy={25.5} r={2.8} />
      <circle className="wmd-solid" cx={68.4} cy={25.7} r={1.6} />
      {/* a happy open mouth */}
      <path className="wmd-fine" d="M60 35.5q5 3 11 1" />
    </g>
  );
}

export function DogsGlyph({ awake }: { awake: boolean }): ReactElement {
  return (
    <span className={`wmf-dogs-gl is-${awake ? 'awake' : 'resting'}`} aria-hidden="true">
      <svg viewBox="0 0 144 72">
        {awake ? <WhiskeySitting /> : <WhiskeyLying />}
      </svg>
      {awake ? null : (
        <>
          <span className="wmf-zz wmf-zz-0">z</span>
          <span className="wmf-zz wmf-zz-1">z</span>
        </>
      )}
    </span>
  );
}

/** One footprint. */
export function PrintGlyph(): ReactElement {
  return <svg viewBox="0 0 9 15" aria-hidden="true"><path d={PRINT_PATH} /></svg>;
}

/** The pending ring a mark wears while its command is out: a dashed circle that turns (shape, not colour). */
export function PendingRing(): ReactElement {
  return (
    <span className="wmf-pending" aria-hidden="true">
      <svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="29" /></svg>
    </span>
  );
}
