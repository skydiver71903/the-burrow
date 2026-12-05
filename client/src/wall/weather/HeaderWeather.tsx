/**
 * The weather in the wall's header (run ISA wall-kit F3,
 * ISC-30, ISC-32): lane D3's file. The temperature now and the sky's mark with
 * its word, on the jewel ground (--on-* inks), inside the header's weather
 * place (home/places.ts, WALL_PLACES.weather: 340 by 104).
 *
 * Weather unavailable says nothing. A reading that is not current (over two
 * hours old on the wall's own clock, or the house out of step) keeps its
 * temperature only beside how old it is, in words; over a day old it says
 * nothing. With no weather on the panel (dormant) it draws nothing.
 *
 * The mark is a fixed 64 px box holding the kit's painted `wx/<mark>` for the
 * jewel ground, drawn by KitPicture; a kit without it leaves the box empty,
 * never a glyph, and the word always names the sky. Everything here comes from
 * the panel the wall already read and the Déise's own kit files; the
 * component asks nothing of anyone.
 */
import type { MapWeather, WeatherPanelBlock } from '../../api.ts';
import { KitPicture } from '../kit/KitPicture.tsx';
import type { KitLists } from '../kit/kit.ts';
import { currentWeather } from './sky.ts';
import './wall-weather.css';

export const READY: boolean = true;

/** `kit` is the kit's lists: the wall's own, or a test's. */
export type HeaderWeatherProps = {
  weather: MapWeather | undefined;
  now: Date;
  kit?: KitLists;
  /** THE DÉISE: the fuller reading for the two small lines under the word. */
  details?: WeatherPanelBlock;
  /** THE DÉISE: when given, the whole reading is a button that opens the Weather page. */
  onOpen?: () => void;
};

export function HeaderWeather({ weather, now, kit, details, onOpen }: HeaderWeatherProps) {
  const sky = currentWeather(weather, now);
  if (!sky) return null;
  const said = sky.kind === 'current'
    ? `${sky.word}${sky.temperature ? `, ${sky.temperature.slice(0, -1)} degrees` : ''}`
    : `Weather ${sky.age}: ${sky.word}${sky.temperature ? `, ${sky.temperature.slice(0, -1)} degrees` : ''}`;
  const feels = details?.now?.feels ?? null;
  const today = details?.today ?? null;
  const lineFeels = feels === null ? null : `Feels ${feels}°`;
  const lineDay = today && today.high !== null && today.low !== null
    ? `${today.high}° / ${today.low}°${today.precip !== null && today.precip > 0 ? ` · ${today.precip}%` : ''}`
    : null;
  const body = (
    <>
      <span className="wall-wx-mark" data-mark={sky.mark} aria-hidden="true"><KitPicture place="wx" name={sky.mark} on="ground" size={64} kit={kit} /></span>
      {sky.temperature ? <b className="wall-wx-temp" aria-hidden="true">{sky.temperature}</b> : null}
      <span className="wall-wx-words" aria-hidden="true">
        <span>{sky.word}</span>
        {sky.kind === 'old' ? <span className="wall-wx-age">{sky.age}</span> : null}
        {sky.kind === 'current' && lineFeels ? <span className="wall-wx-more">{lineFeels}</span> : null}
        {sky.kind === 'current' && lineDay ? <span className="wall-wx-more">{lineDay}</span> : null}
      </span>
    </>
  );
  const fuller = [said, lineFeels, lineDay].filter(Boolean).join('. ');
  return onOpen ? (
    <button type="button" className="wall-wx wall-wx-open" data-wx={sky.kind} aria-label={`${fuller}. Open the weather`} onClick={onOpen}>{body}</button>
  ) : (
    <div className="wall-wx" data-wx={sky.kind} role="img" aria-label={fuller}>{body}</div>
  );
}
