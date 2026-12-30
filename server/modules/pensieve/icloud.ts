/**
 * THE DÉISE: photos from an iCloud shared album (Erik, 2026-12-12).
 *
 * The family adds photos to one shared album ("Anyone with the Link") from their
 * phones; the box reads it the way Apple's own album page does (photos.icloud.com,
 * studied from a saved session on Dec 12): CloudKit's public "resolve" turns the
 * link's key into the album's zone and a 20-minute anonymous pass, then pages of
 * "CPLAssetAndMasterByAddedDate" list every item with Apple's ready-made sizes
 * (a 360 px thumb, a ~1536 px "medium" JPEG, the original), each a signed download
 * link that lasts about an hour. No login and no key: only the album's own link.
 *
 * BURROW_ICLOUD_ALBUM (the album's link, or just its key) turns it on, in place of
 * Immich when Immich isn't set. The list is read every 30 minutes and kept in
 * var/icloud-album.json (a cache: Apple holds the album, not the Déise); the wall's
 * pictures are fetched when first shown and kept in Pensieve's picture cache.
 *
 * Each day (in four six-hour turns) the wall shows up to 24 photos: first any taken
 * on this date in other years, then a shuffle of the rest. Videos are left out.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DB } from '../../db.ts';
import { dayOf, tz } from '../calendar/time.ts';
import { cacheKey, cacheRead, cacheWrite, imageType } from './cache.ts';
import { agoWords, uuid, type StoredItem } from './items.ts';

// BURROW_ICLOUD_API is for tests only: a stand-in for Apple, whose partitions and picture links are then trusted as given.
const TEST_API = process.env.BURROW_ICLOUD_API?.trim() || null;
const API = TEST_API ?? 'https://ckdatabasews.icloud.com/database/1/com.apple.photos.cloud/production';
const BUILD = '2642Build18';
const POLL_MS = 30 * 60_000;
const PAGE = 200; // records per page: a master and its asset each count
const MAX_ITEMS = 5000;
const SHOW = 2000; // the whole album (Erik, 2026-12-12: "that link has like 350 photos")

export type AlbumItem = {
  id: string; // the asset's record name, lower-cased (a UUID)
  takenAt: number; // ms
  w: number; h: number;
  medium: string | null; // signed link to the ~1536 px JPEG
  thumb: string | null; // signed link to the 360 px JPEG
};
type Album = { key: string; title: string | null; asOf: string; expires: number; items: AlbumItem[] };

/** The album's key, from its link (photos.icloud.com/shared/album/<key>) or the key itself. */
export function icloudAlbumKey(): string | null {
  const raw = process.env.BURROW_ICLOUD_ALBUM?.trim();
  if (!raw) return null;
  const key = /\/shared\/album\/([A-Za-z0-9_-]{10,64})/.exec(raw)?.[1] ?? (/^[A-Za-z0-9_-]{10,64}$/.test(raw) ? raw : null);
  return key;
}

/** Beside the database, in var/ (bind-mounted on the box, so it lasts a rebuild). */
function albumFile(): string {
  const dbFile = process.env.BURROW_DB ?? join(import.meta.dir, '..', '..', '..', 'var', 'burrow.sqlite');
  return join(dirname(dbFile), 'icloud-album.json');
}

let album: Album | null = null;
let flight: Promise<void> | null = null;

function loadKept(): Album | null {
  if (album) return album;
  try {
    const kept = JSON.parse(readFileSync(albumFile(), 'utf8')) as Album;
    if (kept && kept.key === icloudAlbumKey() && Array.isArray(kept.items)) album = kept;
  } catch { /* none kept yet */ }
  return album;
}

async function post(url: string, body: unknown): Promise<unknown> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'text/plain;charset=UTF-8', origin: 'https://photos.icloud.com', referer: 'https://photos.icloud.com/' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`iCloud answered ${res.status}`);
  return res.json();
}

type Field = { value?: unknown };
type CkRecord = { recordName?: string; recordType?: string; fields?: Record<string, Field> };
const num = (f: Field | undefined) => (typeof f?.value === 'number' ? f.value : 0);
const link = (f: Field | undefined) => {
  const url = (f?.value as { downloadURL?: unknown } | undefined)?.downloadURL;
  return typeof url === 'string' && (url.startsWith('https://') || (!!TEST_API && url.startsWith('http://'))) ? url.replace('${f}', 'public.jpeg') : null;
};

