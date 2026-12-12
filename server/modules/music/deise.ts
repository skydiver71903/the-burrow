/**
 * THE DÉISE's music (Erik, 2026-12-09; mockup var/mockup-music.html, approved).
 *
 * Erik's Spotify, played on the house's Echos, through Home Assistant's own Spotify
 * player (the Spotify integration, `media_player.spotify_wookie` unless
 * BURROW_SPOTIFY_ENTITY names another). The original Burrow music (Sonos through
 * Music Assistant) stays in commands.ts for a house that has it; this house does not.
 *
 * Login-free wall routes under `/api/panel/m/music/deise/`, the same LAN-only door
 * as every wall route. Reads (state, cover art, playlist art) are open on the LAN;
 * commands need the wall's address (BURROW_WALL_NETS), as every wall write does.
 *
 * Nothing here is durable: the last speaker and the last playlist are held in memory
 * (they only shape the "nothing playing" card), so there is no table to export.
 */
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import { sharedMapHomeAssistant } from '../../demo/index.ts';
import type { HAState, HomeAssistantClient } from '../../ha.ts';
import { boundedHABytes } from '../../ha.ts';
import { badRequest, json, notFound } from '../../lib/http.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import { sha256 } from '../../lib/ids.ts';
import type { PanelApiCtx } from '../../module.ts';

const WALL_ACTOR = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] } as const satisfies Actor;

/**
 * THE DÉISE (Erik, 2026-12-12): SpotifyPlus's player, when it's set up (BURROW_SPOTIFYPLUS_ENTITY), so a song picked
 * in a playlist plays the playlist from that song on, and shuffle stays inside the playlist. Without it, the wall
 * falls back to one song with the next ones queued behind it.
 */
export function spotifyPlusEntity(): string | null {
  const named = process.env.BURROW_SPOTIFYPLUS_ENTITY?.trim();
  return named && /^media_player\.[a-z0-9_]+$/.test(named) ? named : null;
}

export function spotifyEntity(): string {
  const named = process.env.BURROW_SPOTIFY_ENTITY?.trim();
  return named && /^media_player\.[a-z0-9_]+$/.test(named) ? named : 'media_player.spotify_wookie';
}

/** The Echos and Alexa groups the wall offers, in the order it shows them. */
export type DeiseSpeaker = { id: string; label: string; alexa: string; group?: string };
export const DEISE_SPEAKERS: readonly DeiseSpeaker[] = [
  { id: 'kitchen', label: 'Kitchen', alexa: 'media_player.kitchen_kitchen' },
  { id: 'living', label: 'Living Room', alexa: 'media_player.living_room_living_room' },
  { id: 'bedroom', label: 'Bedroom', alexa: 'media_player.bedroom_bedroom' },
  { id: 'office', label: 'Office', alexa: 'media_player.office_studio' },
  { id: 'downstairs', label: 'Downstairs', alexa: 'media_player.downstairs', group: 'Kitchen + Living Room' },
  { id: 'all', label: 'All Speakers', alexa: 'media_player.all_speakers', group: 'Every Echo at once' },
];

/** Playlists named in BURROW_SPOTIFY_PINS (comma-separated titles) come first, starred. */
function pins(): string[] {
  return (process.env.BURROW_SPOTIFY_PINS ?? '').split(',').map((t) => norm(t)).filter(Boolean);
}

