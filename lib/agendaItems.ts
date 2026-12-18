// Every agenda item on a City Council agenda or minutes page, with its title.
// A TypeScript port of the item handling in votecard-maker/chw_minutes_scraper.py,
// so the admin can collect items from the live site without running the
// scraper and deploying. Pure functions: fetching and storage live elsewhere.

export interface AgendaItem {
  // Full ID with the year, as TMMIS uses it ("2026.PH31.2"). The year is the
  // one the item was first considered, not always the meeting's.
  itemId: string;
  itemNumber: string; // "PH31.2"
  title: string;
}

export interface AgendaItemsRecord {
  meetingCode: string; // "2027.CC2"
  sources: Array<'agenda' | 'minutes' | 'pasted'>;
  updatedAt: string;
  items: AgendaItem[];
}

export type ReportType = 'agenda' | 'minutes';

const MEETING_CODE_RE = /^\d{4}\.[A-Z]{2,4}\d{1,3}$/;

export function isValidMeetingCode(code: string): boolean {
  return MEETING_CODE_RE.test(code);
}

export function reportUrl(meetingCode: string, type: ReportType): string {
  return `https://secure.toronto.ca/council/report.do?meeting=${encodeURIComponent(meetingCode)}&type=${type}`;
}

// "PH31.2 - Zoning for Low-Carbon Technologies - Final Report". Same rule as
// the Python scraper's ITEM_HEADING_RE.
const ITEM_HEADING_RE = /^([A-Z]{1,3}\d+\.\d+)\b[\s:.\-–—]*(.*)$/;
// Links to item pages carry the full ID: agenda-item.do?item=2026.TE33.2
const ITEM_LINK_RE = /[?&](?:amp;)?item=(\d{4})\.([A-Z]{1,4}\d+\.\d+)\b/g;
// A whole title in parentheses is a placeholder, e.g. "(Removed)".
const PLACEHOLDER_TITLE_RE = /^\(.*\)$/;

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function addHeading(items: Map<string, string>, text: string) {
  const m = ITEM_HEADING_RE.exec(text.replace(/\s+/g, ' ').trim());
  if (!m) return;
  const title = m[2]!.trim();
  if (title && !PLACEHOLDER_TITLE_RE.test(title) && !items.get(m[1]!)) items.set(m[1]!, title);
}

function toItems(headings: Map<string, string>, ids: Map<string, string>, meetingCode: string): AgendaItem[] {
  const year = meetingCode.slice(0, 4);
  return [...headings].map(([itemNumber, title]) => ({
    itemId: ids.get(itemNumber) ?? `${year}.${itemNumber}`,
    itemNumber,
    title,
  }));
}

// From the page's HTML, as TMMIS serves it.
export function parseAgendaHtml(html: string, meetingCode: string): AgendaItem[] {
  const headings = new Map<string, string>();
  for (const m of html.matchAll(/<h[1-5]\b[^>]*>([\s\S]*?)<\/h[1-5]>/gi)) {
    addHeading(headings, decodeEntities(m[1]!.replace(/<[^>]*>/g, ' ')));
  }
  const ids = new Map<string, string>();
  for (const m of html.matchAll(ITEM_LINK_RE)) {
    if (!ids.has(m[2]!)) ids.set(m[2]!, `${m[1]}.${m[2]}`);
  }
  return toItems(headings, ids, meetingCode);
}

// From the page's text, as copied out of a browser (select all, copy). Each
// item heading lands on a line of its own. There are no links to read full
// IDs from, so every item takes the meeting's year; the title lookup also
// matches an item from the year before (see lib/tmmisItems.ts).
export function parseAgendaText(text: string, meetingCode: string): AgendaItem[] {
  const headings = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    // Only "PH31.2 - Title" lines: a body line that merely starts with an
    // item number ("EX1.1 was adopted…") isn't a heading.
    if (/^\s*[A-Z]{1,3}\d+\.\d+\s+[-–—]\s+\S/.test(line)) addHeading(headings, line);
  }
  return toItems(headings, new Map(), meetingCode);
}

// Union by item number, keeping the existing order and appending new items.
// Newer titles win: the minutes reflect the item as Council finally dealt
// with it. A full ID read from a link beats one that fell back to the
// meeting's year.
export function mergeItems(existing: AgendaItem[], incoming: AgendaItem[], meetingCode: string): AgendaItem[] {
  const fallbackYear = meetingCode.slice(0, 4);
  const byNumber = new Map(existing.map(i => [i.itemNumber, { ...i }]));
  for (const item of incoming) {
    const prev = byNumber.get(item.itemNumber);
    const keepPrevId = prev && item.itemId === `${fallbackYear}.${item.itemNumber}` && prev.itemId !== item.itemId;
    byNumber.set(item.itemNumber, { ...item, itemId: keepPrevId ? prev.itemId : item.itemId });
  }
  return [...byNumber.values()];
}
