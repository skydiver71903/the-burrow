/**
 * The wall's doors (run ISA burrow-wall-command-center, pass 1, views lane):
 * what THE DAY, FAMILY and THE HOUSE open, the idle return, and Zone Mode's
 * hold on the wall. Timing runs on a fake clock through the pure controller;
 * the views are rendered to markup. What needs a layout engine (fit, the
 * 300 ms paint, the PIN pad's size) is measured in a real browser, not here.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WALL_BLOCK_PLACES, type WallPanel, type WallView } from '../client/src/wall/contract.ts';
import { createWallAutoView, WALL_IDLE_MS, WALL_ZONE_POLL_MS } from '../client/src/wall/views/auto-view.ts';
import { WallViewHost, wallDoorBlocks } from '../client/src/wall/views/WallViewHost.tsx';
import { fitPage, panePageWords, WALL_PANE_LAST_ZOOM, WALL_PANE_MIN_ZOOM, WallFit } from '../client/src/wall/views/WallFit.tsx';
import { fitPageWords, layoutFitRows, moreWords, pageBreaks } from '../client/src/wall/views/fit-rows.ts';
// THE DÉISE (2026-12-25): the chores are gone; their old shape, for the fixtures below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type TasksBoard = any;
// THE DÉISE (2026-12-25): the chores are gone; their old shape, for the fixtures below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ZoneModeView = any;

const NOOP = () => undefined;

// ── a fake clock ─────────────────────────────────────────────────────────────

function fakeClock(start = Date.parse('2026-11-21T16:00:00.000Z')) {
  let now = start, seq = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => now,
    schedule: (run: () => void, ms: number) => { const id = ++seq; timers.set(id, { at: now + ms, run }); return id; },
    cancel: (id: number) => { timers.delete(id); },
    /** Move time forward, firing every timer due on the way, in order. */
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].run();
        await flush();
      }
      now = end;
      await flush();
    },
  };
}
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

const IDLE: ZoneModeView = { active: false, session: null, last: null, can_control: false } as unknown as ZoneModeView;
const runningAt = (now: number): ZoneModeView => ({
  active: true,
  can_control: false,
  last: null,
  session: { id: 'zone_1', part: 'morning', minutes: 30, started_at: new Date(now).toISOString(), ends_at: new Date(now + 30 * 60_000).toISOString(), now: new Date(now).toISOString(), girls: [], house: {} },
} as unknown as ZoneModeView);

function harness(zone: () => ZoneModeView) {
  const clock = fakeClock();
  const went: WallView[] = [];
  let view: WallView = 'home';
  const auto = createWallAutoView({
    now: clock.now,
    schedule: clock.schedule,
    cancel: clock.cancel,
    loadZone: async () => zone(),
    go: (next) => { went.push(next); view = next; auto.update({ view, patActive: false }); },
  });
  const at = (next: WallView, patActive = false) => { view = next; auto.update({ view, patActive }); };
  return { clock, went, auto, at, view: () => view };
}

describe('ISC-31 a door left untouched returns home, never while Pat is active', () => {
  test('idle: 90 s untouched on a door goes home, and a touch starts the count again', async () => {
    const h = harness(() => IDLE);
    await flush();
    h.at('day');
    await h.clock.advance(WALL_IDLE_MS - 1_000);
    expect(h.view()).toBe('day');
    h.auto.touch();
    await h.clock.advance(WALL_IDLE_MS - 1_000);
    expect(h.view()).toBe('day');
    await h.clock.advance(1_000);
    expect(h.view()).toBe('home');
    expect(WALL_IDLE_MS).toBe(90_000);
    h.auto.stop();
  });

  test('idle: while Pat is active the door stays, and her finish starts a fresh 90 s', async () => {
    const h = harness(() => IDLE);
    await flush();
    h.at('house', true);
    await h.clock.advance(5 * WALL_IDLE_MS);
    expect(h.view()).toBe('house');
    h.at('house', false);
    await h.clock.advance(WALL_IDLE_MS - 1);
    expect(h.view()).toBe('house');
    await h.clock.advance(1);
    expect(h.view()).toBe('home');
    h.auto.stop();
  });

  test('idle: the home board itself never counts down', async () => {
    const h = harness(() => IDLE);
    await flush();
    await h.clock.advance(10 * WALL_IDLE_MS);
    expect(h.went).toEqual([]);
    h.auto.stop();
  });
});


