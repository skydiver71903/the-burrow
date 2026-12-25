import { describe, expect, test } from 'bun:test';
import { CameraLive, haLiveSocket, IDLE_MS, MAX_LIVE_MS, parseOffer } from '../server/camera-live.ts';

type Script = { refuseOffer?: boolean; errorEvent?: boolean; noAnswer?: boolean };

/** A Home Assistant that answers the WebRTC commands as HA 2026.12 does. */
function fakeHa(script: Script = {}) {
  const sent: Record<string, unknown>[] = [];
  const sockets: FakeSocket[] = [];
  class FakeSocket {
    onmessage: ((e: { data: string }) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    closed = false;
    constructor(readonly url: URL) {
      sockets.push(this);
      queueMicrotask(() => this.emit({ type: 'auth_required' }));
    }
    emit(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
    send(raw: string) {
      const m = JSON.parse(raw);
      sent.push(m);
      queueMicrotask(() => {
        if (m.type === 'auth') this.emit({ type: m.access_token === 'secret' ? 'auth_ok' : 'auth_invalid' });
        if (m.type === 'camera/webrtc/get_client_config') {
          this.emit({ id: m.id, type: 'result', success: true, result: {
            configuration: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'http://not-ice'] }, { urls: 'javascript:x' }] },
            getCandidatesUpfront: false, dataChannel: 'dataSendChannel',
          } });
        }
        if (m.type === 'camera/webrtc/offer') {
          if (script.refuseOffer) { this.emit({ id: m.id, type: 'result', success: false, error: { code: 'webrtc_offer_failed', message: 'Camera does not support WebRTC' } }); return; }
          this.emit({ id: m.id, type: 'result', success: true, result: null });
          this.emit({ id: m.id, type: 'event', event: { type: 'session', session_id: 'ha-1' } });
          if (script.errorEvent) { this.emit({ id: m.id, type: 'event', event: { type: 'error', code: 'x', message: 'Ring said no' } }); return; }
          if (script.noAnswer) return;
          this.emit({ id: m.id, type: 'event', event: { type: 'candidate', candidate: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0 } } });
          this.emit({ id: m.id, type: 'event', event: { type: 'answer', answer: 'v=0\r\nanswer' } });
          setTimeout(() => this.emit({ id: m.id, type: 'event', event: { type: 'candidate', candidate: { candidate: 'candidate:2 1 udp 1 5.6.7.8 9 typ srflx', sdpMid: '0', sdpMLineIndex: 0 } } }), 5);
        }
      });
    }
    close() { this.closed = true; }
  }
  const open = (token = 'secret') => () => haLiveSocket('http://ha.test', token, FakeSocket as unknown as new (url: string | URL) => WebSocket);
  return { sent, sockets, open };
}

const OFFER = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n';

