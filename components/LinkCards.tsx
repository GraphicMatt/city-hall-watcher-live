'use client';

import type { ExternalLinkCard, LinkCard, TmmisLinkCard, YoutubeLinkCard } from '@/lib/linkCards';
import { youtubeThumbnailUrl } from '@/lib/linkCards';
import { useTmmisTitle } from '@/lib/tmmisTitles';
import { useYoutubeTitle } from '@/lib/youtubeTitles';

const CARD_CLASSNAME =
  'flex gap-3 border border-border rounded-lg p-2.5 hover:border-chw-secondary transition-colors bg-bg-secondary';
const EYEBROW_CLASSNAME = 'text-[11px] leading-4 text-chw-tertiary truncate';
const TITLE_CLASSNAME = 'text-sm leading-5 font-medium text-chw-text line-clamp-2 break-words';

function ExternalCard({ card }: { card: ExternalLinkCard }) {
  return (
    <a href={card.uri} target="_blank" rel="noopener noreferrer" className={CARD_CLASSNAME}>
      {card.thumb && (
        // Fixed size, so nothing moves while the thumbnail loads.
        <span className="shrink-0 w-[72px] h-[72px] rounded-md overflow-hidden bg-paper">
          <img src={card.thumb} alt="" loading="lazy" className="block w-full h-full object-cover" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={`block ${EYEBROW_CLASSNAME}`}>{card.domain}</span>
        <span className={`block ${TITLE_CLASSNAME}`}>{card.title}</span>
        {card.description && card.description !== card.title && (
          <span className="block text-xs leading-[1.45] text-chw-secondary line-clamp-2 break-words mt-0.5">
            {card.description}
          </span>
        )}
      </span>
    </a>
  );
}

function YoutubeCard({ card }: { card: YoutubeLinkCard }) {
  const title = useYoutubeTitle(card.videoId);
  return (
    <a href={card.uri} target="_blank" rel="noopener noreferrer" className={CARD_CLASSNAME}>
      <span className="shrink-0 w-[72px] h-[72px] rounded-md overflow-hidden bg-paper">
        <img src={youtubeThumbnailUrl(card.videoId)} alt="" loading="lazy" className="block w-full h-full object-cover" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block ${EYEBROW_CLASSNAME}`}>youtube.com</span>
        {/* Height reserved for the title, as on agenda item cards. */}
        <span className={`block min-h-10 ${TITLE_CLASSNAME}`}>
          {title === null ? (
            <span className="font-normal text-chw-secondary">Watch on YouTube</span>
          ) : title}
        </span>
      </span>
    </a>
  );
}

function TmmisCard({ card }: { card: TmmisLinkCard }) {
  const title = useTmmisTitle(card.itemId);
  return (
    <a href={card.uri} target="_blank" rel="noopener noreferrer" className={CARD_CLASSNAME}>
      <span
        aria-hidden="true"
        className="shrink-0 w-14 h-14 rounded-md bg-bg-pale-blue text-[var(--pale-blue-text)] flex items-center justify-center"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
          <path d="M9 13h6M9 17h6" />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block ${EYEBROW_CLASSNAME}`}>
          City of Toronto · Agenda item {card.itemId}
        </span>
        {/* Two lines reserved whether or not the title has arrived, so the
            card doesn't change height under the reader when it does. */}
        <span className={`block min-h-10 ${TITLE_CLASSNAME}`}>
          {title === null ? (
            <span className="font-normal text-chw-secondary">View this item on the City’s meeting site</span>
          ) : title}
        </span>
      </span>
    </a>
  );
}

export default function LinkCards({ cards }: { cards: LinkCard[] }) {
  if (cards.length === 0) return null;
  return (
    <div className="mt-3 flex flex-col gap-2">
      {cards.map(card => {
        switch (card.kind) {
          case 'tmmis': return <TmmisCard key={`tmmis-${card.itemId}`} card={card} />;
          case 'youtube': return <YoutubeCard key={`yt-${card.videoId}`} card={card} />;
          default: return <ExternalCard key={`ext-${card.uri}`} card={card} />;
        }
      })}
    </div>
  );
}
