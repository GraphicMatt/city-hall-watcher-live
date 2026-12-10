'use client';

import { useEffect, useRef, useState } from 'react';
import { scrollToPost } from '@/lib/scroll';

interface UnreadBannerProps {
  count: number;
  targetUri?: string;
  onMarkRead: () => void;
}

export default function UnreadBanner({ count, targetUri, onMarkRead }: UnreadBannerProps) {
  const [markedRead, setMarkedRead] = useState(false);
  const stopScroll = useRef<(() => void) | undefined>(undefined);

  useEffect(() => () => stopScroll.current?.(), [targetUri]);

  if (!targetUri && !markedRead) return null;

  function handleJump(uri: string) {
    stopScroll.current?.();
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const header = document.querySelector('header');
    stopScroll.current = scrollToPost(uri, {
      block: 'start',
      behavior: reduceMotion ? 'auto' : 'smooth',
      topOffset: (header?.offsetHeight ?? 0) + 16,
    });
  }

  return (
    <div className="flex items-center gap-2 rounded-xl border border-border bg-bg-pale-blue p-2 text-sm font-semibold">
      {targetUri ? (
        <>
          <button
            type="button"
            className="min-h-[44px] flex-1 cursor-pointer rounded-lg bg-brand-blue px-3 py-2 text-white hover:bg-deep-blue"
            onClick={() => handleJump(targetUri)}
          >
            Jump to {count} new {count === 1 ? 'post' : 'posts'}
          </button>
          <button
            type="button"
            className="min-h-[44px] shrink-0 cursor-pointer rounded-lg border border-card-border bg-card px-3 py-2 text-chw-text hover:bg-bg-secondary"
            onClick={() => {
              stopScroll.current?.();
              onMarkRead();
              setMarkedRead(true);
            }}
          >
            Mark read
          </button>
        </>
      ) : (
        <div role="status" aria-label="Read status" className="flex min-h-[44px] items-center px-3 text-chw-text">
          All posts read
        </div>
      )}
    </div>
  );
}
