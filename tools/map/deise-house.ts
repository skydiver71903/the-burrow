// THE DÉISE: draws the family's own house for the Map, in place of the original project's sample
// house, from the floor plan Erik sketched and approved on 2026-12-04 (the canvas mockup, both
// floors). One set of shapes feeds every file the Map reads, so they can never disagree:
//
//   server/modules/map/plan.ts            MAP_PLAN: rooms (polygon, centre, crop), doors, stairs, furniture
//   client/src/wall/map/plan-ink.ts       PLAN_INK: the wall's strokes, in drawing order
//   client/public/map/plan/f1.svg, f2.svg the plan as plain SVG (the same shapes, shape for shape)
//   client/public/map/plan/rooms/<id>.svg each room's crop of its floor
//   /tmp/deise-etch-f1.svg, f2.svg        the plan with its small words, for tools/map/deise-raster.py
//
// usage: bun tools/map/deise-house.ts && bun tools/map/plan-still.ts && python3 tools/map/deise-raster.py
//
// Units: the sketch's own (the mockup's), turned into the plan's 1067 px canvas by P(). The canvas
// keeps the sample's scale (40 px to the metre), so the house reads as about 13 m by 22 m.
import { fileURLToPath } from 'node:url';
import { mkdirSync, rmSync } from 'node:fs';

const root = fileURLToPath(new URL('../../', import.meta.url));

const K = 1.45;
const X0 = 200;
const Y0 = 100;
const r1 = (v: number) => Math.round(v * 10) / 10;
const px = (x: number) => r1(X0 + (x - 325) * K);
const py = (y: number) => r1(Y0 + (y - 55) * K);
type Pt = { x: number; y: number };
const P = (x: number, y: number): Pt => ({ x: px(x), y: py(y) });

// Upstairs, laid over the same footprint from the second sketch (map_mock.py's fx / fy).
const fx = (x: number) => r1(325 + (x - 320) * 358 / 373);
const fy = (y: number) => r1(55 + (y - 40) * 598 / 613);
const W2 = 485.3; const B2 = 211.1; const MG = 335; const GO = 523.2;

type Tone = 'wall' | 'rail' | 'window' | 'furniture' | 'faint';
type Shape = {
  tag: 'path' | 'rect' | 'circle' | 'ellipse';
  d?: string; x?: number; y?: number; width?: number; height?: number; rx?: number; ry?: number;
  cx?: number; cy?: number; r?: number;
  tone: Tone; w: number; fill?: true; cap?: string; wall?: string; main?: true; at: number;
};
const WIDTH: Record<Tone, number> = { wall: 5, rail: 1.25, window: 2.5, furniture: 1.7, faint: 1.5 };

class Floor {
  shapes: Shape[] = [];
  words: { x: number; y: number; text: string; anchor: string }[] = [];
  line(pts: [number, number][], tone: Tone, wall?: string, closed = false): void {
    const p = pts.map(([x, y]) => P(x, y));
    const d = 'M' + p.map((q) => `${q.x} ${q.y}`).join('L') + (closed ? 'Z' : '');
    const at = Math.min(...p.map((q) => q.y));
    this.shapes.push({ tag: 'path', d, tone, w: WIDTH[tone], at, ...(tone === 'wall' ? { cap: 'square', main: true as const } : {}), ...(wall ? { wall } : {}) });
  }
  rect(x: number, y: number, w: number, h: number, tone: Tone = 'furniture', rx = 0, fill = false): void {
    const a = P(x, y);
    this.shapes.push({ tag: 'rect', x: a.x, y: a.y, width: r1(w * K), height: r1(h * K), ...(rx ? { rx: r1(rx * K), ry: r1(rx * K) } : {}),
      tone, w: WIDTH[tone], ...(fill ? { fill: true as const } : {}), ...(tone === 'furniture' ? { cap: 'round' } : {}), at: a.y });
  }
  circle(x: number, y: number, r: number, tone: Tone = 'furniture'): void {
    const a = P(x, y);
    this.shapes.push({ tag: 'circle', cx: a.x, cy: a.y, r: r1(r * K), tone, w: WIDTH[tone], ...(tone === 'furniture' ? { cap: 'round' } : {}), at: r1(a.y - r * K) });
  }
  ellipse(x: number, y: number, rx: number, ry: number): void {
    const a = P(x, y);
    this.shapes.push({ tag: 'ellipse', cx: a.x, cy: a.y, rx: r1(rx * K), ry: r1(ry * K), tone: 'furniture', w: WIDTH.furniture, cap: 'round', at: r1(a.y - ry * K) });
  }
  /** A door: its leaf from the hinge, and its quarter swing in the form the footprints read (marks.ts planDoorSwings). */
  door(h: [number, number], leaf: [number, number], end: [number, number]): void {
    const H = P(...h); const L = P(...leaf); const E = P(...end);
    const r = r1(Math.hypot(H.x - L.x, H.y - L.y));
    const sweep = (L.x - H.x) * (E.y - H.y) - (L.y - H.y) * (E.x - H.x) > 0 ? 1 : 0;
    this.shapes.push({ tag: 'path', d: `M${H.x} ${H.y}L${L.x} ${L.y}`, tone: 'rail', w: 1.667, at: Math.min(H.y, L.y) });
    this.shapes.push({ tag: 'path', d: `M${L.x} ${L.y}A${r} ${r} 0 0 ${sweep} ${E.x} ${E.y}`, tone: 'rail', w: 0.917, at: Math.min(L.y, E.y) });
  }
  window(x1: number, y1: number, x2: number, y2: number): void {
    this.line([[x1, y1], [x2, y2]], 'window');
  }
  word(x: number, y: number, text: string, anchor = 'middle'): void {
    const a = P(x, y); this.words.push({ x: a.x, y: a.y, text, anchor });
  }
}