const norm = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]s\b/g, '').replace(/\b(echo|dot|amazon)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

let lastSpeaker = 'kitchen';
let lastList: DeisePlaylist | null = null;
let listCache: { at: number; lists: DeisePlaylist[] } | null = null;

export type DeisePlaylist = { id: string; type: string; title: string; art: string | null; pinned: boolean };

/** The Spotify device name an Echo goes by: Spotify lists Echos by their Alexa names, as Alexa Devices does. */
export function spotifyNameFor(speaker: DeiseSpeaker, sources: readonly string[], alexaName: string | undefined): string | null {
  const wanted = [alexaName, speaker.label].filter((n): n is string => !!n).map(norm).filter(Boolean);
  for (const want of wanted) {
    const exact = sources.find((s) => norm(s) === want);
    if (exact) return exact;
  }
  for (const want of wanted) {
    const near = sources.find((s) => norm(s).includes(want) || want.includes(norm(s)));
    if (near && norm(near)) return near;
  }
  return null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

type SpeakerView = { id: string; label: string; group: string | null; spotify: string | null; state: 'here' | 'ready' | 'asleep' | 'offline' };

function speakers(client: HomeAssistantClient, player: HAState | undefined): SpeakerView[] {
  const sources = strings(player?.attributes.source_list);
  const source = typeof player?.attributes.source === 'string' ? player.attributes.source : null;
  const playing = player && ['playing', 'paused'].includes(player.state);
  return DEISE_SPEAKERS.flatMap((sp) => {
    const echo = client.getState(sp.alexa);
    if (!echo && sp.group) return [];
    const alexaName = typeof echo?.attributes.friendly_name === 'string' ? echo.attributes.friendly_name : undefined;
    const spotify = spotifyNameFor(sp, sources, alexaName);
    const offline = !echo || echo.state === 'unavailable';
    const state: SpeakerView['state'] = playing && spotify && source === spotify ? 'here' : spotify ? 'ready' : offline ? 'offline' : 'asleep';
    return [{ id: sp.id, label: sp.label, group: sp.group ?? null, spotify, state }];
  });
}

function nowPlaying(player: HAState | undefined) {
  if (!player || ['unavailable', 'unknown'].includes(player.state)) return null;
  const a = player.attributes;
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const position = typeof a.media_position === 'number' ? a.media_position : 0;
  const updated = typeof a.media_position_updated_at === 'string' ? Date.parse(a.media_position_updated_at) : NaN;
  const duration = typeof a.media_duration === 'number' ? a.media_duration : 0;
  const live = player.state === 'playing' && Number.isFinite(updated) ? Math.max(0, (Date.now() - updated) / 1000) : 0;
  return {
    state: player.state === 'playing' ? 'playing' : player.state === 'paused' ? 'paused' : 'idle',
    title: text(a.media_title), artist: text(a.media_artist), album: text(a.media_album_name), playlist: text(a.media_playlist),
    source: text(a.source) || null,
    art: a.entity_picture ? `/api/panel/m/music/deise/art?v=${sha256(String(a.entity_picture)).slice(0, 16)}` : null,
    position: Math.min(duration || 86400, position + live), duration,
    volume: typeof a.volume_level === 'number' ? a.volume_level : null,
    shuffle: a.shuffle === true, repeat: typeof a.repeat === 'string' ? a.repeat : 'off',
  };
}

type BrowseItem = { title?: unknown; media_content_id?: unknown; media_content_type?: unknown; thumbnail?: unknown; can_play?: unknown; children?: unknown };

/** Erik's playlists from the Spotify player's media browser (cached a few minutes). */
async function playlists(client: HomeAssistantClient, force = false): Promise<DeisePlaylist[]> {
  if (!force && listCache && Date.now() - listCache.at < 5 * 60_000) return listCache.lists;
  const entity = spotifyEntity();
  const kids = (node: unknown): BrowseItem[] => (Array.isArray((node as BrowseItem)?.children) ? (node as { children: BrowseItem[] }).children : []);
  const isLists = (item: BrowseItem) => String(item.media_content_type ?? '').includes('current_user_playlists') || String(item.media_content_id ?? '').endsWith('current_user_playlists');
  let node: unknown = await client.deiseBrowse(entity);
  // The root may be the library, or one Spotify account over it: walk down at most two levels to the playlists.
  for (let depth = 0; depth < 3; depth++) {
    const found = kids(node).find(isLists);
    if (found) { node = await client.deiseBrowse(entity, String(found.media_content_type), String(found.media_content_id)); break; }
    const only = kids(node).find((k) => typeof k.media_content_id === 'string' && !k.can_play);
    if (!only) break;
    node = await client.deiseBrowse(entity, String(only.media_content_type), String(only.media_content_id));
  }
  const wanted = pins();
  const lists = kids(node)
    .filter((k) => typeof k.media_content_id === 'string' && typeof k.title === 'string' && k.title.trim())
    .map((k): DeisePlaylist => ({
      id: String(k.media_content_id), type: String(k.media_content_type ?? 'playlist'), title: String(k.title).trim().slice(0, 120),
      art: typeof k.thumbnail === 'string' && spotifyImage(k.thumbnail) ? `/api/panel/m/music/deise/img?u=${encodeURIComponent(k.thumbnail)}` : null,
      pinned: wanted.includes(norm(String(k.title))),
    }))
    .slice(0, 60);
  lists.sort((a, b) => (a.pinned === b.pinned ? 0 : a.pinned ? -1 : 1) || (a.pinned ? wanted.indexOf(norm(a.title)) - wanted.indexOf(norm(b.title)) : 0));
  listCache = { at: Date.now(), lists };
  return lists;
}

export type DeiseTrack = { id: string; type: string; title: string };
const trackCache = new Map<string, { at: number; tracks: DeiseTrack[] }>();

/** The songs in one of Erik's playlists, from the Spotify player's media browser (cached a few minutes). */
async function tracksOf(c: HomeAssistantClient, list: DeisePlaylist): Promise<DeiseTrack[]> {
  const kept = trackCache.get(list.id);
  if (kept && Date.now() - kept.at < 5 * 60_000) return kept.tracks;
  const node = await c.deiseBrowse(spotifyEntity(), list.type, list.id) as { children?: BrowseItem[] };
  const tracks = (Array.isArray(node?.children) ? node.children : [])
    .filter((k) => typeof k.media_content_id === 'string' && typeof k.title === 'string' && k.title.trim())
    .map((k) => ({ id: String(k.media_content_id), type: String(k.media_content_type ?? 'track'), title: String(k.title).trim().slice(0, 160) }))
    .slice(0, 200);
  trackCache.set(list.id, { at: Date.now(), tracks });
  if (trackCache.size > 30) trackCache.delete(trackCache.keys().next().value!);
  return tracks;
}

/** Only Spotify's own image hosts are fetched for playlist covers. */
function spotifyImage(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && /^(i|mosaic|image-cdn-[a-z0-9-]+|t)\.scdn\.co$|^[a-z0-9-]+\.spotifycdn\.com$/.test(url.hostname) ? url : null;
  } catch { return null; }
}

async function client(): Promise<HomeAssistantClient | undefined> {
  return sharedMapHomeAssistant();
}

async function stateOf(c: HomeAssistantClient) {
  const player = c.getState(spotifyEntity());
  let lists: DeisePlaylist[] = [];
  let listsProblem: string | null = null;
  try { lists = await playlists(c); } catch { listsProblem = 'Your playlists could not be read just now.'; }
  const np = nowPlaying(player);
  return {
    connected: !!player,
    now: np,
    speakers: speakers(c, player),
    lists, listsProblem,
    last: { speaker: lastSpeaker, list: lastList ?? lists[0] ?? null },
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wait for Spotify to list a speaker (after waking its Echo). */
async function waitForSource(c: HomeAssistantClient, sp: DeiseSpeaker, ms: number): Promise<string | null> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    await sleep(1200);
    const player = await c.readEntityState(spotifyEntity()).catch(() => undefined);
    const alexaName = c.getState(sp.alexa)?.attributes.friendly_name;
    const name = spotifyNameFor(sp, strings(player?.attributes.source_list), typeof alexaName === 'string' ? alexaName : undefined);
    if (name) return name;
  }
  return null;
}

export type Cmd = { action?: unknown; speaker?: unknown; list?: unknown; track?: unknown; position?: unknown };

async function command(c: HomeAssistantClient, body: Cmd): Promise<Record<string, unknown>> {
  const entity = spotifyEntity();
  const player = c.getState(entity);
  if (!player) return { ok: false, message: 'Spotify is not connected to the house.' };
  const a = player.attributes;
  const call = (service: string, data: Record<string, unknown> = {}) => c.deiseSpotify(entity, service, data);
  switch (body.action) {
    case 'toggle': await call('media_play_pause'); return { ok: true };
    case 'next': await call('media_next_track'); return { ok: true };
    case 'back': await call('media_previous_track'); return { ok: true };
    case 'louder': case 'quieter': {
      const now = typeof a.volume_level === 'number' ? a.volume_level : 0.4;
      const next = Math.max(0, Math.min(1, Math.round((now + (body.action === 'louder' ? 0.06 : -0.06)) * 100) / 100));
      await call('volume_set', { volume_level: next }); return { ok: true };
    }
    case 'shuffle': await call('shuffle_set', { shuffle: a.shuffle !== true }); return { ok: true };
    case 'seek': {
      const duration = typeof a.media_duration === 'number' ? a.media_duration : 0;
      if (typeof body.position !== 'number' || !Number.isFinite(body.position) || !duration) throw badRequest('Choose a spot in the song.');
      await call('media_seek', { seek_position: Math.round(Math.max(0, Math.min(duration - 1, body.position))) });
      return { ok: true };
    }
    case 'repeat': {
      const order = ['off', 'all', 'one']; const at = order.indexOf(typeof a.repeat === 'string' ? a.repeat : 'off');
      await call('repeat_set', { repeat: order[(at + 1) % 3] }); return { ok: true };
    }
    case 'speaker': case 'play': case 'track': {
      const speakerId = typeof body.speaker === 'string' ? body.speaker : lastSpeaker;
      const sp = DEISE_SPEAKERS.find((s) => s.id === speakerId);
      if (!sp) throw badRequest('Choose a speaker on the wall.');
      let list: DeisePlaylist | null = null;
      let after: DeiseTrack[] = [];
      let track: DeiseTrack | null = null;
      if (body.action === 'play' || body.action === 'track') {
        const lists = await playlists(c).catch(() => []);
        list = lists.find((l) => l.id === body.list) ?? null;
        if (!list) throw badRequest('Choose one of your playlists.');
      }
      if (body.action === 'track' && list) {
        const tracks = await tracksOf(c, list);
        const at = tracks.findIndex((t) => t.id === body.track);
        if (at < 0) throw badRequest('Choose a song in that playlist.');
        track = tracks[at]!;
        after = tracks.slice(at + 1, at + 1 + 15);
      }
      const alexaName = c.getState(sp.alexa)?.attributes.friendly_name;
      let source = spotifyNameFor(sp, strings(a.source_list), typeof alexaName === 'string' ? alexaName : undefined);
      let woke = false;
      if (!source) {
        // Spotify can't see an Echo that has gone quiet: ask the Echo itself to start Spotify, then wait for it.
        try { await c.deiseAlexaText(sp.alexa, 'play Spotify'); woke = true; } catch { /* fall through to the hint */ }
        source = woke ? await waitForSource(c, sp, 9000) : null;
        if (!source) return { ok: false, asleep: sp.id, message: `The ${sp.label.toLowerCase()} Echo is asleep. Say “Alexa, play Spotify” there, then try again.` };
      }
      lastSpeaker = sp.id;
      // THE DÉISE: with SpotifyPlus, a playlist (or a song in one) starts as the playlist itself, on the speaker.
      const plus = spotifyPlusEntity();
      // Home Assistant's ids carry its account ("spotify://<account>/spotify:playlist:…"); Spotify wants the plain URI.
      const contextUri = list?.id.replace(/^spotify:\/\/[^/]+\//, '') ?? '';
      if (plus && list && /^spotify:(playlist|album):/.test(contextUri)) {
        const at = track ? Math.max(0, (await tracksOf(c, list)).findIndex((t) => t.id === track!.id)) : 0;
        try {
          await c.deiseSpotifyPlus(plus, { context_uri: contextUri, offset_position: at, device_id: source });
          lastList = list;
          return { ok: true, speaker: sp.id };
        } catch (error) {
          console.log(`Music · SpotifyPlus could not start ${list.title}; playing it the old way: ${error instanceof Error ? error.message : error}`);
        }
      }
      const playingThere = typeof a.source === 'string' && a.source === source && !woke;
      if (!playingThere) await call('select_source', { source });
      if (track && list) {
        // One song, then the playlist's next songs queued behind it (Home Assistant starts a song on its own, not
        // "the playlist from here"), in the background so the wall answers at once.
        await call('play_media', { media_content_id: track.id, media_content_type: track.type });
        lastList = list;
        void (async () => {
          for (const next of after) {
            try { await call('play_media', { media_content_id: next.id, media_content_type: next.type, enqueue: 'add' }); }
            catch (error) { console.log(`Music · Spotify would not queue the next song: ${error instanceof Error ? error.message : error}`); break; }
          }
        })();
      } else if (list) {
        await call('play_media', { media_content_id: list.id, media_content_type: list.type });
        lastList = list;
      } else if (!woke && player.state !== 'playing' && body.action === 'speaker' && typeof body.list === 'string') {
        // "Play <last list>" on the quiet card.
        const lists = await playlists(c).catch(() => []);
        const again = lists.find((l) => l.id === body.list);
        if (again) { await call('play_media', { media_content_id: again.id, media_content_type: again.type }); lastList = again; }
      }
      return { ok: true, speaker: sp.id };
    }
    case 'refresh': await playlists(c, true); return { ok: true };
    default: throw badRequest('That music control is not on the wall.');
  }
}

/** The shared reads and the command, for the wall's routes (below) and the phone's (index.ts). */
export async function deiseReadState(): Promise<Record<string, unknown>> {
  const c = await client();
  if (!c) return { connected: false, now: null, speakers: [], lists: [], listsProblem: null, last: { speaker: lastSpeaker, list: lastList } };
  return stateOf(c);
}

export async function deiseReadTracks(id: string): Promise<{ tracks: DeiseTrack[]; problem: string | null }> {
  const c = await client();
  if (!c) return { tracks: [], problem: 'The house is not connected.' };
  const list = (await playlists(c).catch(() => [])).find((l) => l.id === id);
  if (!list) return { tracks: [], problem: 'That playlist is not on your Spotify any more.' };
  try { return { tracks: await tracksOf(c, list), problem: null }; }
  catch { return { tracks: [], problem: 'The songs could not be read just now.' }; }
}

export async function deiseArtResponse(): Promise<Response> {
  const c = await client(); if (!c) return new Response(null, { status: 404 });
  const response = await c.artwork(spotifyEntity()); const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !/^image\/(png|jpeg|webp)$/.test(type)) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(await boundedHABytes(response, 4 * 1024 * 1024)), { headers: { 'content-type': type, 'cache-control': 'private,max-age=300' } });
}

