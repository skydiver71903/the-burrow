/**
 * THE DÉISE: THE DAY's Weather page. Right now (big, with feels-like, wind,
 * humidity, sunrise and sunset, and Dungarvan's weather now), the next 16
 * hours two at a time, and the next 10 days. The server reads it all from
 * Open-Meteo every 15 minutes (server/modules/weather); this page only draws
 * the `weather` block of the panel. Open-Meteo is credited, as its free data
 * asks.
 */
import type { WeatherPanelBlock } from '../../../api.ts';
import type { WallPanel } from '../../contract.ts';
import { SkyIcon } from './SkyIcon.tsx';
import './wall-weather.css';

/** "2026-12-04T19:00" (a local time from the feed) as "7 PM" or "7:30 AM". */
export function clockOf(local: string | null, minutes = false): string {
  if (!local) return '';
  const h = Number(local.slice(11, 13));
  const m = local.slice(14, 16);
  if (!Number.isFinite(h)) return '';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${minutes ? `:${m}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "2026-12-05" as the weekday and the day of the month. */
export function dayOf(day: string): { weekday: string; date: string } {
  const at = new Date(`${day}T12:00:00Z`);
  return {
    weekday: at.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    date: at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
  };
}

function awayClock(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date());
  } catch {
    return '';
  }
}

const deg = (n: number | null) => (n === null ? '–' : `${n}°`);
const wetWord = (condition: string) => (condition === 'snowy' || condition === 'snowy-rainy' ? 'snow' : 'rain');

export function WallWeather({ panel }: { panel: WallPanel }) {
  const wx: WeatherPanelBlock | undefined = panel.blocks.weather;
  if (!wx || !wx.now) {
    return (
      <div className="wall-wxp-empty">
        <p>{wx?.problem ?? 'The weather is on its way. The wall reads it every 15 minutes.'}</p>
      </div>
    );
  }
  const { now, today, away } = wx;
  const hours = wx.hours.filter((_, i) => i % 2 === 0).slice(0, 8);
  return (
    <div className="wall-wxp">
      <section className="wall-wxp-card wall-wxp-now" aria-label="The weather right now">
        <p className="wall-wxp-k">Right now · {wx.place}</p>
        <div className="wall-wxp-big">
          <SkyIcon condition={now.condition} size={112} />
          <div>
            <b>{deg(now.temp)}</b>
            <span>{now.word}</span>
          </div>
        </div>
        <dl className="wall-wxp-facts">
          <div><dt>Feels like</dt><dd>{deg(now.feels)}</dd></div>
          {today ? <div><dt>High · Low</dt><dd>{deg(today.high)} · {deg(today.low)}</dd></div> : null}
          <div><dt>Wind</dt><dd>{now.windMph === null ? '–' : `${now.windFrom} ${now.windMph} mph`}</dd></div>
          <div><dt>Humidity</dt><dd>{now.humidity === null ? '–' : `${now.humidity}%`}</dd></div>
          {today?.sunrise ? <div><dt>Sunrise</dt><dd>{clockOf(today.sunrise, true)}</dd></div> : null}
          {today?.sunset ? <div><dt>Sunset</dt><dd>{clockOf(today.sunset, true)}</dd></div> : null}
        </dl>
        {away ? (
          <p className="wall-wxp-away">
            <SkyIcon condition={away.condition} size={36} />
            {away.place} now: <b>{deg(away.temp)}{away.word ? `, ${away.word.toLowerCase()}` : ''}</b> · {awayClock(away.timeZone)} there
          </p>
        ) : null}
      </section>

      <section className="wall-wxp-card wall-wxp-hours" aria-label="The next 16 hours">
        <header><p className="wall-wxp-k">The next 16 hours</p><small>chance of rain or snow under each hour</small></header>
        <ol>
          {hours.map((h) => (
            <li key={h.time}>
              <span className="wall-wxp-when">{clockOf(h.time)}</span>
              <SkyIcon condition={h.condition} size={52} />
              <b>{deg(h.temp)}</b>
              <span className="wall-wxp-pct">{h.precip === null ? '' : `${h.precip}%`}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="wall-wxp-card wall-wxp-days" aria-label="The next 10 days">
        <header><p className="wall-wxp-k">The next {wx.days.length} days</p><small>{wx.credit}</small></header>
        <ol>
          {wx.days.map((d, i) => {
            const { weekday, date } = dayOf(d.day);
            const wet = (d.precip ?? 0) >= 30;
            return (
              <li key={d.day} className={`${i === 0 ? 'is-today' : ''}${wet ? ' is-wet' : ''}`}>
                <b className="wall-wxp-dname">{i === 0 ? 'Today' : weekday}</b>
                <span className="wall-wxp-date">{date}</span>
                <SkyIcon condition={d.condition} size={58} />
                <b className="wall-wxp-hi">{deg(d.high)}</b>
                <span className="wall-wxp-lo">{deg(d.low)}</span>
                <span className="wall-wxp-pct">
                  {d.precip === null ? '' : `${d.precip}% ${wetWord(d.condition)}`}
                  {d.snow && d.snow >= 0.1 ? <><br />{d.snow}″ snow</> : null}
                </span>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
