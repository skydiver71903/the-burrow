import { BedtimeCard, readWallBedtime } from '../../bedtime/BedtimeCard.tsx';
import { useBedtime } from '../../bedtime/store.ts';
import type { ReactNode } from 'react';
import type { WallDoor, WallPanel } from '../contract.ts';
import { usePensieveTurn, wallSlides } from '../../screens/PensieveWall.tsx';
import { openDayOn } from '../views/WallDayDoor.tsx';
import { WallHeader } from './WallHeader.tsx';
import { TodayCard } from './TodayCard.tsx';
import { DeiseMusicCard } from '../music/DeiseMusicCard.tsx';
import { TodoCard } from './TodoCard.tsx';
import { PhotoCard } from './PhotoCard.tsx';
import { GroceriesCard } from './GroceriesCard.tsx';
import { CountdownLine } from '../countdowns/CountdownLine.tsx';
import { openKitchenOn } from '../views/WallKitchen.tsx';
import { Dock } from './Dock.tsx';
import { wallPlacesOn, wallPlacesToday, WallPlacesShown, type WallPlaceId } from './places.ts';
import { NoteSlip } from '../note/NoteSlip.tsx';
import { DinnerLine } from '../dinner/DinnerLine.tsx';
import { houseDay } from './header.ts';
import '../wall-places.css';
import './wall-deise-home.css';

/**
 * The home board: the approved mockup (design/wall-home-mockup.html) carrying
 * the family's live GET /api/panel answer. Header, Today, Music, Tasks, the
 * photo, This week, and the dock, each in the mockup's
 * place and size on the 1920 by 1080 stage. Nothing on it scrolls.
 *
 * The board's new places (places.ts, run ISA wall-kit): the
 * weather and the Timer control in the header, the faces and the dinner on
 * Today, the balances and a countdown on Tasks, and the family's note pinned
 * beside the photo. Each is drawn only while its lane is on, and the dinner
 * only on a day that has one, the faces only once a face is chosen, the
 * countdown only on a day with one to come (wallPlacesToday); the shell names those that are
 * in the stage's `data-places`, and wall-places.css makes room for them only
 * then. The Today card reads them from WallPlacesShown.
 */
export function HomeBoard({
  panel,
  now,
  lost,
  music,
  onDoor,
  onRing,
  onMemories,
  onNote,
  onMusic,
  under = false,
  pat,
  places = wallPlacesOn(),
}: {
  panel: WallPanel | null;
  now: Date;
  lost: string | null;
  music: { busy: boolean; problem: string; onMedia: (entityId: string, action: 'play' | 'pause') => void };
  onDoor: (door: WallDoor) => void;
  onRing: (id: string) => void;
  /** Open the memories viewer on the photo at this address. */
  onMemories?: (src: string) => void;
  /** Open the family's note board full screen (the note place). */
  onNote?: () => void;
  /** THE DÉISE: open the music page (the music card). */
  onMusic?: () => void;
  /** True while the memories viewer covers the board: it stays mounted, hidden and inert. */
  under?: boolean;
  pat: ReactNode;
  /** The places that are on: every lane's switch, unless a test names them. */
  places?: readonly WallPlaceId[];
}) {
  const blocks = panel?.blocks;
  const bedtime = useBedtime(readWallBedtime);
  const turn = usePensieveTurn(wallSlides(blocks?.pensieve).length);
  const day = houseDay(now);
  const shown = wallPlacesToday(places, blocks?.grocery?.dinner, day, blocks?.map?.weather, now, blocks?.pensieve?.people, blocks?.calendar?.countdowns);
  return (
    <WallPlacesShown.Provider value={shown}>
    <div className="wall-home" inert={under}>
      <WallHeader now={now} lost={lost} weather={blocks?.map?.weather} details={blocks?.weather} onWeather={() => { openDayOn('weather'); onDoor('day'); }} places={shown} devices={blocks?.map?.devices} onHouse={() => onDoor('house')} />
      <TodayCard calendar={blocks?.calendar} now={now} />
      {shown.includes('dinner') ? <div className="wall-place" data-place="dinner"><DinnerLine dinner={blocks?.grocery?.dinner} day={day} /></div> : null}
      {/* THE DÉISE: the nearest countdown at the Today card's foot, under the dinner. */}
      {shown.includes('countdown') ? <div className="wall-place" data-place="countdown"><CountdownLine countdowns={blocks?.calendar?.countdowns} now={now} /></div> : null}
      {/* THE DÉISE: Erik's Spotify on the Echos (the Burrow's Sonos card, MusicCard.tsx, is kept but not shown). */}
      <DeiseMusicCard onOpen={() => onMusic?.()} />
      {/* THE DÉISE (2026-12-25): the house's To Do list, in place of the chore rings. */}
      {/* THE DÉISE (Jan 1): from 10 PM to 6 AM the To Do card is Bedtime */}
      {bedtime?.window ? <BedtimeCard state={bedtime} /> : <TodoCard block={blocks?.todo} />}
      {shown.includes('note') ? <div className="wall-place" data-place="note"><NoteSlip note={blocks?.owlery?.note} onOpen={() => onNote?.()} /></div> : null}
      <PhotoCard block={blocks?.pensieve} index={turn} onOpen={onMemories} />
      <GroceriesCard block={blocks?.grocery} onOpen={() => { openKitchenOn('groceries'); onDoor('kitchen'); }} />
      <Dock onDoor={onDoor} pat={pat} />
    </div>
    </WallPlacesShown.Provider>
  );
}