export async function deiseImageResponse(raw: string): Promise<Response> {
  const url = spotifyImage(raw);
  if (!url) return new Response(null, { status: 404 });
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(6000) }).catch(() => null);
  const type = response?.headers.get('content-type') ?? '';
  if (!response?.ok || !/^image\/(png|jpeg|webp)$/.test(type)) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(await boundedHABytes(response, 2 * 1024 * 1024)), { headers: { 'content-type': type, 'cache-control': 'private,max-age=86400' } });
}

/** One command from the wall or a phone; the caller audits it. */
export async function deiseRunCommand(body: Cmd | null): Promise<Record<string, unknown>> {
  const c = await client();
  if (!c) return { ok: false, message: 'The house is not connected.' };
  try { return await command(c, body ?? {}); }
  catch (error) {
    if (error instanceof Error && 'status' in error) throw error;
    return { ok: false, message: 'Spotify did not answer. Try again in a moment.' };
  }
}

export async function deiseMusicPanel(ctx: PanelApiCtx): Promise<Response | null> {
  if (!ctx.subPath.startsWith('/deise/')) return null;
  const sub = ctx.subPath.slice('/deise'.length);
  if (ctx.method === 'GET' && sub === '/state') return json(await deiseReadState());
  if (ctx.method === 'GET' && sub === '/tracks') return json(await deiseReadTracks(new URL(ctx.req.url).searchParams.get('list') ?? ''));
  if (ctx.method === 'GET' && sub === '/art') return deiseArtResponse();
  if (ctx.method === 'GET' && sub === '/img') return deiseImageResponse(new URL(ctx.req.url).searchParams.get('u') ?? '');
  if (ctx.method === 'POST' && sub === '/cmd') {
    const nets = wallNets() ?? '127.0.0.1,::1';
    if (!inNets(ctx.ip || '127.0.0.1', nets)) throw notFound();
    const body = await ctx.body<Cmd>();
    const result = await deiseRunCommand(body);
    audit(ctx.db, WALL_ACTOR, 'music.deise', null, { action: typeof body?.action === 'string' ? body.action.slice(0, 20) : 'unknown', ok: result.ok === true });
    return json(result);
  }
  throw notFound();
}
