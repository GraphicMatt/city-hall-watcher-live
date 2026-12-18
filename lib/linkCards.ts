import type { BlueskyPost, BlueskyFacetLink } from './bluesky';
import { extractYoutubeVideoId } from './bluesky';

// Card-style previews for links in a post:
//   - `external`: the link card Bluesky's composer already attached to the
//     post (app.bsky.embed.external), with its title, description and thumb.
//   - `youtube`: a YouTube card Bluesky saved without a title, which happens
//     when YouTube turns Bluesky's card fetcher away (often for livestreams).
//     The thumbnail URL follows from the video ID; the title comes from
//     YouTube's oEmbed endpoint, in the reader's browser.
//   - `tmmis`: a City of Toronto agenda item, titled by /api/tmmis-items.
//     Bluesky's own cards for these are blank or just "Agenda Item History
//     2026.CC40.1", and TMMIS refuses most automated requests.

export interface ExternalLinkCard {
  kind: 'external';
  uri: string;
  title: string;
  description: string;
  thumb?: string;
  domain: string;
}

export interface TmmisLinkCard {
  kind: 'tmmis';
  uri: string;
  itemId: string; // e.g. "2026.CC40.1"
}

export interface YoutubeLinkCard {
  kind: 'youtube';
  uri: string;
  videoId: string;
}

export type LinkCard = ExternalLinkCard | YoutubeLinkCard | TmmisLinkCard;

export function youtubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}

// Posts rarely link more than one or two agenda items; past that the cards
// would crowd out the post itself.
export const MAX_TMMIS_CARDS = 3;

// The title lookup route takes at most this many IDs; the client batches a
// page's agenda item links into requests of this size.
export const MAX_TMMIS_IDS_PER_REQUEST = 50;

// "2026.CC40.1", "2018.MM38.24", "2023.PH7.9a". The letter suffix covers the
// occasional split item.
const TMMIS_ITEM_RE = /^(\d{4})\.([A-Z]{1,4}\d{1,3}\.\d{1,3}[A-Z]?)$/i;

export function isValidTmmisItemId(id: string): boolean {
  return TMMIS_ITEM_RE.test(id);
}

// Splits "2026.CC40.1" into its year and its term-unique item number.
export function splitTmmisItemId(id: string): { year: number; itemNumber: string } | null {
  const m = TMMIS_ITEM_RE.exec(id);
  if (!m) return null;
  return { year: Number(m[1]), itemNumber: m[2]!.toUpperCase() };
}

// Agenda item ID from a TMMIS URL, in either the current form
// (secure.toronto.ca/council/agenda-item.do?item=…) or the pre-2020 one
// (app.toronto.ca/tmmis/viewAgendaItemHistory.do?item=…).
export function parseTmmisItemId(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const path = u.pathname.toLowerCase();
  const isItemPage =
    (host === 'secure.toronto.ca' && path === '/council/agenda-item.do') ||
    (host === 'app.toronto.ca' && path === '/tmmis/viewagendaitemhistory.do');
  if (!isItemPage) return null;
  const item = u.searchParams.get('item')?.trim();
  const parts = item ? splitTmmisItemId(item) : null;
  return parts ? `${parts.year}.${parts.itemNumber}` : null;
}

export function tmmisItemUrl(itemId: string): string {
  return `https://secure.toronto.ca/council/agenda-item.do?item=${encodeURIComponent(itemId)}`;
}

interface ExternalEmbedView {
  $type: 'app.bsky.embed.external#view';
  external: { uri: string; title?: string; description?: string; thumb?: string };
}

function getExternalEmbed(post: BlueskyPost): ExternalEmbedView['external'] | null {
  const embed = post.embed as Partial<ExternalEmbedView> | undefined;
  if (embed?.$type !== 'app.bsky.embed.external#view' || !embed.external?.uri) return null;
  return embed.external;
}

const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"]+/g;

// Every link the post makes, in reading order: resolved facet URIs first (the
// visible text may be truncated, "secure.toronto.ca/council/ag..."), then any
// bare URLs in the text, then the embed's own link.
function postLinks(post: BlueskyPost): string[] {
  const links: string[] = [];
  for (const facet of post.record?.facets ?? []) {
    for (const feature of facet.features ?? []) {
      if (feature.$type === 'app.bsky.richtext.facet#link') {
        const uri = (feature as BlueskyFacetLink).uri;
        if (uri) links.push(uri);
      }
    }
  }
  for (const m of (post.record?.text ?? '').matchAll(URL_IN_TEXT_RE)) {
    // Trailing punctuation belongs to the sentence, not the URL.
    links.push(m[0].replace(/[).,;:!?'’]+$/, ''));
  }
  const embedUri = getExternalEmbed(post)?.uri;
  if (embedUri) links.push(embedUri);
  return links;
}

function domainOf(uri: string): string {
  try {
    return new URL(uri).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function getLinkCards(post: BlueskyPost): LinkCard[] {
  const cards: LinkCard[] = [];

  const external = getExternalEmbed(post);
  // Bluesky's card for an agenda item is replaced by our own TMMIS card below,
  // and a card with no title (the fetcher was blocked) would only repeat the URL.
  const youtubeId = external && !external.title?.trim() && /(^|\.)(youtube\.com|youtu\.be)$/.test(domainOf(external.uri))
    ? extractYoutubeVideoId(external.uri)
    : null;
  if (external && youtubeId) {
    cards.push({ kind: 'youtube', uri: external.uri, videoId: youtubeId });
  } else if (external && !parseTmmisItemId(external.uri) && external.title?.trim()) {
    cards.push({
      kind: 'external',
      uri: external.uri,
      title: external.title.trim(),
      description: external.description?.trim() ?? '',
      ...(external.thumb ? { thumb: external.thumb } : {}),
      domain: domainOf(external.uri),
    });
  }

  const seen = new Set<string>();
  for (const uri of postLinks(post)) {
    const itemId = parseTmmisItemId(uri);
    if (!itemId || seen.has(itemId)) continue;
    seen.add(itemId);
    // Old app.toronto.ca/tmmis links are pointed at the current item page.
    cards.push({ kind: 'tmmis', uri: tmmisItemUrl(itemId), itemId });
    if (seen.size >= MAX_TMMIS_CARDS) break;
  }

  return cards;
}
