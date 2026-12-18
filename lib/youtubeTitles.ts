'use client';

import { useEffect, useState } from 'react';

// Titles for YouTube cards Bluesky saved without one, from YouTube's public
// oEmbed endpoint (no key; it allows cross-origin requests). Kept for the rest
// of the visit, so a video linked twice is asked about once.

type Title = string | null;

const titles = new Map<string, Title>();
const pending = new Map<string, Promise<void>>();

function load(videoId: string): Promise<void> {
  const existing = pending.get(videoId);
  if (existing) return existing;
  const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`;
  const promise = fetch(url)
    .then(res => (res.ok ? res.json() : null))
    .then((body: { title?: unknown } | null) => {
      titles.set(videoId, typeof body?.title === 'string' && body.title.trim() ? body.title.trim() : null);
    })
    .catch(() => {
      // Private or removed videos answer 401/404; offline readers throw.
      titles.set(videoId, null);
    });
  pending.set(videoId, promise);
  return promise;
}

// The video's title once known; undefined while loading, null if there is none.
export function useYoutubeTitle(videoId: string): Title | undefined {
  const [, rerender] = useState(0);
  useEffect(() => {
    if (titles.has(videoId)) return;
    let cancelled = false;
    void load(videoId).then(() => {
      if (!cancelled) rerender(n => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [videoId]);
  return titles.get(videoId);
}

// Test hook: forget everything fetched so far.
export function resetYoutubeTitlesForTest() {
  titles.clear();
  pending.clear();
}
