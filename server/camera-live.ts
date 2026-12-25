/**
 * THE DÉISE: live camera views (Ring and any other WebRTC camera Home Assistant knows).
 *
 * The video never passes through this server. The browser makes a WebRTC offer, this server carries it to Home
 * Assistant over a WebSocket of its own (one per view, so the house's main state socket is never disturbed and the
 * HA token never leaves the box), and Home Assistant hands back Ring's answer and ICE candidates. The browser then
 * talks to Ring directly. A view ends when the screen says stop, when the screen stops asking (IDLE_MS), or at
 * MAX_LIVE_MS, whichever comes first: a battery camera must never be left streaming to nobody.
 */

export type LiveCandidate = { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null };
export type LiveIceServer = { urls: string | string[]; username?: string; credential?: string };
export type LiveClientConfig = { iceServers: LiveIceServer[]; dataChannel: string | null; candidatesUpfront: boolean };
export type LiveStart = { session: string; answer: string; candidates: LiveCandidate[]; next: number; endsAt: number };
export type LiveEvents = { state: 'live' | 'ended'; error: string | null; candidates: LiveCandidate[]; next: number; endsAt: number };

/** How long one view may run before it ends by itself (the screen offers "Keep watching" before then). */
export const MAX_LIVE_MS = 10 * 60_000;
/** A screen that stops asking for news for this long has gone; its view is ended. */
export const IDLE_MS = 20_000;
/** How long Home Assistant (and Ring behind it) gets to answer an offer. */
export const ANSWER_TIMEOUT_MS = 20_000;
/** At most this many views at once across the house; a new one ends the oldest. */
export const MAX_SESSIONS = 6;

type WSCtor = new (url: string | URL) => WebSocket;
type Clock = { now: () => number };

class LiveError extends Error {}

/** One authenticated WebSocket to Home Assistant, for one config read or one live view. */
export class HaLiveSocket {
  private socket: WebSocket | undefined;
  private nextId = 1;
  private ready: Promise<void> | undefined;
  private readonly waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private readonly listeners = new Map<number, (event: Record<string, unknown>) => void>();
  private closed = false;
  onClose: (() => void) | undefined;

  constructor(private readonly url: URL, private readonly token: string, private readonly Ctor: WSCtor) {}

  open(timeoutMs = 10_000): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise<void>((resolve, reject) => {
      let socket: WebSocket;
      try { socket = new this.Ctor(this.url); } catch { reject(new LiveError('could not reach Home Assistant')); return; }
      this.socket = socket;
      const timer = setTimeout(() => { reject(new LiveError('Home Assistant did not answer')); this.close(); }, timeoutMs);
      socket.onmessage = (event) => {
        let message: Record<string, unknown>;
        try { message = JSON.parse(String(event.data)); } catch { return; }
        if (message.type === 'auth_required') { socket.send(JSON.stringify({ type: 'auth', access_token: this.token })); return; }
        if (message.type === 'auth_ok') { clearTimeout(timer); resolve(); return; }
        if (message.type === 'auth_invalid') { clearTimeout(timer); reject(new LiveError('Home Assistant refused the token')); this.close(); return; }
        const id = typeof message.id === 'number' ? message.id : undefined;
        if (id === undefined) return;
        if (message.type === 'result') {
          const wait = this.waiting.get(id);
          if (!wait) return;
          this.waiting.delete(id);
          if (message.success === true) wait.resolve(message.result);
          else {
            const error = message.error as { message?: unknown } | undefined;
            wait.reject(new LiveError(typeof error?.message === 'string' ? error.message : 'Home Assistant said no'));
          }
          return;
        }
        if (message.type === 'event' && message.event && typeof message.event === 'object') {
          this.listeners.get(id)?.(message.event as Record<string, unknown>);
        }
      };
      socket.onerror = () => { clearTimeout(timer); reject(new LiveError('could not reach Home Assistant')); };
      socket.onclose = () => { clearTimeout(timer); reject(new LiveError('Home Assistant closed the connection')); this.close(); };
    });
    return this.ready;
  }

  /** Send a command; resolves with its result. `onEvent` receives the subscription's events, if any. */
  command(payload: Record<string, unknown>, onEvent?: (event: Record<string, unknown>) => void, timeoutMs = 10_000): Promise<unknown> {
    if (this.closed || !this.socket) return Promise.reject(new LiveError('the camera connection has closed'));
    const id = this.nextId++;
    if (onEvent) this.listeners.set(id, onEvent);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new LiveError('Home Assistant did not answer')); }, timeoutMs);
      this.waiting.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); this.listeners.delete(id); reject(e); },
      });
      this.socket!.send(JSON.stringify({ id, ...payload }));
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const wait of this.waiting.values()) wait.reject(new LiveError('the camera connection has closed'));
    this.waiting.clear();
    this.listeners.clear();
    try { this.socket?.close(); } catch { /* already gone */ }
    this.onClose?.();
  }
}