/** One page of the album as items (exported for the test). Masters carry the sizes; an edited asset carries its own. */
export function albumItemsFrom(records: readonly CkRecord[]): AlbumItem[] {
  const masters = new Map<string, CkRecord>();
  for (const r of records) if (r.recordType === 'CPLMaster' && r.recordName) masters.set(r.recordName, r);
  const out: AlbumItem[] = [];
  for (const a of records) {
    if (a.recordType !== 'CPLAsset' || !a.fields) continue;
    const id = uuid(a.recordName);
    const masterName = (a.fields.masterRef?.value as { recordName?: string } | undefined)?.recordName;
    const m = masterName ? masters.get(masterName)?.fields : undefined;
    if (!id || !m || num(a.fields.isHidden) || num(a.fields.isDeleted)) continue;
    const type = typeof m.itemType?.value === 'string' ? m.itemType.value : '';
    if (!/^public\.(jpeg|heic|png|heif|tiff)$/.test(type)) continue; // photos only: no videos
    const edited = !!a.fields.resJPEGMedRes || !!a.fields.resJPEGFullRes;
    const medium = (edited && (link(a.fields.resJPEGMedRes) ?? link(a.fields.resJPEGFullRes))) || link(m.resJPEGMedRes) || link(m.resJPEGFullRes);
    const thumb = (edited && link(a.fields.resJPEGThumbRes)) || link(m.resJPEGThumbRes);
    const w = num(edited ? a.fields.resJPEGMedWidth : undefined) || num(m.resJPEGMedWidth) || num(m.resOriginalWidth);
    const h = num(edited ? a.fields.resJPEGMedHeight : undefined) || num(m.resJPEGMedHeight) || num(m.resOriginalHeight);
    const takenAt = num(a.fields.assetDate) || num(m.originalCreationDate) || num(a.fields.addedDate);
    if (!medium && !thumb) continue;
    out.push({ id, takenAt, w, h, medium, thumb });
  }
  return out;
}

/** Read the whole album from Apple (resolve, then page through). */
async function readAlbum(key: string): Promise<Album> {
  const resolved = await post(
    `${API}/public/records/resolve?remapEnums=true&getCurrentSyncToken=true&clientBuildNumber=${BUILD}&clientMasteringNumber=${BUILD}&sharing_url_key=${key}`,
    { shortGUIDs: [{ value: key }] },
  ) as { results?: { zoneID?: unknown; anonymousPublicAccess?: { token?: string; databasePartition?: string; tokenTTL?: number }; share?: { fields?: Record<string, Field> } }[] };
  const r = resolved.results?.[0];
  const pass = r?.anonymousPublicAccess;
  if (!r?.zoneID || !pass?.token || !pass.databasePartition || (!TEST_API && !/^https:\/\/p\d+-ckdatabasews\.icloud\.com(:443)?$/.test(pass.databasePartition))) {
    throw new Error('the album link did not open (is it still shared with "Anyone with the Link"?)');
  }
  const base = `${TEST_API ? TEST_API.replace(/\/production$/, '') + '/production' : `${pass.databasePartition.replace(/:443$/, '')}/database/1/com.apple.photos.cloud/production`}/shared/records/query`
    + `?remapEnums=true&getCurrentSyncToken=true&sharing_url_key=${key}&publicAccessAuthToken=${encodeURIComponent(pass.token)}`
    + `&clientBuildNumber=${BUILD}&clientMasteringNumber=${BUILD}&clientId=${crypto.randomUUID()}`;
  const items: AlbumItem[] = [];
  for (let rank = 0; rank < MAX_ITEMS;) {
    const page = await post(base, {
      query: {
        recordType: 'CPLAssetAndMasterByAddedDate',
        filterBy: [
          { fieldName: 'direction', comparator: 'EQUALS', fieldValue: { value: 'ASCENDING', type: 'STRING' } },
          { fieldName: 'startRank', comparator: 'EQUALS', fieldValue: { value: rank, type: 'INT64' } },
        ],
      },
      zoneID: r.zoneID, resultsLimit: PAGE,
    }) as { records?: CkRecord[] };
    const records = page.records ?? [];
    const assets = records.filter((x) => x.recordType === 'CPLAsset').length;
    items.push(...albumItemsFrom(records));
    if (assets === 0 || assets < PAGE / 2) break;
    rank += assets;
  }
  const title = r.share?.fields?.['cloudkit.title']?.value;
  return {
    key, title: typeof title === 'string' ? title : null, asOf: new Date().toISOString(),
    // Apple's links last about an hour; read again well before.
    expires: Date.now() + 40 * 60_000, items,
  };
}

