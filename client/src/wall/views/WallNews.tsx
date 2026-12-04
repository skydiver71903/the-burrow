/**
 * THE DÉISE: NEWS, behind the dock's fourth door. Four pages (United States,
 * Lehigh Valley, Ireland, Dungarvan & Waterford), each the newest stories from
 * one feed the server reads every half hour (server/modules/news). Tap a
 * headline and its summary shows large beside the list, with a QR code: point
 * a phone at it to read the whole story there. The wall never opens the news
 * site itself.
 */
import { useMemo, useState } from 'react';
import type { NewsPanelBlock, NewsSectionView } from '../../api.ts';
import { qrMatrix, qrPath } from '../../../../shared/qr.ts';
import type { WallPanel } from '../contract.ts';
import { WallViewBar } from './WallViewBar.tsx';
import './wall-news.css';

/** The short words each page button carries. */
const TAB_WORDS: Record<string, string> = { us: 'US', lv: 'Lehigh Valley', ie: 'Ireland', waterford: 'Dungarvan' };
/** The most headlines the list shows: as many as fit the column without scrolling. */
const LIST_MOST = 8;

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return '';
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function QrCode({ link }: { link: string }) {
  const drawn = useMemo(() => {
    try {
      const matrix = qrMatrix(link);
      return { size: matrix.length + 8, path: qrPath(matrix) };
    } catch {
      return null;
    }
  }, [link]);
  if (!drawn) return null;
  return (
    <svg className="wall-news-qr" viewBox={`0 0 ${drawn.size} ${drawn.size}`} role="img" aria-label="QR code for the full story" shapeRendering="crispEdges">
      <rect width={drawn.size} height={drawn.size} className="wall-news-qr-light" />
      <path d={drawn.path} className="wall-news-qr-dark" />
    </svg>
  );
}

export function WallNews({ panel, onHome }: { panel: WallPanel; onHome: () => void }) {
  const block: NewsPanelBlock | undefined = panel.blocks.news;
  const sections: NewsSectionView[] = block?.sections ?? [];
  const [tab, setTab] = useState<string>('us');
  const [picked, setPicked] = useState<Record<string, string>>({});
  const section = sections.find((one) => one.id === tab) ?? sections[0];
  const items = section?.items.slice(0, LIST_MOST) ?? [];
  const story = items.find((item) => item.id === picked[section?.id ?? '']) ?? items[0];

  return (
    <>
      <WallViewBar
        door="news"
        onHome={onHome}
        pages={sections.map((one) => ({ id: one.id, label: TAB_WORDS[one.id] ?? one.label }))}
        page={section?.id}
        onPage={setTab}
      />
      <div className="wall-view-body wall-news">
        {!section ? (
          <p className="wall-news-empty">The news is on its way. The wall reads it every half hour.</p>
        ) : (
          <>
            <section className="wall-news-list" aria-label={`${section.label} headlines`}>
              <header className="wall-news-head">
                <span>{section.label}</span>
                <small>from {section.source}{section.fetchedAt ? ` · ${ago(section.fetchedAt)}` : ''}</small>
              </header>
              {section.problem ? <p className="wall-news-problem" role="status">{section.problem}</p> : null}
              {items.length === 0 && !section.problem ? <p className="wall-news-empty">No stories yet. The wall is reading {section.source} now.</p> : null}
              {items.map((item) => {
                const on = item.id === story?.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`wall-news-row${on ? ' is-on' : ''}`}
                    aria-pressed={on}
                    onClick={() => setPicked((was) => ({ ...was, [section.id]: item.id }))}
                  >
                    <span className="wall-news-title">{item.title}</span>
                    <small>{item.local ? <b>Dungarvan · </b> : null}{ago(item.published)}</small>
                  </button>
                );
              })}
            </section>
            {story ? (
              <article className="wall-news-story" key={story.id}>
                <p className="wall-news-kick">{section.source}{story.published ? ` · ${ago(story.published)}` : ''}</p>
                <h2>{story.title}</h2>
                {story.summary ? <p className="wall-news-summary">{story.summary}</p> : <p className="wall-news-summary wall-news-nosum">This story came without a summary. Scan the code to read it.</p>}
                <div className="wall-news-more">
                  <QrCode link={story.link} />
                  <div>
                    <b>Want the whole story?</b>
                    <span>Point your phone’s camera here to read the full article.</span>
                  </div>
                </div>
              </article>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
