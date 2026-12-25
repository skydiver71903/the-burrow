// THE DÉISE: playing a camera live over WebRTC (Ring, through Home Assistant).
//
// The box only relays the offer, the answer and the ICE candidates (server/camera-live.ts); the video itself goes
// from Ring straight into the <video>. Every view is ended on purpose (stop()) so a battery camera never streams
// to nobody; the server also ends a view whose screen stops polling.

import { api, type LiveClientConfig, type LiveEvents, type LiveStart } from '../api.ts';

export type LiveTransport = {
  config: (entityId: string) => Promise<LiveClientConfig>;
  start: (entityId: string, offer: string) => Promise<LiveStart>;
  events: (session: string, after: number) => Promise<LiveEvents>;
  stop: (session: string) => Promise<unknown>;
  snapshot: (entityId: string) => Promise<Blob>;
};

export const WALL_LIVE: LiveTransport = {
  config: api.panelLiveConfig,
  start: api.panelLiveStart,
  events: api.panelLiveEvents,
  stop: api.panelLiveStop,
  snapshot: (id) => api.panelMapSnapshot(id),
};

export const PHONE_LIVE: LiveTransport = {
  config: api.mapLiveConfig,
  start: api.mapLiveStart,
  events: api.mapLiveEvents,
  stop: api.mapLiveStop,
  snapshot: (id) => api.mapDeviceSnapshot(id),
};

export type LivePhase =
  | { kind: 'connecting' }
  | { kind: 'live' }
  | { kind: 'ended'; why: 'time' | 'server' }
  | { kind: 'failed'; message: string }
  | { kind: 'unsupported' };

/** How long the ICE gathering may take before the offer goes as it is. */
const GATHER_MS = 2_500;
/** If no picture has arrived this long after the answer, the view has failed. */
const PICTURE_MS = 25_000;

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'the camera could not start';
}

export function playLive(
  entityId: string,
  video: HTMLVideoElement,
  transport: LiveTransport,
  onPhase: (phase: LivePhase) => void,
): { stop: () => void } {
  let stopped = false;
  let session: string | null = null;
  let pc: RTCPeerConnection | null = null;
  let pollTimer: number | null = null;
  let pictureTimer: number | null = null;
  let next = 0;
  let polls = 0;
  let live = false;

  const say = (phase: LivePhase) => { if (!stopped) onPhase(phase); };
  const clearTimers = () => {
    if (pollTimer !== null) window.clearTimeout(pollTimer);
    if (pictureTimer !== null) window.clearTimeout(pictureTimer);
    pollTimer = null; pictureTimer = null;
  };
  const end = () => {
    clearTimers();
    video.onplaying = null;
    try { pc?.close(); } catch { /* already closed */ }
    pc = null;
    if (session) { const id = session; session = null; void transport.stop(id).catch(() => {}); }
  };
  const fail = (message: string) => { if (stopped) return; say({ kind: 'failed', message }); end(); };

  const addCandidates = async (events: LiveEvents['candidates']) => {
    for (const c of events) {
      if (!pc || (c.sdpMid === null && c.sdpMLineIndex === null)) continue;
      try { await pc.addIceCandidate({ candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex }); } catch { /* one bad candidate is not the end */ }
    }
  };

  const poll = async () => {
    pollTimer = null;
    if (stopped || !session) return;
    try {
      const news = await transport.events(session, next);
      if (stopped) return;
      next = news.next;
      await addCandidates(news.candidates);
      if (news.state === 'ended') {
        if (news.error && news.error !== 'time is up') fail(news.error);
        else { say({ kind: 'ended', why: news.error === 'time is up' ? 'time' : 'server' }); end(); }
        return;
      }
    } catch (error) {
      fail(messageOf(error));
      return;
    }
    polls += 1;
    // Quick while the call is being set up, then a slow heartbeat that tells the box this screen is still here.
    pollTimer = window.setTimeout(() => void poll(), live || polls > 10 ? 4_000 : 1_000);
  };

  void (async () => {
    say({ kind: 'connecting' });
    let config: LiveClientConfig;
    try {
      config = await transport.config(entityId);
    } catch (error) {
      if (stopped) return;
      const message = messageOf(error);
      if (/support|webrtc/i.test(message)) say({ kind: 'unsupported' });
      else fail(message);
      return;
    }
    if (stopped) return;
    if (typeof RTCPeerConnection === 'undefined') { say({ kind: 'unsupported' }); return; }
    try {
      pc = new RTCPeerConnection({ iceServers: config.iceServers });
      if (config.dataChannel) pc.createDataChannel(config.dataChannel);
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });
      const stream = new MediaStream();
      pc.ontrack = (event) => {
        stream.addTrack(event.track);
        if (video.srcObject !== stream) video.srcObject = stream;
        void video.play().catch(() => {});
      };
      pc.onconnectionstatechange = () => {
        if (pc && (pc.connectionState === 'failed')) fail('the video connection dropped');
      };
      video.onplaying = () => {
        if (stopped || live) return;
        live = true;
        if (pictureTimer !== null) window.clearTimeout(pictureTimer);
        pictureTimer = null;
        say({ kind: 'live' });
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await new Promise<void>((resolve) => {
        if (!pc || pc.iceGatheringState === 'complete') { resolve(); return; }
        const done = () => { if (pc?.iceGatheringState === 'complete') resolve(); };
        pc.addEventListener('icegatheringstatechange', done);
        window.setTimeout(resolve, GATHER_MS);
      });
      if (stopped || !pc) return;
      const sdp = pc.localDescription?.sdp ?? offer.sdp ?? '';
      const started = await transport.start(entityId, sdp);
      if (stopped) { void transport.stop(started.session).catch(() => {}); return; }
      session = started.session;
      next = started.next;
      await pc.setRemoteDescription({ type: 'answer', sdp: started.answer });
      await addCandidates(started.candidates);
      pictureTimer = window.setTimeout(() => fail('the video did not arrive'), PICTURE_MS);
      pollTimer = window.setTimeout(() => void poll(), 1_000);
    } catch (error) {
      fail(messageOf(error));
    }
  })();

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      end();
      video.srcObject = null;
    },
  };
}
