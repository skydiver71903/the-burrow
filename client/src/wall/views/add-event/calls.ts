/**
 * The Add page's requests (run ISA wall-kit F7), each through
 * the app's one `call`, so the api object is unchanged. THE DÉISE (2026-12-25): no PINs; the face tapped at
 * "Who is adding it?" rides in its own header, and every calendar write is a route the server fences to the
 * wall's networks.
 */
import { call } from '../../../api.ts';
import type { Answer, WallEvent } from './flow.ts';

export type WallPerson = { id: string; name: string; initial: string; parent: boolean };

const BASE = '/api/panel/m/calendar/wall';
const session = (personId: string) => ({ 'X-Burrow-Wall-Person': personId });
const json = (body: unknown, token: string): RequestInit =>
  ({ headers: { 'content-type': 'application/json', ...session(token) }, body: JSON.stringify(body) });

export const wallCalls = {
  people: () => call<{ people: WallPerson[] }>(`${BASE}/people`),
  added: () => call<{ events: WallEvent[] }>(`${BASE}/events`),
  add: (token: string, body: Record<string, unknown>) => call<Answer>(`${BASE}/events`, { method: 'POST', ...json(body, token) }),
  change: (token: string, id: string, body: Record<string, unknown>) =>
    call<Answer>(`${BASE}/events/${encodeURIComponent(id)}`, { method: 'PATCH', ...json(body, token) }),
  remove: (token: string, id: string) =>
    call<Answer>(`${BASE}/events/${encodeURIComponent(id)}`, { method: 'DELETE', headers: session(token) }),
  /** Pat's voice add (H3): the wall drew its Undo bar. No PIN; the server starts its 12 seconds from the first call. */
  shown: (id: string) => call<{ id: string; until: string }>(`${BASE}/events/${encodeURIComponent(id)}/shown`, { method: 'POST' }),
  /** Undo of Pat's voice add, inside its window. No PIN: Undo is the voice add's guard. */
  undo: (id: string) => call<Answer>(`${BASE}/events/${encodeURIComponent(id)}/undo`, { method: 'POST' }),
};