/** Read the album now (one read at a time); the last good list stays on failure. */
export function refreshAlbum(): Promise<void> {
  const key = icloudAlbumKey();
  if (!key) return Promise.resolve();
  if (flight) return flight;
  flight = readAlbum(key)
    .then((next) => {
      album = next;
      try { mkdirSync(dirname(albumFile()), { recursive: true }); writeFileSync(albumFile(), JSON.stringify(next)); } catch { /* the list still works from memory */ }
      console.log(`Photos · iCloud album${next.title ? ` "${next.title}"` : ''}: ${next.items.length} photos`);
    })
    .catch((error) => console.log(`Photos · iCloud album not read, keeping the last list: ${error instanceof Error ? error.message : error}`))
    .finally(() => { flight = null; });
  return flight;
}

let timer: ReturnType<typeof setInterval> | null = null;
/** Start reading the album (the server entry, through startPensieve). */
export function startIcloudAlbum(): void {
  if (!icloudAlbumKey() || timer) return;
  loadKept();
  void refreshAlbum();
  timer = setInterval(() => { void refreshAlbum(); }, POLL_MS);
  (timer as unknown as { unref?: () => void }).unref?.();
  console.log('Photos are read from the family\'s iCloud shared album every 30 minutes');
}

// ---------------------------------------------------------------- today's photos

function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 1_000_000) / 1_000_000; };
}

/**
 * Today's photos in Pensieve's stored shape: photos taken on this date in other years
 * first, then a shuffle of the rest (a new shuffle every six hours), grouped by year.
 */
export function icloudStoredView(at: number): { day: string; asOf: string; total: number; years: { year: number; ago: string; count: number; videos: number; items: StoredItem[] }[]; library: never[]; order: string[] } | null {
  const a = loadKept();
  if (!a || !a.items.length) return null;
  const zone = tz();
  const day = dayOf(at, zone);
  const thisYear = Number(day.slice(0, 4));
  const md = day.slice(5);
  const turn = Math.floor(Number(new Date(at).toLocaleString('en-US', { timeZone: zone, hour: 'numeric', hour12: false })) / 6);
  const onThisDay = a.items.filter((i) => dayOf(i.takenAt, zone).slice(5) === md && dayOf(i.takenAt, zone).slice(0, 4) !== day.slice(0, 4));
  const rest = a.items.filter((i) => !onThisDay.includes(i));
  const rand = seeded(`${a.key}:${day}:${turn}`);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [rest[i], rest[j]] = [rest[j]!, rest[i]!]; }
  const chosen = [...onThisDay, ...rest].slice(0, SHOW);
  const byYear = new Map<number, StoredItem[]>();
  for (const i of chosen) {
    const year = Number(dayOf(i.takenAt, zone).slice(0, 4)) || thisYear;
    const item: StoredItem = { id: i.id, kind: 'image', year, takenAt: new Date(i.takenAt).toISOString(), people: [], place: null, durationSec: null, w: i.w, h: i.h };
    byYear.set(year, [...(byYear.get(year) ?? []), item]);
  }
  // The wall deals three a year, newest year first: keep each year's turn by spreading them as chosen.
  const years = [...byYear.entries()].sort((x, y) => y[0] - x[0])
    .map(([year, items]) => ({ year, ago: agoWords(thisYear - year), count: items.length, videos: 0, items }));
  return { day, asOf: a.asOf, total: a.items.length, years, library: [], order: chosen.map((i) => i.id) };
}

// ---------------------------------------------------------------- the pictures

/** A photo's picture from the cache, or from Apple (reading the album again when its links have run out). */
export async function icloudImage(db: DB, id: string, size: 'thumbnail' | 'preview'): Promise<{ bytes: Uint8Array; type: string } | null> {
  const key = cacheKey(size === 'thumbnail' ? 'thumb' : 'preview', id);
  const hit = cacheRead(db, key);
  if (hit) return hit;
  let a = loadKept();
  if (!a) return null;
  if (Date.now() > a.expires) { await refreshAlbum(); a = loadKept(); }
  const item = a?.items.find((i) => i.id === id);
  const url = item ? (size === 'thumbnail' ? item.thumb ?? item.medium : item.medium ?? item.thumb) : null;
  if (!url || (!TEST_API && !/^https:\/\/[a-z0-9-]+\.icloud-content\.com\//.test(url))) return null;
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!res?.ok) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > 12 * 1024 * 1024) return null;
  const type = imageType(bytes);
  if (!type) return null;
  cacheWrite(db, key, bytes, type);
  return { bytes, type };
}

/** Whether a photo is in the album the box last read. */
export function icloudHas(id: string): boolean {
  return !!loadKept()?.items.some((i) => i.id === id);
}

/** Every photo in the album the box last read, newest first. */
export function icloudIds(): string[] {
  return [...(loadKept()?.items ?? [])].sort((a, b) => b.takenAt - a.takenAt).map((i) => i.id);
}

/** Tests only: forget the album and stop reading it. */
export function forgetIcloudAlbum(): void { album = null; if (timer) clearInterval(timer); timer = null; }