// ------------------------------------------------------------------ the ground floor
const f1 = new Floor();
f1.line([[398, 653], [683, 653], [683, 310]], 'wall', 'f1-south-east');
f1.line([[683, 195], [683, 126]], 'wall', 'f1-east-dining');
f1.line([[683, 72], [683, 55], [600, 55]], 'wall', 'f1-north-east');
f1.line([[420, 55], [325, 55], [325, 653], [352, 653]], 'wall', 'f1-west');
f1.line([[325, 160], [380, 160]], 'wall', 'f1-kitchen-dining-a');
f1.line([[440, 160], [683, 160]], 'wall', 'f1-kitchen-dining-b');
f1.line([[325, 345], [385, 345]], 'wall', 'f1-dining-living-a');
f1.line([[628, 345], [683, 345]], 'wall', 'f1-dining-living-b');
f1.window(420, 55, 600, 55);   // the kitchen window, over the sink
f1.window(683, 195, 683, 310); // the dining room window
f1.door([683, 126], [629, 126], [683, 72]); // the back door into the kitchen
f1.door([352, 653], [352, 607], [398, 653]); // the front door into the living room
// the arch between the dining room and the living room
{
  const a = P(385, 345); const b = P(628, 345);
  f1.shapes.push({ tag: 'path', d: `M${a.x} ${a.y}Q${r1((a.x + b.x) / 2)} ${r1(a.y - 26)} ${b.x} ${b.y}`, tone: 'faint', w: 1.5, at: r1(a.y - 26) });
}
// the stairs up, in the living room's left side
f1.rect(330, 349, 50, 223, 'rail');
for (let y = 363; y < 572; y += 14) f1.line([[330, y], [380, y]], 'rail');
f1.line([[355, 560], [355, 365]], 'rail');
f1.line([[348, 375], [355, 365], [362, 375]], 'rail');
f1.word(355, 586, 'UP');
// kitchen: the counter along the north wall, the sink under the window
f1.rect(330, 60, 350, 22);
f1.rect(476, 63, 46, 17, 'furniture', 5);
f1.circle(499, 71.5, 2);
// dining: the table lengthwise, three chairs down each side, the sideboard, the piano on the left wall
f1.rect(488, 192, 64, 124, 'furniture', 4);
for (const cy of [212, 254, 296]) { f1.rect(474, cy - 9, 11, 18); f1.rect(555, cy - 9, 11, 18); }
f1.rect(480, 166, 135, 16);
f1.rect(328, 208, 22, 92);
for (let ky = 212; ky < 298; ky += 7) f1.line([[350, ky], [356, ky]], 'furniture');
f1.rect(364, 234, 12, 40);
f1.word(372, 318, 'PIANO');
// living: the Sony TV on the right wall, the sofa facing it, a low table between
f1.rect(668, 500, 10, 80);
f1.word(655, 544, 'TV', 'end');
f1.rect(440, 478, 44, 128, 'furniture', 6);
f1.rect(440, 478, 14, 128, 'furniture', 4);
f1.rect(530, 515, 40, 50, 'furniture', 3);
// the fence along the back and the right side, its posts every so often
f1.line([[322, 12], [797, 12], [797, 690]], 'faint');
for (let x = 330; x < 797; x += 40) f1.rect(x - 2, 10, 4, 4, 'rail', 0, true);
for (let y = 40; y < 690; y += 40) f1.rect(795, y - 2, 4, 4, 'rail', 0, true);

