/**
 * THE DÉISE: the wall's clock follows the official time, not the computer's.
 *
 * Every CHECK_EVERY_MS the server asks an internet time server, NIST's
 * time.nist.gov first (the US official time, kept by atomic clocks), over
 * NTP, the protocol those servers speak, and works out how far this
 * computer's clock is off. The wall gets the true time in its /api/panel read
 * (block `clock`) and runs its clock that far ahead or behind its own. The time
 * of day it shows is the house's (America/New_York, as the rest of the wall).
 *
 * Nothing is stored. When no time server answers, the wall keeps the last
 * good correction, or the computer's own clock if there has never been one.
 */
import { createSocket } from 'node:dgram';
import type { BurrowModule } from '../../module.ts';

/**
 * time.nist.gov hands out a different NIST server on each ask, and now and then
 * one is busy, so NIST gets a second try before the backups.
 */
export const TIME_SERVERS = ['time.nist.gov', 'time.nist.gov', 'time.cloudflare.com', 'pool.ntp.org'] as const;
export const CHECK_EVERY_MS = 30 * 60_000;
const ASK_TIMEOUT_MS = 5_000;
/** Seconds from 1900-01-01 (NTP's start) to 1970-01-01 (Unix's). */
const NTP_EPOCH_OFFSET = 2_208_988_800;

export type ClockPanelBlock = {
  /** The true time when the panel was answered, epoch ms. */
  now: number;
  /** How far this computer's clock is behind (+) or ahead (-) of the true time. */
  offsetMs: number;
  source: string | null;
  checkedAt: string | null;
};

let offsetMs = 0;
let source: string | null = null;
let checkedAt: string | null = null;
let lastSource: string | null = null;

/** An NTP timestamp (8 bytes at `at`) as epoch ms. */
export function ntpTime(buf: Uint8Array, at: number): number {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const seconds = view.getUint32(at);
  const fraction = view.getUint32(at + 4);
  return (seconds - NTP_EPOCH_OFFSET) * 1000 + Math.round((fraction / 2 ** 32) * 1000);
}

/**
 * The clock offset from one answer (RFC 4330): ((t2 - t1) + (t3 - t4)) / 2,
 * where t1 is when we asked, t2 when the server got it, t3 when it answered and
 * t4 when we heard. Null when the answer is not a sane server reply.
 */
export function offsetFrom(reply: Uint8Array, t1: number, t4: number): number | null {
  if (reply.length < 48) return null;
  const mode = reply[0]! & 0x07;
  const stratum = reply[1]!;
  if (mode !== 4 || stratum === 0 || stratum > 15) return null;
  const t2 = ntpTime(reply, 32);
  const t3 = ntpTime(reply, 40);
  if (!Number.isFinite(t2) || !Number.isFinite(t3) || t3 < 1_600_000_000_000) return null;
  return Math.round(((t2 - t1) + (t3 - t4)) / 2);
}

function ask(host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = createSocket('udp4');
    const packet = new Uint8Array(48);
    packet[0] = 0x1b; // no leap warning, version 3, client mode
    let t1 = 0;
    const done = (fn: () => void) => { clearTimeout(timer); try { socket.close(); } catch { /* closed */ } fn(); };
    const timer = setTimeout(() => done(() => reject(new Error(`${host} did not answer`))), ASK_TIMEOUT_MS);
    socket.on('error', (error) => done(() => reject(error)));
    socket.on('message', (msg) => {
      const t4 = Date.now();
      const offset = offsetFrom(new Uint8Array(msg), t1, t4);
      done(() => (offset === null ? reject(new Error(`${host} gave an odd answer`)) : resolve(offset)));
    });
    t1 = Date.now();
    socket.send(packet, 123, host, (error) => { if (error) done(() => reject(error)); });
  });
}

export async function checkClock(): Promise<void> {
  for (const host of TIME_SERVERS) {
    try {
      const found = await ask(host);
      offsetMs = found;
      source = host;
      checkedAt = new Date().toISOString();
      if (host !== lastSource) console.log(`[clock] on time: following ${host} (this computer is off by ${(found / 1000).toFixed(2)} s)`);
      lastSource = host;
      return;
    } catch (error) {
      console.log(`[clock] ${error instanceof Error ? error.message : error}, trying the next time server`);
    }
  }
  console.warn('[clock] no time server answered; the wall keeps its last correction');
}

/** The true time now, by the last good check. */
export function trueNow(): number {
  return Date.now() + offsetMs;
}

export function clockBlock(): ClockPanelBlock {
  return { now: trueNow(), offsetMs, source, checkedAt };
}

export const clock: BurrowModule = {
  id: 'clock',
  title: 'Clock',
  nav: { label: 'Clock', glyph: '🕰', href: '/clock', order: 87 },
  migrations: [],
  routes: [],
  widget: () => null,
  panel: () => clockBlock(),
  start: () => {
    void checkClock();
    setInterval(() => void checkClock(), CHECK_EVERY_MS);
  },
  exportContent: () => [],
};