// ── the views, rendered ──────────────────────────────────────────────────────

const BOARD: TasksBoard = {
  day: '2026-11-21',
  current_part: 'afternoon',
  lists: [
    { id: 'u-nora', name: 'Nora', glyph: '🦊', items: [{ id: 't1', name: 'Feed the dogs', picture: '🐕', part: 'afternoon', done: false, flame: false, your_turn: false } as never] },
    { id: 'u-eli', name: 'Eli', glyph: '🐢', items: [{ id: 't2', name: 'Make the bed', picture: '🛏️', part: 'afternoon', done: true, flame: false, your_turn: false } as never] },
  ],
};

const PANEL = {
  today: '2026-11-21T16:00:00.000Z',
  season: { name: 'christmas', look: 'fireside' },
  blocks: {
    calendar: { date: '2026-11-21', events: [], pill: { kind: 'free', label: 'Dad', until: null, until_label: null, text: 'Dad is free' }, synced_at: '2026-11-21T15:58:00.000Z', stale: false, feeds: [{ id: 'work', label: 'Dad · work', person: null, state: 'connected', account_email: null, last_synced_at: '2026-11-21T15:58:00.000Z', last_error: null, stale: false }] },
    pensieve: { status: 'ok', asOf: '2026-11-21T06:00:00.000Z', slides: [{ year: 2018, ago: '8 years ago', people: ['Reeds'], place: null, src: '/api/panel/m/pensieve/asset/sample-1/preview' }] },
    devotions: { plan: 'Gospel of John', day: 3, of: 21, display: 'John 3', question: 'Who came by night?', faces: [{ id: 'u-nora', name: 'Nora', glyph: '🦊', read: true }], paused: false },
    grocery: { needs: 2 },
    owlery: { flights: [{ to: 'Leo' }], broadcasts: [] },
    copywork: { assignments: [{ id: 'c1', user_id: 'u-eli', name: 'Eli', glyph: '🐢', reps_done: 1, reps_assigned: 3 }] },
    christmas: { edition: 2026, familyNumber: 4 },
    tasks: BOARD,
    scriptorium: { people: [{ id: 'u-nora', name: 'Nora', glyph: '🦊', due: 3, mastered: 12, studied_today: { reviews: 5, minutes: 4 } }], verse: { reference: 'John 3:16', text: 'For God so loved the world.' } },
    typing: { week: '2026-W47', top: [{ name: 'Nora', gain: 4 }] },
    telly: { now: '2026-11-21T16:00:00.000Z', day: '2026-11-21', playing: [], pool: null, plex: { configured: true, reachable: true }, line: 'Nothing on the Telly.' },
  },
} as unknown as WallPanel;

const render = (view: 'day' | 'family' | 'house', panel: WallPanel | null = PANEL, focusPerson: string | null = null) =>
  renderToStaticMarkup(createElement(WallViewHost, { view, panel, reload: async () => {}, onHome: NOOP, focusPerson }));

/** Render as a page at `/panel<search>`: only the address tells the kitchen kiosk (`?voice=1`) from any other screen. */
function atAddress<T>(search: string, run: () => T): T {
  const scope = globalThis as { window?: unknown };
  const had = 'window' in scope;
  const before = scope.window;
  scope.window = { location: { search } };
  try { return run(); } finally { if (had) scope.window = before; else delete scope.window; }
}

