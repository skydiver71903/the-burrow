/**
 * THE DÉISE (Erik, Dec 14): the full month calendar is the wall's screensaver, in place of the newspaper.
 * After FRONT_IDLE_MS (ten minutes) quiet on the home board, the wall opens THE DAY on Month and leaves it
 * there: the idle return does not take it home while it is the screensaver. The first touch makes it the
 * ordinary Month page again (the usual five minutes then bring the board back, and ten more the calendar).
 */
let showing = false;
/** The month page is up as the screensaver. */
export function calendarSaverShowing(): boolean { return showing; }
export function setCalendarSaver(on: boolean): void { showing = on; }

/** Pure: may the screensaver come up now? */
export function saverDue(input: { at: number; quietSince: number; idleMs: number; pat: boolean; held: boolean; ringing: boolean; timers: string }): boolean {
  return !input.pat && !input.held && !input.ringing && input.timers === '' && input.at - input.quietSince >= input.idleMs;
}
