import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import type { MinutesVote } from './bluesky';
import { splitTmmisItemId } from './linkCards';

// Agenda item titles, from two kinds of committed file:
//   - data/items/{meetingCode}.json: every item on a meeting's agenda or
//     minutes, voted on or not, with its exact item ID. Written by
//     votecard-maker/chw_minutes_scraper.py.
//   - data/votes/{meetingCode}.json: recorded votes only. The fallback for
//     meetings with no items file.

export interface AgendaItemsFile {
  meetingCode: string;
  items: Array<{ itemId?: string; itemNumber: string; title: string }>;
}

export interface VotesFile {
  meetingCode: string;
  votes: Pick<MinutesVote, 'itemNumber' | 'itemTitle'>[];
}

export interface TitleIndex {
  // Exact item ID ("2026.PH31.2") → title, from items files.
  byId: Map<string, string>;
  // Item number ("EX33.1") → the years it appears under, from vote files.
  // Item numbers are unique within a council term, but a vote file's year is
  // the year Council met, which can be a year after the committee meeting
  // that gives the item its ID (a January Council meeting takes up December
  // committee items).
  byNumber: Map<string, Array<{ year: number; title: string }>>;
}

let _index: TitleIndex | null = null;

export function buildTitleIndex(votesFiles: VotesFile[], itemsFiles: AgendaItemsFile[] = []): TitleIndex {
  const byId = new Map<string, string>();
  for (const { meetingCode, items } of itemsFiles) {
    const meetingYear = meetingCode.slice(0, 4);
    for (const item of items ?? []) {
      const title = item.title?.trim();
      const id = (item.itemId || `${meetingYear}.${item.itemNumber}`).trim().toUpperCase();
      if (title && splitTmmisItemId(id) && !byId.has(id)) byId.set(id, title);
    }
  }

  const byNumber: TitleIndex['byNumber'] = new Map();
  for (const { meetingCode, votes } of votesFiles) {
    const year = Number(meetingCode.slice(0, 4));
    if (!Number.isFinite(year)) continue;
    for (const vote of votes) {
      const itemNumber = vote.itemNumber?.trim().toUpperCase();
      const title = vote.itemTitle?.trim();
      if (!itemNumber || !title) continue;
      const entries = byNumber.get(itemNumber) ?? [];
      if (!entries.some(e => e.year === year)) entries.push({ year, title });
      byNumber.set(itemNumber, entries);
    }
  }

  return { byId, byNumber };
}

// Every {meetingCode}.json in a data directory, parsed. A missing directory or
// a malformed file only costs the titles in it.
function readDataDir<T>(dirName: string, pick: (raw: unknown) => T | null): Array<T & { meetingCode: string }> {
  const dir = join(process.cwd(), 'data', dirName);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const files: Array<T & { meetingCode: string }> = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    try {
      const picked = pick(JSON.parse(readFileSync(join(dir, name), 'utf-8')));
      if (picked) files.push({ ...picked, meetingCode: name.replace(/\.json$/, '') });
    } catch {
      // skip
    }
  }
  return files;
}

function loadIndex(): TitleIndex {
  if (_index) return _index;
  const votesFiles = readDataDir('votes', raw => {
    const votes: unknown = Array.isArray(raw) ? raw : (raw as { votes?: unknown })?.votes;
    return Array.isArray(votes) ? { votes: votes as VotesFile['votes'] } : null;
  });
  const itemsFiles = readDataDir('items', raw => {
    const items = (raw as { items?: unknown })?.items;
    return Array.isArray(items) ? { items: items as AgendaItemsFile['items'] } : null;
  });
  _index = buildTitleIndex(votesFiles, itemsFiles);
  return _index;
}

// The item's title, or null when no file covers it. An items file's exact ID
// wins. Otherwise the vote files are matched by item number: same year, then
// the following one (see byNumber), never further, since a matching item
// number four years away is from another term.
export function lookupTitle(itemId: string, index: TitleIndex = loadIndex()): string | null {
  const parts = splitTmmisItemId(itemId);
  if (!parts) return null;
  const exactId = index.byId.get(`${parts.year}.${parts.itemNumber}`);
  if (exactId) return exactId;
  const entries = index.byNumber.get(parts.itemNumber);
  if (!entries) return null;
  const exact = entries.find(e => e.year === parts.year);
  if (exact) return exact.title;
  const next = entries.find(e => e.year === parts.year + 1);
  return next?.title ?? null;
}
