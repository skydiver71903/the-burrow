/**
 * THE DÉISE: one small line drawing per sky (Home Assistant's condition
 * words, which the server's Open-Meteo reader also speaks). Sun parts take
 * --wx-sun, clouds --wx-cloud, rain and snow --wx-wet (wall-weather.css).
 */
import type { ReactElement } from 'react';

const SUN = <><circle cx="12" cy="12" r="4.5" className="wx-sun" /><path className="wx-sun" d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" /></>;
const MOON = <path className="wx-cloud" d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />;
const CLOUD = <path className="wx-cloud" d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.6A3.3 3.3 0 0 0 7 18z" />;
const SMALL_CLOUD = <path className="wx-cloud" d="M7 14h10a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.4A2.8 2.8 0 0 0 7 14z" />;
const PARTLY = <><path className="wx-sun" d="M8 4v1.5M3.5 8.5H5M4.8 5.3l1 1M11.2 5.3l-1 1M5.6 10.4A3 3 0 0 1 10.8 8" /><path className="wx-cloud" d="M9 19h8a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.4A2.8 2.8 0 0 0 9 19z" /></>;
const RAIN = <path className="wx-wet" d="M9 17l-1 3M13 17l-1 3M17 17l-1 3" />;
const HEAVY = <path className="wx-wet" d="M8 16.5l-1.5 4.5M11.5 16.5L10 21M15 16.5L13.5 21M18.5 16.5L17 21" />;
const SNOW = <path className="wx-wet wx-dots" d="M8 18h.01M12 20h.01M16 18h.01M10 22h.01M14 22h.01" />;
const SLEET = <><path className="wx-wet" d="M8 17l-1 3M16 17l-1 3" /><path className="wx-wet wx-dots" d="M12 19h.01M12 22h.01" /></>;
const FOG = <path className="wx-cloud" d="M4 9h16M3 13h18M5 17h14" />;
const BOLT = <path className="wx-sun" d="M13 14l-3 4h3l-2 4" />;

const DRAWN: Record<string, ReactElement> = {
  sunny: SUN,
  'clear-night': MOON,
  partlycloudy: PARTLY,
  cloudy: CLOUD,
  fog: FOG,
  rainy: <>{SMALL_CLOUD}{RAIN}</>,
  pouring: <>{SMALL_CLOUD}{HEAVY}</>,
  snowy: <>{SMALL_CLOUD}{SNOW}</>,
  'snowy-rainy': <>{SMALL_CLOUD}{SLEET}</>,
  'lightning-rainy': <>{SMALL_CLOUD}{BOLT}</>,
  lightning: <>{SMALL_CLOUD}{BOLT}</>,
  hail: <>{SMALL_CLOUD}{SNOW}</>,
};

export function SkyIcon({ condition, size = 48 }: { condition: string; size?: number }) {
  return (
    <svg className="wx-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {DRAWN[condition] ?? CLOUD}
    </svg>
  );
}
