/**
 * THE DÉISE: a small RSS 2.0 / Atom reader for the News screen, with no
 * package behind it. It reads only what the wall shows: each story's title,
 * link, summary and time. Summaries lose their HTML and are cut at a sentence
 * near SUMMARY_MAX characters.
 */

export type NewsItem = {
  id: string;
  title: string;
  link: string;
  summary: string;
  /** ISO time the story was published, when the feed says. */
  published: string | null;
};

const SUMMARY_MAX = 520;

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', eacute: 'é', aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú',
  Eacute: 'É', Aacute: 'Á', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', euro: '€', pound: '£', copy: '©', reg: '®', trade: '™',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return NAMED[code] ?? whole;
  });
}

/** An element's text: CDATA opened, entities decoded once. */
function inner(raw: string): string {
  const cdata = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, body: string) => body);
  return decodeEntities(cdata);
}

/** Visible words from a snippet of HTML. */
export function plainText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/(p|div|li|h\d)>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  ).replace(/\s+/g, ' ').trim();
}

function shorten(text: string): string {
  if (text.length <= SUMMARY_MAX) return text;
  const cut = text.slice(0, SUMMARY_MAX);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return stop > SUMMARY_MAX * 0.5 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

function tag(block: string, names: readonly string[]): string | null {
  for (const name of names) {
    const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
    if (match) return match[1]!;
  }
  return null;
}

function atomLink(block: string): string | null {
  const links = [...block.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1]!);
  const pick = links.find((attrs) => /rel=["']alternate["']/i.test(attrs)) ?? links.find((attrs) => !/rel=/i.test(attrs)) ?? links[0];
  const href = pick?.match(/href=["']([^"']+)["']/i);
  return href ? decodeEntities(href[1]!) : null;
}

function isoTime(raw: string | null): string | null {
  if (!raw) return null;
  const at = Date.parse(inner(raw).trim());
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

/** Every story in a feed's XML, newest first as the feed lists them. Unknown or broken XML answers []. */
export function parseFeed(xml: string): NewsItem[] {
  const blocks = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((m) => m[0]);
  const atom = blocks.length === 0;
  if (atom) blocks.push(...[...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map((m) => m[0]));
  const items: NewsItem[] = [];
  for (const block of blocks) {
    const title = plainText(inner(tag(block, ['title']) ?? ''));
    const linkRaw = atom ? atomLink(block) : tag(block, ['link']);
    const link = linkRaw ? inner(linkRaw).trim() : (atomLink(block) ?? '');
    if (!title || !/^https?:\/\//i.test(link)) continue;
    const body = tag(block, ['description', 'summary', 'content:encoded', 'content']) ?? '';
    const summary = shorten(plainText(inner(body)));
    const published = isoTime(tag(block, ['pubDate', 'published', 'updated', 'dc:date']));
    const guid = tag(block, ['guid', 'id']);
    items.push({ id: guid ? inner(guid).trim() : link, title, link, summary: summary === title ? '' : summary, published });
  }
  return items;
}