describe('ISC-29 and ISC-30 each door opens a full-stage view with one Home control', () => {
  for (const view of ['day', 'family', 'house'] as const) {
    test(`open: ${view} renders its root at once, before any read`, () => {
      const html = render(view);
      expect(html).toContain(`data-wall-view-root="${view}"`);
      expect(html).toContain(`wall-view wall-view-${view}`);
      // Nothing waits on the network: with no panel yet the door itself still opens (ISC-197).
      const empty = render(view, null);
      expect(empty).toContain(`data-wall-view-root="${view}"`);
      expect(empty).toContain('wall-view-body');
    });

    test(`home: ${view} carries exactly one Home control, a button`, () => {
      for (const html of [render(view), render(view, null)]) {
        const homes = html.match(/<button[^>]*data-wall-home=""[^>]*>/g) ?? [];
        expect(homes).toHaveLength(1);
        expect(homes[0]).toContain('type="button"');
        expect(html).toContain('HOME</span>');
      }
    });
  }
});

describe('ISC-33 THE DAY opens today\'s calendar with the Pensieve\'s photos and the house list', () => {
  test('day: calendar with its who-is-home line, photos, bread, groceries, post, copywork, stickers', () => {
    const html = render('day');
    expect(html).toContain('class="cal-panel"');
    expect(html).toContain('Dad is free');
    expect(html).toContain('class="pv-panel"');
    expect(html).toContain('class="bread-panel"');
    expect(html).toContain('Groceries · 2 needed');
    expect(html).toContain('An owl is winging its way to Leo');
    expect(html).toContain('The Quill');
  });

  test('day: on the kitchen kiosk (?voice=1), which has no keyboard, the grocery list has no text box', () => {
    const html = atAddress('?voice=1', () => render('day'));
    expect(html).toContain('panel-groceries');
    expect(html).toContain('Groceries · 2 needed');
    expect(html).not.toMatch(/<input|<textarea|<form/);
  });

  test('day: on any other screen that opens /panel the old add box is there', () => {
    for (const search of ['', '?voice=0', '?fixture=busy']) {
      const html = atAddress(search, () => render('day'));
      expect(html, search).toContain('panel-groceries');
      expect(html, search).toMatch(/<form class="row"[^>]*>\s*<input[^>]*name="grocery-item"/);
      expect(html, search).toContain('aria-label="Add a grocery item"');
      expect(html, search).toContain('placeholder="Add an item and press Enter"');
    }
    // With no window at all (this markup render) the screen is not the kiosk either.
    expect(render('day')).toContain('name="grocery-item"');
  });

  test('day: out of the Christmas season the stickers stay off', () => {
    const html = render('day', { ...PANEL, season: { name: 'base' } } as unknown as WallPanel);
    expect(html).not.toContain('data-christmas-wall');
  });
});