// ------------------------------------------------------------------ upstairs
const f2 = new Floor();
f2.line([[325, 55], [683, 55], [683, 653], [325, 653]], 'wall', 'f2-outer', true);
f2.line([[W2, 55], [W2, fy(60)]], 'wall', 'f2-closet-master-a');
f2.line([[W2, fy(92)], [W2, fy(218)]], 'wall', 'f2-closet-master-b');
f2.line([[W2, fy(280)], [W2, MG]], 'wall', 'f2-hall-master');
f2.line([[325, fy(112)], [W2, fy(112)]], 'wall', 'f2-closet-bath');
f2.line([[325, B2], [fx(330), B2]], 'wall', 'f2-bath-hall-a');
f2.line([[fx(393), B2], [W2, B2]], 'wall', 'f2-bath-hall-b');
f2.line([[W2, MG], [683, MG]], 'wall', 'f2-master-guest');
f2.line([[W2, MG], [W2, fy(440)]], 'wall', 'f2-hall-guest-a');
f2.line([[W2, fy(505)], [W2, GO]], 'wall', 'f2-hall-guest-b');
f2.line([[W2, GO], [683, GO]], 'wall', 'f2-guest-office');
f2.line([[325, GO], [fx(410), GO]], 'wall', 'f2-hall-office');
f2.door([W2, fy(280)], [r1(W2 + fy(280) - fy(218)), fy(280)], [W2, fy(218)]); // master
f2.door([W2, fy(505)], [r1(W2 + fy(505) - fy(440)), fy(505)], [W2, fy(440)]); // guest
f2.door([fx(410), GO], [fx(410), r1(GO + (W2 - fx(410)))], [W2, GO]);       // office
// the stairs coming up from the living room
f2.rect(325, fy(238), r1(fx(398) - 325), r1(GO - fy(238)), 'rail');
for (let y = fy(238) + 14; y < GO; y += 14) f2.line([[325, r1(y)], [fx(398), r1(y)]], 'rail');
{
  const mx = r1((325 + fx(398)) / 2);
  f2.line([[mx, r1(fy(238) + 12)], [mx, r1(GO - 14)]], 'rail');
  f2.line([[mx - 7, r1(GO - 24)], [mx, r1(GO - 14)], [mx + 7, r1(GO - 24)]], 'rail');
  f2.word(mx, r1(fy(238) - 6), 'DOWN');
}
// closet: a hanging rail
f2.line([[335, fy(60)], [470, fy(60)]], 'furniture');
for (let x = 345; x < 470; x += 12) f2.line([[x, r1(fy(60) - 4)], [x, r1(fy(60) + 4)]], 'furniture');
// bathroom: the shower along the top, the toilet in the right-hand corner
f2.rect(329, r1(fy(112) + 4), 120, 34);
f2.circle(389, r1(fy(112) + 21), 3);
f2.rect(466, r1(B2 - 38), 14, 30, 'furniture', 2);
f2.ellipse(452, r1(B2 - 23), 10, 8);
// beds, head on the north wall, with nightstands
const bed = (x: number, y: number, w: number, l: number) => {
  f2.rect(x, y, w, l, 'furniture', 3);
  f2.rect(x + 4, y + 4, r1(w / 2 - 6), 14, 'furniture', 3);
  f2.rect(r1(x + w / 2 + 2), y + 4, r1(w / 2 - 6), 14, 'furniture', 3);
  f2.line([[x, r1(y + l * .36)], [x + w, r1(y + l * .36)]], 'furniture');
};
bed(546, 61, 80, 108); f2.rect(526, 61, 16, 16); f2.rect(630, 61, 16, 16);
bed(552, MG + 6, 70, 98); f2.rect(534, MG + 6, 14, 14);
// office: a desk on the east wall, another in the bottom-left corner along the south wall
f2.rect(652, GO + 22, 26, 78, 'furniture', 2);
f2.rect(330, 622, 92, 26, 'furniture', 2);

