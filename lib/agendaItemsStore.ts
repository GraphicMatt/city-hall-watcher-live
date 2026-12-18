import { getStoredHash, getStoredHashField, setStoredHashField, deleteStoredHashField } from './kv';
import type { AgendaItem, AgendaItemsRecord, ReportType } from './agendaItems';
import { mergeItems, reportUrl } from './agendaItems';

// Agenda items collected from the admin, one hash field per meeting. They
// complement the committed data/items files: a meeting can be covered here the
// morning it happens, with no deploy.
const KEY = 'agenda-items';

export async function listAgendaItemRecords(): Promise<AgendaItemsRecord[]> {
  const all = await getStoredHash<AgendaItemsRecord>(KEY);
  return Object.values(all).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveAgendaItems(
  meetingCode: string,
  source: AgendaItemsRecord['sources'][number],
  items: AgendaItem[],
): Promise<{ record: AgendaItemsRecord; added: number }> {
  const existing = await getStoredHashField<AgendaItemsRecord>(KEY, meetingCode);
  const merged = mergeItems(existing?.items ?? [], items, meetingCode);
  const record: AgendaItemsRecord = {
    meetingCode,
    sources: [...new Set([...(existing?.sources ?? []), source])].sort(),
    updatedAt: new Date().toISOString(),
    items: merged,
  };
  await setStoredHashField(KEY, meetingCode, record);
  return { record, added: merged.length - (existing?.items.length ?? 0) };
}

export async function deleteAgendaItems(meetingCode: string): Promise<void> {
  await deleteStoredHashField(KEY, meetingCode);
}

// TMMIS turns away requests that don't look like a browser. A plain fetch
// with a browser's headers gets through from a home connection; whether it
// does from a data centre is up to the City's bot filtering, so callers fall
// back to pasted page text when this fails.
export async function fetchReport(meetingCode: string, type: ReportType): Promise<{ ok: boolean; status: number; html: string }> {
  const res = await fetch(reportUrl(meetingCode, type), {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-CA,en;q=0.9',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
      'Upgrade-Insecure-Requests': '1',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(25_000),
  });
  return { ok: res.ok, status: res.status, html: res.ok ? decodePage(await res.arrayBuffer()) : '' };
}

// TMMIS pages are Windows-1252 without saying so, so a plain UTF-8 read turns
// curly apostrophes into "�". Read as UTF-8 only when the bytes are valid UTF-8.
export function decodePage(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Node's 'windows-1252' decoder is Latin-1, which leaves 0x80–0x9F as
    // control characters; those are where Windows-1252 keeps its curly
    // quotes and dashes.
    return new TextDecoder('latin1').decode(bytes)
      .replace(/[\u0080-\u009f]/g, c => CP1252_HIGH[c.charCodeAt(0) - 0x80] ?? c);
  }
}

const CP1252_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