describe('ISC-13 each block behind a door is on that door', () => {
  const marks: Record<string, string> = {
    calendar: 'class="cal-panel"', pensieve: 'class="pv-panel"', devotions: 'class="bread-panel"', grocery: 'panel-groceries',
    owlery: 'ow-panel-post', copywork: 'quill-panel', christmas: 'data-christmas-wall', todo: 'class="wall-todo-page"',
    scriptorium: 'wall-remembrall', typing: 'typing', telly: 'telly-panel', map: 'map-panel-full',
  };
  test('reachable: every door names its blocks from the contract, and draws each one', () => {
    const doors = ['day', 'family', 'house'] as const;
    let checked = 0;
    for (const [block, places] of Object.entries(WALL_BLOCK_PLACES)) {
      for (const door of doors) {
        if (!places.includes(door)) continue;
        expect(wallDoorBlocks(door)).toContain(block);
        if (block === 'petcare') continue; // THE DÉISE: his page is there once he has a list (test/petcare.test.ts).
        if (block === 'map' || block === 'christmas') continue; // THE HOUSE's map needs a full map block; its own test below.
        expect(render(door), `${block} behind ${door}`).toContain(marks[block]!);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(4);
  });

  test('reachable: THE HOUSE with no map says so in words instead of an empty stage', () => {
    const html = render('house');
    expect(html).toContain('The Map is not on the wall today.');
  });
});

// ── a pane that holds more than fits ─────────────────────────────────────────

const VIEWS_CSS = readFileSync(new URL('../client/src/wall/wall-views.css', import.meta.url), 'utf8');

describe('ISC-2 a pane never scrolls: it zooms to a readable floor, then pages whole blocks', () => {
  /** A stand-in view: content `natural` px tall (and `wide` px wide) at zoom 1, in a `height` px view. */
  function pane(natural: number, height: number, wide = 800) {
    const style: Record<string, string> = {};
    const zoom = () => Number(style.zoom ?? '1') || 1;
    const box = {
      clientHeight: height,
      clientWidth: 800,
      get scrollHeight() { return Math.max(height, Math.ceil(natural * zoom())); },
      get scrollWidth() { return Math.max(800, Math.ceil(wide * zoom())); },
    };
    const inner = {
      style: {
        get zoom() { return style.zoom ?? ''; },
        set zoom(value: string) { style.zoom = value; },
        setProperty: (name: string, value: string) => { style[name] = value; },
        removeProperty: (name: string) => { delete style[name]; return ''; },
      },
    };
    return { box, inner, style };
  }

  test('a pane that fits as it is draws at full size and publishes no zoom', () => {
    const { box, inner, style } = pane(600, 700);
    expect(fitPage(box, inner as never)).toEqual({ zoom: 1, fits: true });
    expect(style.zoom).toBeUndefined();
    expect(style['--wall-pane-zoom']).toBeUndefined();
  });

  test('a little too tall: zoomed just enough, never below the floor, and the zoom is published to its controls', () => {
    const { box, inner, style } = pane(760, 700);
    const fit = fitPage(box, inner as never);
    expect(fit.fits).toBe(true);
    expect(fit.zoom).toBeLessThan(1);
    expect(fit.zoom).toBeGreaterThanOrEqual(WALL_PANE_MIN_ZOOM);
    expect(Math.ceil(760 * fit.zoom)).toBeLessThanOrEqual(700);
    expect(style['--wall-pane-zoom']).toBe(String(fit.zoom));
  });

  test('the floor keeps 24 px type at 20 px or more', () => {
    expect(24 * WALL_PANE_MIN_ZOOM).toBeGreaterThanOrEqual(20);
  });

  test('far too tall: the zoom stops at the floor and says it does not fit, so the pane pages', () => {
    const { box, inner } = pane(2000, 700);
    expect(fitPage(box, inner as never)).toEqual({ zoom: WALL_PANE_MIN_ZOOM, fits: false });
    // A floor of its own: a drawing that has no rows to page by is drawn smaller still, whole.
    expect(fitPage(box, inner as never, WALL_PANE_LAST_ZOOM).fits).toBe(true);
  });

  test('the paging button says which page is up and turns back to the start from the last', () => {
    expect(panePageWords(0, 3)).toBe('More · page 1 of 3');
    expect(panePageWords(1, 3)).toBe('More · page 2 of 3');
    expect(panePageWords(2, 3)).toBe('Back to the start · page 3 of 3');
  });

  test('a pane wraps each section in a block of its own, draws nothing for an empty one, and no paging button until it needs one', () => {
    const html = renderToStaticMarkup(createElement(WallFit, { label: 'The house list', children: [createElement('p', { key: 'a' }, 'milk'), null, createElement('p', { key: 'b' }, 'eggs')] }));
    expect(html).toContain('class="wall-pane-view"');
    expect(html.match(/class="wall-pane-block"/g) ?? []).toHaveLength(2);
    expect(html).not.toContain('data-wall-pane-more');
    expect(VIEWS_CSS).toMatch(/\.wall-pane-block:empty \{ display: none; \}/);
  });

  test('the paging button is a real 72 px control in the on-ground ink, and the view never scrolls under a finger', () => {
    const button = VIEWS_CSS.match(/\.wall-pane-more\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(button).toContain('height: 72px;');
    expect(button).toContain('color: var(--on-bg);');
    expect(button).toContain('background-color: var(--bg);');
    expect(VIEWS_CSS).toMatch(/\.wall-pane-view \{[^}]*overflow: clip;/);
    const source = readFileSync(new URL('../client/src/wall/views/WallFit.tsx', import.meta.url), 'utf8');
    expect(source).toContain('<button type="button" className="wall-pane-more"');
    // Paging is by whole blocks drawn or not drawn, never by scrolling the view.
    expect(source).not.toContain('scrollTop');
  });
});

// ── rows that never scroll: a girl's card and her open list ──────────────────

