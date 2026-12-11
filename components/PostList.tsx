'use client';

import { useRef, useEffect, useMemo } from 'react';
import type { BlueskyPost, SessionBreak, VideoSegment } from '@/lib/bluesky';
import { detectBreak } from '@/lib/bluesky';
import PostCard from './PostCard';
import UnreadBanner from './UnreadBanner';
import { observeLivePostStarts } from '@/lib/postVisibility';

export type SortOrder = 'newest' | 'oldest' | 'most-liked' | 'most-reposted';

interface PostListProps {
  posts: BlueskyPost[];
  newUris: Set<string>;
  order: SortOrder;
  slug?: string;
  videoSegments?: VideoSegment[];
  unreadSince?: string | null;
  onMarkRead?: () => void;
  onPostSeen?: (indexedAt: string) => void;
  liveReadTracking?: boolean;
  fadedThrough?: string | null;
}

export default function PostList({
  posts,
  newUris,
  order,
  slug,
  videoSegments,
  unreadSince,
  onMarkRead,
  onPostSeen,
  liveReadTracking = false,
  fadedThrough,
}: PostListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  // Keep the callback in a ref so the observer never goes stale
  const onPostSeenRef = useRef(onPostSeen);
  useEffect(() => { onPostSeenRef.current = onPostSeen; }, [onPostSeen]);

  const sorted = useMemo(() => {
    const arr = [...posts];
    if (order === 'oldest') return arr.sort((a, b) => a.indexedAt.localeCompare(b.indexedAt));
    if (order === 'most-liked') return arr.sort((a, b) => (b.likeCount ?? 0) - (a.likeCount ?? 0));
    if (order === 'most-reposted') return arr.sort((a, b) => (b.repostCount ?? 0) - (a.repostCount ?? 0));
    return arr.sort((a, b) => b.indexedAt.localeCompare(a.indexedAt)); // newest
  }, [posts, order]);
  const unreadPosts = unreadSince ? sorted.filter(post => post.indexedAt > unreadSince) : [];
  const firstUnreadUri = unreadPosts[0]?.uri;
  const postOrderKey = sorted.map(post => post.uri).join('\n');

  // Lunch/day break markers — only meaningful when adjacent posts in the
  // displayed order are also adjacent in time (chronological orders only).
  // Lunch breaks are capped to one per day — a long afternoon gap shouldn't
  // also be flagged as a second lunch.
  const breakMarkers = useMemo(() => {
    const markers = new Map<string, SessionBreak>();
    if (order !== 'oldest' && order !== 'newest') return markers;
    const chronological = order === 'oldest' ? sorted : [...sorted].reverse();
    const lunchDaysUsed = new Set<string>();
    for (let i = 1; i < chronological.length; i++) {
      const a = chronological[i - 1]!;
      const b = chronological[i]!;
      const breakType = detectBreak(a.indexedAt, b.indexedAt);
      if (!breakType) continue;
      if (breakType === 'lunch') {
        const dayKey = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone: 'America/Toronto' }).format(new Date(b.indexedAt));
        if (lunchDaysUsed.has(dayKey)) continue;
        lunchDaysUsed.add(dayKey);
      }
      // The divider renders above the second post in the displayed pair.
      markers.set(order === 'oldest' ? b.uri : a.uri, breakType);
    }
    return markers;
  }, [sorted, order]);

  // Observe every post wrapper; fire onPostSeen when it enters the viewport.
  useEffect(() => {
    if (!listRef.current || !onPostSeenRef.current) return;
    if (liveReadTracking) {
      return observeLivePostStarts(listRef.current, timestamp => onPostSeenRef.current?.(timestamp));
    }
    const observer = new IntersectionObserver(
      entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const ts = (entry.target as HTMLElement).dataset.indexedAt;
            if (ts) onPostSeenRef.current?.(ts);
          }
        });
      },
      { threshold: 0.5 },
    );
    listRef.current.querySelectorAll('[data-indexed-at]').forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [postOrderKey, liveReadTracking]);

  if (!posts.length) {
    return (
      <div className="text-center py-12 text-sm text-[#999] dark:text-[#555]">
        No posts yet — replies will appear here as you add them.
      </div>
    );
  }

  return (
    <div ref={listRef} className="flex flex-col gap-3">
      {onMarkRead && (
        <UnreadBanner count={unreadPosts.length} targetUri={firstUnreadUri} onMarkRead={onMarkRead} />
      )}
      {sorted.map(post => {
        const showDivider = order === 'oldest' && firstUnreadUri === post.uri;
        const breakType = breakMarkers.get(post.uri);
        return (
          <div key={post.uri} id={`post-${post.uri.split('/').pop()}`} data-indexed-at={post.indexedAt} data-post-uri={post.uri} className={liveReadTracking ? 'scroll-mt-24' : 'scroll-mt-16'}>
            {breakType && (
              <div className="flex items-center gap-3 py-2">
                <div className="flex-1 h-px bg-border" />
                <span className="text-[11px] font-medium text-chw-tertiary tracking-wide uppercase">
                  {breakType === 'lunch' ? 'Lunch Break' : 'Day Break'}
                </span>
                <div className="flex-1 h-px bg-border" />
              </div>
            )}
            {showDivider && (
              <div data-unread-marker className="flex items-center gap-3 py-2">
                <div className="flex-1 h-px bg-[#1a6bbf]/25 dark:bg-[#5a9fd4]/25" />
                <span className="text-[11px] font-medium text-[#1a6bbf] dark:text-[#5a9fd4] tracking-wide uppercase">
                  New
                </span>
                <div className="flex-1 h-px bg-[#1a6bbf]/25 dark:bg-[#5a9fd4]/25" />
              </div>
            )}
            <PostCard
              post={post}
              isNew={newUris.has(post.uri) && !(fadedThrough && post.indexedAt <= fadedThrough)}
              isRead={!!fadedThrough && post.indexedAt <= fadedThrough}
              slug={slug}
              videoSegments={videoSegments}
            />
          </div>
        );
      })}
    </div>
  );
}