// ------------------------------------------------------------------ rooms
type Room = { id: string; label: string; floor: 1 | 2; poly: [number, number][]; centre?: [number, number] };
export const DEISE_ROOMS: Room[] = [
  { id: 'kitchen', label: 'Kitchen', floor: 1, poly: [[325, 55], [683, 55], [683, 160], [325, 160]] },
  { id: 'dining', label: 'Dining Room', floor: 1, poly: [[325, 160], [683, 160], [683, 345], [325, 345]] },
  { id: 'living', label: 'Living Room', floor: 1, poly: [[325, 345], [683, 345], [683, 653], [325, 653]], centre: [560, 430] },
  { id: 'yard', label: 'The Yard', floor: 1, poly: [[322, 12], [797, 12], [797, 690], [683, 690], [683, 55], [322, 55]], centre: [745, 520] },
  { id: 'closet', label: 'Closet', floor: 2, poly: [[325, 55], [W2, 55], [W2, fy(112)], [325, fy(112)]] },
  { id: 'bath', label: 'Bathroom', floor: 2, poly: [[325, fy(112)], [W2, fy(112)], [W2, B2], [325, B2]] },
  { id: 'hall', label: 'Hall', floor: 2, poly: [[325, B2], [W2, B2], [W2, GO], [325, GO]], centre: [442, 400] },
  { id: 'master', label: 'Master Bedroom', floor: 2, poly: [[W2, 55], [683, 55], [683, MG], [W2, MG]] },
  { id: 'guest', label: 'Guest Room', floor: 2, poly: [[W2, MG], [683, MG], [683, GO], [W2, GO]] },
  { id: 'office', label: 'Office', floor: 2, poly: [[325, GO], [683, GO], [683, 653], [325, 653]] },
];

function roomGeometry(room: Room) {
  const polygon = room.poly.map(([x, y]) => P(x, y));
  const xs = polygon.map((p) => p.x); const ys = polygon.map((p) => p.y);
  const crop = { x: Math.min(...xs), y: Math.min(...ys), w: r1(Math.max(...xs) - Math.min(...xs)), h: r1(Math.max(...ys) - Math.min(...ys)) };
  const centre = room.centre ? P(...room.centre) : { x: r1(crop.x + crop.w / 2), y: r1(crop.y + crop.h / 2) };
  return { floor: room.floor, polygon, center: centre, crop };
}

// metres, the way MAP_PLAN keeps furniture and doors: x = px / 40 - 13.35
const mx = (x: number) => Math.round((px(x) / 40 - 13.35) * 100) / 100;
const mz = (y: number) => Math.round((py(y) / 40 - 13.35) * 100) / 100;
const plan = {
  canvas: { width: 1067, height: 1067, scale: 40, minX: -13.35, minZ: -13.35 },
  floors: { 1: { image: '/map/flat-f1.webp' }, 2: { image: '/map/flat-f2.webp' } },
  rooms: Object.fromEntries(DEISE_ROOMS.map((r) => [r.id, roomGeometry(r)])),
  openings: {
    1: [
      { id: 'front_door', kind: 'door', x: mx(375), z: mz(653), w: 1.2, yaw: 0, wall: 'f1-south-east' },
      { id: 'back_door', kind: 'door', x: mx(683), z: mz(99), w: 1.1, yaw: 90, wall: 'f1-east-dining' },
    ],
    2: [],
  },
  stairOpening: {
    1: [P(330, 349), P(380, 349), P(380, 572), P(330, 572)],
    2: [P(325, fy(238)), P(fx(398), fy(238)), P(fx(398), GO), P(325, GO)],
  },
  furniture: {
    1: [
      { id: 'stairs', kind: 'stairs', x: mx(355), z: mz(460.5), w: 1.8, d: 8.1 },
      { id: 'tv', kind: 'tv', x: mx(673), z: mz(540), w: 0.4, d: 2.9 },
      { id: 'kitchen-counter', kind: 'counter', x: mx(505), z: mz(71), w: 12.7, d: 0.8 },
      { id: 'dining-table', kind: 'table', x: mx(520), z: mz(254), w: 2.3, d: 4.5 },
      { id: 'piano', kind: 'piano', x: mx(342), z: mz(254), w: 1.0, d: 3.3 },
    ],
    2: [
      { id: 'stairs', kind: 'stairs', x: mx((325 + fx(398)) / 2), z: mz((fy(238) + GO) / 2), w: 2.7, d: 10.0 },
    ],
  },
  sourceRoomMap: {
    1: Object.fromEntries(DEISE_ROOMS.filter((r) => r.floor === 1).map((r) => [r.id, r.id])),
    2: Object.fromEntries(DEISE_ROOMS.filter((r) => r.floor === 2).map((r) => [r.id, r.id])),
  },
};

// ------------------------------------------------------------------ writers
const json = (v: unknown) => JSON.stringify(v, null, 2);
await Bun.write(`${root}server/modules/map/plan.ts`,
  `/** THE DÉISE: the family's own house, Erik's two sketches (approved 2026-12-04). Generated by tools/map/deise-house.ts; do not edit by hand. */\nexport const MAP_PLAN = ${json(plan)} as const;\n`);

