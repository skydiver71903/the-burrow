import type { MapWeather, WeatherPanelBlock } from '../../api.ts';
import { houseClock } from './header.ts';
import { houseShortDate } from '../timers/model.ts';
import { TimerPills } from '../timers/Timers.tsx';
import type { WallPlaceId } from './places.ts';
import { HeaderWeather } from '../weather/HeaderWeather.tsx';
import { InsideTemp, insideReading } from './InsideTemp.tsx';
import type { MapDevice } from '../../api.ts';
import { HeaderRoomGate, useHeaderRoom } from '../weather/HeaderRoom.tsx';
import { TimerControl } from '../timer-start/TimerControl.tsx';
import { TrinityKnot } from '../../ui.tsx';
import { KitchenTimerPills } from '../views/kitchen/KitchenTimerPills.tsx';
import { useSyncExternalStore } from 'react';
import { kitchenTimers, subscribeKitchenTimers } from '../views/kitchen/timers.ts';

export type WallHeaderProps = {
  now: Date;
  lost: string | null;
  /** The Map block's weather, for the weather place. */
  weather?: MapWeather;
  /** THE DÉISE: Open-Meteo's fuller reading (feels-like, high and low, chance of rain or snow). */
  details?: WeatherPanelBlock;
  /** THE DÉISE: the map's devices, for the thermostat's inside temperature beside the weather. */
  devices?: readonly MapDevice[];
  /** THE DÉISE: a tap on the inside temperature opens THE HOUSE. */
  onHouse?: () => void;
  /** THE DÉISE: a tap on the weather opens THE DAY on its Weather page. */
  onWeather?: () => void;
  /** The board's places that are on. */
  places?: readonly WallPlaceId[];
};

/**
 * The home board's header: the trinity knot and THE DÉISE, the house's date and a large clock, in
 * the house's own zone (ISC-27). When the Déise has not answered for five
 * minutes the line under the name says so in words (ISC-92); it clears on the
 * next good read. While timers run, or a finished one's quiet notice stands,
 * they sit between the name and the clock and the date shortens to make room
 * (run ISA F8, ISC-113, ISC-115, ISC-155).
 *
 * Two places wait on it (places.ts, run ISA wall-kit): the
 * Timer control after the timers (lane I) and the weather before the date
 * (lane D3). The weather shares the row with one running timer at most and
 * never with the quiet notice (weather/HeaderRoom.tsx, the rule agreed with the
 * timers' owner): with two or more running, or the notice standing, it steps
 * out and the header is laid out exactly as with no weather, the date beside
 * the clock and the timers' row at its full width. With the weather there and
 * one timer running, the date moves under THE BURROW, where the family's name
 * sits, so the timer keeps its room (the approved mockup's fullest header).
 * While the line under the name says the house is lost and the timers are in
 * the row, the weather gives its place to the timers too: the lost line holds
 * THE BURROW's corner, the date is back beside the clock, and with the
 * weather's 340 px gone too the row would be narrower than the quiet notice and
 * the count pill need (ISC-202's measure); the reading the wall holds then is
 * only the last the house sent. While those lanes are off the header is as it
 * was.
 *
 * The timers change every second while one runs. The header reads none of it:
 * the pills are their own leaf, and the two facts the header lays out by come
 * from HeaderRoomGate, so the header draws again only when one of those changes
 * or its own props do.
 */
export function WallHeader(props: WallHeaderProps) {
  return <HeaderRoomGate><WallHeaderRow {...props} /></HeaderRoomGate>;
}

function WallHeaderRow({ now, lost, weather, details, onWeather, places = [], devices, onHouse }: WallHeaderProps) {
  const clock = houseClock(now);
  const room = useHeaderRoom();
  // THE DÉISE: a cooking timer from a recipe takes room in the row too, so the date shortens as for the house's timers.
  const cookingTimers = useSyncExternalStore(subscribeKitchenTimers, kitchenTimers, kitchenTimers).length > 0;
  const timers = room.timers;
  const weatherOn = places.includes('weather') && room.weather && !(lost && timers);
  const dateUnder = weatherOn && timers && !lost;
  const insideOn = !timers && !cookingTimers && !lost && insideReading(devices) !== null;
  return (
    <header className="wall-header" data-wall-card="header">
      <div className="wall-brand">
      <TrinityKnot className="wall-knot" size={92} />
      <div className="wall-word">
        THE DÉISE
        {lost
          ? <small className="wall-lost" role="alert"><span className="wall-lost-mark" aria-hidden="true">!</span>{lost}</small>
          : <small>{dateUnder ? clock.date : 'DÚN GARBHÁN'}</small>}
      </div>
      </div>
      {timers ? <TimerPills /> : null}
      {places.includes('timer') ? <div className="wall-place" data-place="timer"><TimerControl /></div> : null}
      {weatherOn ? <div className="wall-place" data-place="weather"><HeaderWeather weather={weather} now={now} details={details} onOpen={onWeather} /></div> : null}
      {/* THE DÉISE: the thermostat's inside temperature, while no timer needs the row's room. */}
      {insideOn ? <InsideTemp devices={devices} onOpen={onHouse} /> : null}
      {/* THE DÉISE: cooking timers started from a recipe, beside the date while any runs. */}
      <KitchenTimerPills />
      <div className="wall-when">
        {dateUnder ? null : !insideOn
          ? <div className="wall-date">{timers || cookingTimers ? houseShortDate(now) : clock.date}</div>
          : <div className="wall-date">{/* THE DÉISE: the weekday over the day and month, so the inside temperature has room */}
              <span className="wall-date-day">{clock.date.split(' ')[0]}</span> <span className="wall-date-rest">{clock.date.split(' ').slice(1).join(' ')}</span>
            </div>}
        <div className="wall-clock">{clock.time}<span>{clock.half}</span></div>
      </div>
    </header>
  );
}
