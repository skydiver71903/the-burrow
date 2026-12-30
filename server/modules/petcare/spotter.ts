/**
 * THE DÉISE (Erik, 2026-12-30): goes through the family's iCloud album once for photos with a dog in them, then
 * looks at new ones as they arrive. Everything happens on the box: the model (YOLOX-m, Apache-2.0) is fetched once
 * into var/, checked against its fingerprint, and run by a short-lived helper process (spot-worker.ts), a few photos
 * at a time. It sees "a dog", not whose; the phone page lets people take wrong ones out and put missed ones in.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { DB } from '../../db.ts';
import { icloudIds, icloudImage } from '../pensieve/icloud.ts';

/** From this score a photo counts as his. In a trial of labelled pictures it kept 11 of 12 dogs and none of 5 cats. */
export const DOG_SCORE = 0.3;
const MODEL_URL = 'https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_m.onnx';
const MODEL_SHA = '21ff6cfdeb53b013bac2249599e55f00bff3cfdfdab37ed7a4620818c1d15b3f';
const BATCH = 25;
const EVERY_MS = 10 * 60_000;
const FIRST_MS = 60_000;

function modelFile(): string {
  const dbFile = process.env.BURROW_DB ?? join(import.meta.dir, '..', '..', '..', 'var', 'burrow.sqlite');
  return join(dirname(dbFile), 'models', 'yolox_m.onnx');
}

/** The model, fetched the first time. Bytes that aren't exactly the ones chosen are thrown away. */
async function model(): Promise<string> {
  const file = process.env.BURROW_DOG_MODEL ?? modelFile();
  if (existsSync(file)) return file;
  const res = await fetch(MODEL_URL, { signal: AbortSignal.timeout(10 * 60_000) });
  if (!res.ok) throw new Error(`the dog-spotter could not be fetched (${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== MODEL_SHA) throw new Error('the dog-spotter that arrived is not the one expected');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.part`, bytes);
  renameSync(`${file}.part`, file);
  return file;
}

export type Seen = { id: string; score?: number; x?: number; y?: number; error?: string };

async function look(modelPath: string, jobs: readonly { id: string; path: string }[]): Promise<Seen[]> {
  const child = Bun.spawn(['nice', '-n', '15', process.execPath, join(import.meta.dir, 'spot-worker.ts'), modelPath], {
    stdin: new Blob([jobs.map((j) => JSON.stringify(j)).join('\n') + '\n']), stdout: 'pipe', stderr: 'pipe', timeout: 5 * 60_000,
  });
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  const seen = out.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as Seen);
  if (!seen.length) throw new Error(`the dog-spotter stopped: ${err.trim().split('\n').pop()?.slice(0, 160) || `code ${child.exitCode}`}`);
  return seen;
}

/** Looks at every photo not looked at yet. A photo that couldn't be fetched is left for the next round. */
export async function scan(db: DB, picture: typeof icloudImage = icloudImage): Promise<{ looked: number; dogs: number }> {
  // Nobody to look for until an animal has a plan.
  if (!db.query('SELECT 1 FROM petcare_plans LIMIT 1').get()) return { looked: 0, dogs: 0 };
  const done = new Set(db.query<{ photo_id: string }, []>('SELECT photo_id FROM petcare_scan').all().map((r) => r.photo_id));
  const todo = icloudIds().filter((id) => !done.has(id));
  if (!todo.length) return { looked: 0, dogs: 0 };
  const modelPath = await model();
  let looked = 0;
  let dogs = 0;
  for (let i = 0; i < todo.length; i += BATCH) {
    const dir = mkdtempSync(join(tmpdir(), 'deise-dogs-'));
    try {
      const jobs: { id: string; path: string }[] = [];
      for (const id of todo.slice(i, i + BATCH)) {
        const got = await picture(db, id, 'preview').catch(() => null);
        if (!got) continue;
        const path = join(dir, `${id}.jpg`);
        writeFileSync(path, got.bytes);
        jobs.push({ id, path });
      }
      if (!jobs.length) continue;
      for (const s of await look(modelPath, jobs)) {
        // A picture it can't read counts as looked at, with no dog: someone can still put it in by hand.
        const score = s.score ?? 0;
        db.query('INSERT OR REPLACE INTO petcare_scan (photo_id, score, x, y) VALUES (?, ?, ?, ?)').run(s.id, score, s.x ?? null, s.y ?? null);
        looked++;
        if (score >= DOG_SCORE) dogs++;
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  console.log(`Dog photos · looked at ${looked}, ${dogs} with a dog`);
  return { looked, dogs };
}

let running = false;
export function startSpotter(db: DB): void {
  const go = () => {
    if (running) return;
    running = true;
    scan(db).catch((error) => console.log(`Dog photos · ${error instanceof Error ? error.message : error}`)).finally(() => { running = false; });
  };
  setTimeout(go, FIRST_MS).unref?.();
  setInterval(go, EVERY_MS).unref?.();
}