export function haLiveSocket(authority: string, token: string, Ctor: WSCtor): HaLiveSocket {
  const url = new URL('/api/websocket', `${authority}/`);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return new HaLiveSocket(url, token, Ctor);
}

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
}

function iceServer(value: unknown): LiveIceServer | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const urls = Array.isArray(raw.urls)
    ? raw.urls.filter((u): u is string => typeof u === 'string' && /^(stuns?|turns?):/i.test(u)).slice(0, 8)
    : (typeof raw.urls === 'string' && /^(stuns?|turns?):/i.test(raw.urls) ? raw.urls : null);
  if (!urls || (Array.isArray(urls) && urls.length === 0)) return null;
  const server: LiveIceServer = { urls };
  const username = text(raw.username, 512); const credential = text(raw.credential, 512);
  if (username) server.username = username;
  if (credential) server.credential = credential;
  return server;
}

export function parseClientConfig(value: unknown): LiveClientConfig {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const configuration = (raw.configuration && typeof raw.configuration === 'object' ? raw.configuration : {}) as Record<string, unknown>;
  const servers = Array.isArray(configuration.iceServers) ? configuration.iceServers : [];
  return {
    iceServers: servers.map(iceServer).filter((s): s is LiveIceServer => s !== null).slice(0, 8),
    dataChannel: text(raw.dataChannel, 64),
    candidatesUpfront: raw.getCandidatesUpfront === true,
  };
}

export function parseCandidate(value: unknown): LiveCandidate | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.candidate !== 'string' || raw.candidate.length > 1024) return null;
  return {
    candidate: raw.candidate,
    sdpMid: typeof raw.sdpMid === 'string' && raw.sdpMid.length <= 64 ? raw.sdpMid : null,
    sdpMLineIndex: Number.isInteger(raw.sdpMLineIndex) && (raw.sdpMLineIndex as number) >= 0 && (raw.sdpMLineIndex as number) < 64
      ? raw.sdpMLineIndex as number : null,
  };
}

/** An SDP offer as a browser makes it: text starting v=0, of a sane size. */
export function parseOffer(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 32_000 || !value.startsWith('v=0')) return null;
  return value;
}

type Session = {
  id: string;
  owner: string;
  entityId: string;
  socket: HaLiveSocket;
  candidates: LiveCandidate[];
  state: 'live' | 'ended';
  error: string | null;
  startedAt: number;
  lastSeen: number;
};

