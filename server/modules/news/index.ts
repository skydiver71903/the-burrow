/**
 * THE DÉISE: News, on the kitchen wall only (behind the NEWS door).
 *
 * Four tabs, each read from a public RSS feed every half hour and held in
 * memory: nothing is written to the database, so there is nothing to export.
 * The wall gets the stories in its /api/panel read (block `news`). The module
 * has no routes, no home widget and no nav entry on phones (WALL_ONLY_MODULES
 * in modules/index.ts): it lives on the wall.
 *
 * Waterford's tab reads WLR FM's news and puts Dungarvan and West Waterford
 * stories first. Change a feed's address here; the wall shows the tab's own
 * line when a feed cannot be reached.
 */
import type { BurrowModule } from '../../module.ts';
import { parseFeed, type NewsItem } from './rss.ts';

export type NewsFeed = {
  id: string;
  /** The tab's words. */
  label: string;
  /** Who the stories come from, as the wall prints it. */
  source: string;
  url: string;
  /** Stories whose title or summary match go to the top, in their own order. */
  first?: RegExp;
};

export const NEWS_FEEDS: readonly NewsFeed[] = [
  { id: 'us', label: 'United States', source: 'NPR', url: 'https://feeds.npr.org/1003/rss.xml' },
  { id: 'lv', label: 'Lehigh Valley', source: 'LehighValleyNews.com', url: 'https://www.lehighvalleynews.com/tags/top-stories.rss' },
  { id: 'ie', label: 'Ireland', source: 'RTÉ News', url: 'https://www.rte.ie/feeds/rss/?index=/news' },
  {
    id: 'waterford',
    label: 'Dungarvan & Waterford',
    source: 'WLR FM',
    url: 'https://wlrfm.com/news/feed/',
    first: /\b(dungarvan|d[uú]n garbh[aá]n|west waterford|abbeyside|an rinn|ring gaeltacht|ballinacourty|clonea|kilmacthomas|cappoquin|lismore)\b/i,
  },
];

/** How often every feed is read again, and how long one read may take. */
export const NEWS_REFRESH_MS = 30 * 60_000;
const FETCH_TIMEOUT_MS = 20_000;
/** The most stories a tab keeps. */
const PER_TAB = 15;

export type NewsSection = {
  id: string;
  label: string;
  source: string;
  items: (NewsItem & { local?: true })[];
  /** When the feed last answered with stories. */
  fetchedAt: string | null;
  /** A plain line when the last read failed; the stories from before stay. */
  problem: string | null;
};

export type NewsPanelBlock = { sections: NewsSection[]; checkedAt: string | null };

const cache = new Map<string, NewsSection>();
let checkedAt: string | null = null;

function emptySection(feed: NewsFeed): NewsSection {
  return { id: feed.id, label: feed.label, source: feed.source, items: [], fetchedAt: null, problem: null };
}

/** Local stories first (in feed order), then the rest; at most PER_TAB. */
export function orderStories(items: readonly NewsItem[], first?: RegExp): NewsSection['items'] {
  if (!first) return items.slice(0, PER_TAB);
  const local = items.filter((item) => first.test(`${item.title} ${item.summary}`));
  const rest = items.filter((item) => !local.includes(item));
  return [...local.map((item) => ({ ...item, local: true as const })), ...rest].slice(0, PER_TAB);
}

async function readFeed(feed: NewsFeed): Promise<void> {
  const before = cache.get(feed.id) ?? emptySection(feed);
  try {
    const res = await fetch(feed.url, {
      headers: { 'user-agent': 'TheDeise/1.0 (family kitchen wall; RSS reader)', accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`the feed answered ${res.status}`);
    const items = parseFeed(await res.text());
    if (!items.length) throw new Error('the feed had no stories in it');
    cache.set(feed.id, { ...before, items: orderStories(items, feed.first), fetchedAt: new Date().toISOString(), problem: null });
  } catch (error) {
    const why = error instanceof Error ? error.message : 'it did not answer';
    console.warn(`[news] ${feed.source} could not be read: ${why}`);
    cache.set(feed.id, { ...before, problem: `${feed.source} could not be reached just now. ${before.items.length ? 'These are the stories from before.' : 'The wall will try again shortly.'}` });
  }
}

export async function refreshNews(): Promise<void> {
  await Promise.all(NEWS_FEEDS.map(readFeed));
  checkedAt = new Date().toISOString();
}

export function newsBlock(): NewsPanelBlock {
  return { sections: NEWS_FEEDS.map((feed) => cache.get(feed.id) ?? emptySection(feed)), checkedAt };
}

export const news: BurrowModule = {
  id: 'news',
  title: 'News',
  nav: { label: 'News', glyph: '📰', href: '/news', order: 85 },
  migrations: [],
  routes: [],
  widget: () => null,
  panel: () => newsBlock(),
  start: () => {
    void refreshNews();
    setInterval(() => void refreshNews(), NEWS_REFRESH_MS);
  },
  exportContent: () => [],
};