describe('THE DÉISE live camera views', () => {
  test('the config keeps only real ICE servers and Ring\'s data channel, and closes its socket', async () => {
    const ha = fakeHa();
    const live = new CameraLive();
    const config = await live.config(ha.open(), 'camera.front_door_live_view');
    expect(config).toEqual({ iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }], dataChannel: 'dataSendChannel', candidatesUpfront: false });
    expect(ha.sockets[0]!.url.toString()).toBe('ws://ha.test/api/websocket');
    expect(ha.sockets[0]!.closed).toBe(true);
  });

  test('a view carries the offer, hands back the answer, and later candidates arrive by polling', async () => {
    const ha = fakeHa();
    const live = new CameraLive();
    const start = await live.start(ha.open(), 'user:erik', 'camera.front_door_live_view', OFFER);
    expect(start.answer).toBe('v=0\r\nanswer');
    expect(start.candidates.map((c) => c.candidate)).toEqual(['candidate:1 1 udp 1 1.2.3.4 5 typ host']);
    expect(ha.sent.find((m) => m.type === 'camera/webrtc/offer')).toMatchObject({ entity_id: 'camera.front_door_live_view', offer: OFFER });
    await Bun.sleep(20);
    const events = live.events('user:erik', start.session, start.next)!;
    expect(events.state).toBe('live');
    expect(events.candidates.map((c) => c.candidate)).toEqual(['candidate:2 1 udp 1 5.6.7.8 9 typ srflx']);
    // Someone else cannot read or stop another person's view.
    expect(live.events('user:max', start.session, 0)).toBeNull();
    expect(live.stop('user:max', start.session)).toBe(false);
    expect(live.stop('user:erik', start.session)).toBe(true);
    expect(ha.sockets.at(-1)!.closed).toBe(true);
    expect(live.events('user:erik', start.session, 0)).toBeNull();
  });

  test('the token never appears anywhere but the auth message', async () => {
    const ha = fakeHa();
    const live = new CameraLive();
    const start = await live.start(ha.open(), 'panel', 'camera.living_room_live_view', OFFER);
    expect(JSON.stringify(start)).not.toContain('secret');
    expect(ha.sent.filter((m) => JSON.stringify(m).includes('secret')).map((m) => m.type)).toEqual(['auth']);
    live.stop('panel', start.session);
  });

  test('a camera that refuses, or errors, ends the view and says why', async () => {
    const live = new CameraLive();
    await expect(live.start(fakeHa({ refuseOffer: true }).open(), 'panel', 'camera.x', OFFER)).rejects.toThrow('Camera does not support WebRTC');
    await expect(live.start(fakeHa({ errorEvent: true }).open(), 'panel', 'camera.x', OFFER)).rejects.toThrow('Ring said no');
    await expect(live.start(fakeHa().open('wrong'), 'panel', 'camera.x', OFFER)).rejects.toThrow('refused the token');
    expect(live.size).toBe(0);
  });

  test('a screen that stops asking, or a view past its time, is ended so no camera streams to nobody', async () => {
    let now = 1_000_000;
    const live = new CameraLive({ now: () => now });
    const ha = fakeHa();
    const a = await live.start(ha.open(), 'panel', 'camera.outside_live_view', OFFER);
    now += IDLE_MS + 1;
    live.sweep();
    expect(ha.sockets[0]!.closed).toBe(true);
    expect(live.size).toBe(0);

    const b = await live.start(ha.open(), 'panel', 'camera.outside_live_view', OFFER);
    for (let t = 0; t < MAX_LIVE_MS; t += 10_000) { now += 10_000; live.events('panel', b.session, 0); }
    const ended = live.events('panel', b.session, 0)!;
    expect(ended.state).toBe('ended');
    expect(ended.error).toBe('time is up');
    expect(a.session).not.toBe(b.session);
  });

  test('only a browser-shaped offer is carried', () => {
    expect(parseOffer(OFFER)).toBe(OFFER);
    expect(parseOffer('hello')).toBeNull();
    expect(parseOffer(42)).toBeNull();
    expect(parseOffer(`v=0${'x'.repeat(40_000)}`)).toBeNull();
  });
});

describe('THE DÉISE live camera viewer rules', () => {
  test('names, lengths and the countdown', async () => {
    const { cameraName, liveLength, timeLeft, WIRED_LIVE_MS, BATTERY_LIVE_MS } = await import('../client/src/camera/CameraViewer.tsx');
    expect(cameraName('Front Door Live view')).toBe('Front Door');
    expect(cameraName('Backyard Last recording')).toBe('Backyard');
    expect(cameraName('Porch')).toBe('Porch');
    const camera = { entity_id: 'camera.backyard_live_view', kind: 'camera', display_name: 'Backyard Live view' } as never;
    expect(liveLength(camera)).toBe(WIRED_LIVE_MS);
    expect(liveLength({ ...(camera as object), extra: { battery: 72 } } as never)).toBe(BATTERY_LIVE_MS);
    expect(timeLeft(119_400)).toBe('2:00');
    expect(timeLeft(24_000)).toBe('0:24');
    expect(timeLeft(-5)).toBe('0:00');
  });
});
