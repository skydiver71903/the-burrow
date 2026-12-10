/** THE DÉISE music icons: drawn, presentational only (the button around each is the hit target). */
const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const PREV = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5v14" {...S} /><path d="M19 5l-10 7 10 7z" fill="currentColor" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" /></svg>;
export const NEXT = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 5v14" {...S} /><path d="M5 5l10 7-10 7z" fill="currentColor" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" /></svg>;
export const PAUSE = <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" fill="currentColor" /><rect x="14" y="5" width="4" height="14" fill="currentColor" /></svg>;
export const PLAY = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="currentColor" /></svg>;
export const SPEAKER = <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="3" {...S} /><circle cx="12" cy="14.5" r="3.2" {...S} /><circle cx="12" cy="7" r="1.3" fill="currentColor" /></svg>;
export const MINUS = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" {...S} strokeWidth={2.6} /></svg>;
export const PLUS = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" {...S} strokeWidth={2.6} /></svg>;
export const SHUFFLE = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3" {...S} /></svg>;
export const REPEAT = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3" {...S} /></svg>;
export const NOTE = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13" {...S} /><circle cx="6.5" cy="18" r="2.6" fill="currentColor" /><circle cx="17.5" cy="16" r="2.6" fill="currentColor" /></svg>;
export const STAR = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 16.8l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="currentColor" /></svg>;
