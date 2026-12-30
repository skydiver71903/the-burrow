/**
 * THE DÉISE (Erik, Dec 30: "can the photo section be a random picture of whiskey?"): finds a dog in photos.
 *
 * Runs as its own short-lived process (spotter.ts starts it), so the model's memory goes back when the batch is
 * done and a bad picture can never take the house down. Reads one job per line on stdin, {"id","path"}, and
 * answers one line each: {"id","score","x","y"}: the best dog's score (0 = none) and its middle, in percent of
 * the picture, so the wall can keep him in frame. YOLOX (Apache-2.0, Megvii), trained on COCO; class 16 is "dog".
 *
 *   bun server/modules/petcare/spot-worker.ts <model.onnx>
 */
import { readFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import * as ort from 'onnxruntime-node';

const SIZE = 640;
const CLASSES = 80;
const DOG = 16;

export type Spot = { score: number; x: number; y: number };

/** The picture, shrunk to fit a 640 square from the top left (grey beyond it), as the model was trained: BGR, 0-255. */
export function letterbox(rgba: Uint8Array, w: number, h: number): { input: Float32Array; scale: number } {
  const scale = Math.min(SIZE / w, SIZE / h);
  const nw = Math.round(w * scale);
  const nh = Math.round(h * scale);
  const input = new Float32Array(3 * SIZE * SIZE).fill(114);
  const plane = SIZE * SIZE;
  for (let y = 0; y < nh; y++) {
    const sy = Math.max(0, Math.min(h - 1, (y + 0.5) / scale - 0.5));
    const y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < nw; x++) {
      const sx = Math.max(0, Math.min(w - 1, (x + 0.5) / scale - 0.5));
      const x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), fx = sx - x0;
      const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const top = rgba[a + ch]! * (1 - fx) + rgba[b + ch]! * fx;
        const low = rgba[c + ch]! * (1 - fx) + rgba[d + ch]! * fx;
        input[(2 - ch) * plane + y * SIZE + x] = top * (1 - fy) + low * fy;
      }
    }
  }
  return { input, scale };
}

/** The best dog in the model's raw answer (its boxes are offsets on three grids). */
export function bestDog(out: Float32Array, w: number, h: number, scale: number): Spot {
  const width = 5 + CLASSES;
  let best: Spot = { score: 0, x: 50, y: 50 };
  let row = 0;
  for (const stride of [8, 16, 32]) {
    const cells = SIZE / stride;
    for (let gy = 0; gy < cells; gy++) {
      for (let gx = 0; gx < cells; gx++, row++) {
        const at = row * width;
        const score = out[at + 4]! * out[at + 5 + DOG]!;
        if (score <= best.score) continue;
        const cx = ((out[at]! + gx) * stride) / scale;
        const cy = ((out[at + 1]! + gy) * stride) / scale;
        const pct = (v: number, of: number) => Math.max(0, Math.min(100, Math.round((v / of) * 100)));
        best = { score: Math.round(score * 1000) / 1000, x: pct(cx, w), y: pct(cy, h) };
      }
    }
  }
  return best;
}

if (import.meta.main) {
  const model = process.argv[2];
  if (!model) { console.error('Usage: spot-worker.ts <model.onnx>'); process.exit(1); }
  const session = await ort.InferenceSession.create(model, { intraOpNumThreads: 1, interOpNumThreads: 1 });
  for await (const line of console) {
    if (!line.trim()) continue;
    const job = JSON.parse(line) as { id: string; path: string };
    try {
      const { data, width, height } = jpeg.decode(readFileSync(job.path), { useTArray: true, maxMemoryUsageInMB: 512, maxResolutionInMP: 60 });
      const { input, scale } = letterbox(data, width, height);
      const answer = await session.run({ [session.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) });
      const spot = bestDog(answer[session.outputNames[0]!]!.data as Float32Array, width, height, scale);
      console.log(JSON.stringify({ id: job.id, ...spot }));
    } catch (error) {
      console.log(JSON.stringify({ id: job.id, error: error instanceof Error ? error.message.slice(0, 120) : 'unreadable' }));
    }
  }
}
