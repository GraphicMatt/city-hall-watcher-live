'use client';

import { useEffect, useState } from 'react';
import { MAX_TMMIS_IDS_PER_REQUEST } from './linkCards';

// Fetches agenda item titles from /api/tmmis-items. Every card on a page asks
// for its title during the same render pass; those asks are collected and sent
// as one request (or a few, for very long threads), and answers are kept for
// the rest of the visit, so a live thread's new posts only fetch new items.

type Title = string | null;
type Listener = () => void;

const titles = new Map<string, Title>();
const inFlight = new Set<string>();
const queued = new Set<string>();
const listeners = new Set<Listener>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function notify() {
  for (const listener of listeners) listener();
}

async function fetchBatch(ids: string[]) {
  try {
    const res = await fetch(`/api/tmmis-items?ids=${ids.map(encodeURIComponent).join(',')}`);
    const body = res.ok ? ((await res.json()) as { items?: Record<string, Title> }) : null;
    for (const id of ids) titles.set(id, body?.items?.[id] ?? null);
  } catch {
    // Offline or a failed deploy: the cards keep their item-number fallback.
    for (const id of ids) titles.set(id, null);
  } finally {
    for (const id of ids) inFlight.delete(id);
    notify();
  }
}

function flush() {
  flushTimer = null;
  const ids = [...queued];
  queued.clear();
  for (let i = 0; i < ids.length; i += MAX_TMMIS_IDS_PER_REQUEST) {
    void fetchBatch(ids.slice(i, i + MAX_TMMIS_IDS_PER_REQUEST));
  }
}

function request(id: string) {
  if (titles.has(id) || inFlight.has(id) || queued.has(id)) return;
  queued.add(id);
  inFlight.add(id);
  flushTimer ??= setTimeout(flush, 0);
}

// The item's title once known; undefined while loading, null if there is none.
export function useTmmisTitle(itemId: string): Title | undefined {
  const [, rerender] = useState(0);
  useEffect(() => {
    const listener = () => rerender(n => n + 1);
    listeners.add(listener);
    request(itemId);
    return () => {
      listeners.delete(listener);
    };
  }, [itemId]);
  return titles.get(itemId);
}

// Test hook: forget everything fetched so far.
export function resetTmmisTitlesForTest() {
  titles.clear();
  inFlight.clear();
  queued.clear();
  listeners.clear();
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
}