const inkLine = (s: Shape) => '    ' + JSON.stringify(s) + ',';
await Bun.write(`${root}client/src/wall/map/plan-ink.ts`, `/**
 * The plan ink for the wall's Map: every visible stroke of client/public/map/plan/f1.svg and
 * f2.svg, so the floor can draw them one by one (run ISA burrow-wall-map, ISC-2).
 * THE DÉISE: the family's own house, generated by tools/map/deise-house.ts; do not edit by hand.
 */
export type PlanInkTone = 'wall' | 'rail' | 'window' | 'furniture' | 'faint';
export type PlanInkShape = {
  tag: 'path' | 'rect' | 'circle' | 'ellipse';
  d?: string; x?: number; y?: number; width?: number; height?: number;
  rx?: number; ry?: number; cx?: number; cy?: number; r?: number;
  transform?: string;
  tone: PlanInkTone;
  /** stroke-width in canvas units */
  w: number;
  fill?: true;
  cap?: string;
  wall?: string;
  main?: true;
  at: number;
};

export const PLAN_INK: Record<1 | 2, readonly PlanInkShape[]> = {
  1: [
${f1.shapes.map(inkLine).join('\n')}
  ],
  2: [
${f2.shapes.map(inkLine).join('\n')}
  ],
};
`);

const COLOUR: Record<Tone, string> = { wall: '#2d2923', rail: '#625647', window: '#5b7a8c', furniture: '#625647', faint: '#8a7d6b' };
function svgShape(s: Shape): string {
  const stroke = `stroke="${COLOUR[s.tone]}" stroke-width="${s.w}"${s.cap ? ` stroke-linecap="${s.cap}"` : ''}`;
  const fill = s.fill ? `fill="${COLOUR[s.tone]}"` : 'fill="none"';
  const wall = s.wall ? ` data-wall="${s.wall}"` : '';
  if (s.tag === 'path') return `<path${wall} ${fill} ${stroke} d="${s.d}"/>`;
  if (s.tag === 'rect') return `<rect ${fill} ${stroke} x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}"${s.rx ? ` rx="${s.rx}" ry="${s.ry}"` : ''}/>`;
  if (s.tag === 'circle') return `<circle ${fill} ${stroke} cx="${s.cx}" cy="${s.cy}" r="${s.r}"/>`;
  return `<ellipse ${fill} ${stroke} cx="${s.cx}" cy="${s.cy}" rx="${s.rx}" ry="${s.ry}"/>`;
}
function planSvg(floor: Floor, viewBox = '0 0 1067 1067', size = 'width="1067" height="1067"', words = false): string {
  const text = words
    ? floor.words.map((w) => `<text x="${w.x}" y="${w.y}" text-anchor="${w.anchor}" font-family="Georgia, serif" font-size="13" letter-spacing="2" fill="#625647">${w.text}</text>`).join('\n') + '\n'
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="${viewBox}">\n<rect x="0" y="0" width="1067" height="1067" fill="#f7f1e6"/>\n${floor.shapes.map(svgShape).join('\n')}\n${text}</svg>\n`;
}
mkdirSync(`${root}client/public/map/plan/rooms`, { recursive: true });
await Bun.write(`${root}client/public/map/plan/f1.svg`, planSvg(f1));
await Bun.write(`${root}client/public/map/plan/f2.svg`, planSvg(f2));
await Bun.write('/tmp/deise-etch-f1.svg', planSvg(f1, undefined, undefined, true));
await Bun.write('/tmp/deise-etch-f2.svg', planSvg(f2, undefined, undefined, true));
// each room's crop of its floor; the sample house's room files go
const keep = new Set(DEISE_ROOMS.map((r) => r.id));
for (const f of (await Array.fromAsync(new Bun.Glob('*.svg').scan(`${root}client/public/map/plan/rooms`)))) {
  if (!keep.has(f.replace(/\.svg$/, ''))) rmSync(`${root}client/public/map/plan/rooms/${f}`);
}
for (const room of DEISE_ROOMS) {
  const g = roomGeometry(room);
  await Bun.write(`${root}client/public/map/plan/rooms/${room.id}.svg`,
    planSvg(room.floor === 1 ? f1 : f2, `${g.crop.x} ${g.crop.y} ${g.crop.w} ${g.crop.h}`, `width="${g.crop.w}" height="${g.crop.h}"`));
}
await Bun.write('/tmp/deise-rooms.json', json(DEISE_ROOMS.map((r) => ({ id: r.id, floor: r.floor, crop: roomGeometry(r).crop }))));
console.log(`plan: ${DEISE_ROOMS.length} rooms; ink: ${f1.shapes.length} + ${f2.shapes.length} strokes`);