export class CameraLive {
  private readonly sessions = new Map<string, Session>();
  private sweeper: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly clock: Clock = { now: Date.now }) {}

  /** What the browser needs before it makes its offer: ICE servers, and Ring's data channel name. */
  async config(open: () => HaLiveSocket, entityId: string): Promise<LiveClientConfig> {
    const socket = open();
    try {
      await socket.open();
      return parseClientConfig(await socket.command({ type: 'camera/webrtc/get_client_config', entity_id: entityId }));
    } catch (error) {
      throw new LiveError(error instanceof Error ? error.message : 'this camera cannot play live');
    } finally {
      socket.close();
    }
  }

  async start(open: () => HaLiveSocket, owner: string, entityId: string, offer: string): Promise<LiveStart> {
    this.sweep();
    while (this.sessions.size >= MAX_SESSIONS) {
      const oldest = [...this.sessions.values()].sort((a, b) => a.startedAt - b.startedAt)[0];
      if (!oldest) break;
      this.end(oldest, null);
    }
    const socket = open();
    const now = this.clock.now();
    const session: Session = {
      id: crypto.randomUUID(), owner, entityId, socket, candidates: [], state: 'live', error: null,
      startedAt: now, lastSeen: now,
    };
    let answered: (answer: string) => void = () => {};
    let failed: (error: Error) => void = () => {};
    const answer = new Promise<string>((resolve, reject) => { answered = resolve; failed = reject; });
    answer.catch(() => {}); // awaited below once the offer is sent; a failure before then is reported by open()
    socket.onClose = () => {
      failed(new LiveError('the camera connection has closed'));
      if (session.state === 'live') { session.state = 'ended'; session.error ??= 'the camera connection has closed'; }
    };
    try {
      await socket.open();
      this.sessions.set(session.id, session);
      this.startSweeper();
      await socket.command({ type: 'camera/webrtc/offer', entity_id: entityId, offer }, (event) => {
        if (event.type === 'answer' && typeof event.answer === 'string') answered(event.answer);
        else if (event.type === 'candidate') {
          const candidate = parseCandidate(event.candidate);
          if (candidate && session.candidates.length < 64) session.candidates.push(candidate);
        } else if (event.type === 'error') {
          const message = typeof event.message === 'string' ? event.message.slice(0, 200) : 'the camera could not start';
          failed(new LiveError(message));
          this.end(session, message);
        }
      });
      const timer = setTimeout(() => failed(new LiveError('the camera did not answer in time')), ANSWER_TIMEOUT_MS);
      const sdp = await answer.finally(() => clearTimeout(timer));
      return { session: session.id, answer: sdp, candidates: [...session.candidates], next: session.candidates.length, endsAt: session.startedAt + MAX_LIVE_MS };
    } catch (error) {
      this.end(session, null);
      this.sessions.delete(session.id);
      throw new LiveError(error instanceof Error ? error.message : 'the camera could not start');
    }
  }

  /** The candidates that arrived since `after`, and whether the view is still on. Also proves the screen is there. */
  events(owner: string, id: string, after: number): LiveEvents | null {
    this.sweep();
    const session = this.sessions.get(id);
    if (!session || session.owner !== owner) return null;
    session.lastSeen = this.clock.now();
    const from = Number.isInteger(after) && after >= 0 ? Math.min(after, session.candidates.length) : 0;
    return {
      state: session.state, error: session.error, candidates: session.candidates.slice(from),
      next: session.candidates.length, endsAt: session.startedAt + MAX_LIVE_MS,
    };
  }

  stop(owner: string, id: string): boolean {
    const session = this.sessions.get(id);
    if (!session || session.owner !== owner) return false;
    this.end(session, null);
    this.sessions.delete(id);
    return true;
  }

  /** The camera a view is for, for the audit row. */
  entityOf(owner: string, id: string): string | null {
    const session = this.sessions.get(id);
    return session && session.owner === owner ? session.entityId : null;
  }

  get size(): number { return [...this.sessions.values()].filter((s) => s.state === 'live').length; }

  sweep(): void {
    const now = this.clock.now();
    for (const session of [...this.sessions.values()]) {
      if (session.state === 'live' && (now - session.lastSeen > IDLE_MS || now - session.startedAt >= MAX_LIVE_MS)) {
        this.end(session, now - session.startedAt >= MAX_LIVE_MS ? 'time is up' : null);
      }
      // An ended view stays readable for a moment so its screen hears why, then goes.
      if (session.state === 'ended' && now - session.lastSeen > IDLE_MS) this.sessions.delete(session.id);
    }
    if (this.sessions.size === 0 && this.sweeper) { clearInterval(this.sweeper); this.sweeper = undefined; }
  }

  private startSweeper(): void {
    if (this.sweeper) return;
    this.sweeper = setInterval(() => this.sweep(), 5_000);
    (this.sweeper as { unref?: () => void }).unref?.();
  }

  private end(session: Session, error: string | null): void {
    if (session.state === 'live') { session.state = 'ended'; session.error = error; }
    session.socket.onClose = undefined;
    session.socket.close();
  }
}

export const cameraLive = new CameraLive();
export { LiveError };
