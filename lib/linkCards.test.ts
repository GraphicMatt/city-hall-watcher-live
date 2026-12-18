import { describe, expect, it } from 'vitest';
import type { BlueskyPost } from './bluesky';
import { getLinkCards, parseTmmisItemId, MAX_TMMIS_CARDS } from './linkCards';
import { buildTitleIndex, lookupTitle } from './tmmisItems';

function post(text: string, extra: Partial<BlueskyPost> = {}, links: string[] = []): BlueskyPost {
  return {
    uri: 'at://did:plc:x/app.bsky.feed.post/abc',
    cid: 'c',
    author: { did: 'did:plc:x', handle: 'graphicmatt.com' },
    record: {
      text,
      facets: links.map((uri, i) => ({
        index: { byteStart: i, byteEnd: i + 1 },
        features: [{ $type: 'app.bsky.richtext.facet#link', uri }],
      })),
    },
    indexedAt: '2026-04-22T13:33:41.846Z',
    ...extra,
  };
}

function externalEmbed(external: { uri: string; title?: string; description?: string; thumb?: string }) {
  return { embed: { $type: 'app.bsky.embed.external#view', external } as BlueskyPost['embed'] };
}

describe('parseTmmisItemId', () => {
  it('reads current and pre-2020 agenda item URLs', () => {
    expect(parseTmmisItemId('https://secure.toronto.ca/council/agenda-item.do?item=2026.CC40.1')).toBe('2026.CC40.1');
    expect(parseTmmisItemId('http://app.toronto.ca/tmmis/viewAgendaItemHistory.do?item=2018.mm38.24')).toBe('2018.MM38.24');
  });

  it('ignores other City pages and malformed items', () => {
    expect(parseTmmisItemId('https://secure.toronto.ca/council/report.do?meeting=2026.CC41&type=minutes')).toBeNull();
    expect(parseTmmisItemId('https://secure.toronto.ca/council/agenda-item.do?item=../etc')).toBeNull();
    expect(parseTmmisItemId('https://example.com/council/agenda-item.do?item=2026.CC40.1')).toBeNull();
    expect(parseTmmisItemId('not a url')).toBeNull();
  });
});

describe('getLinkCards', () => {
  it('shows the link card Bluesky stored with the post', () => {
    const cards = getLinkCards(post('Column', externalEmbed({
      uri: 'https://www.thestar.com/opinion/port-lands.html',
      title: 'Port Lands overhaul',
      description: 'Council will be asked…',
      thumb: 'https://cdn.bsky.app/img/thumb',
    })));
    expect(cards).toEqual([{
      kind: 'external',
      uri: 'https://www.thestar.com/opinion/port-lands.html',
      title: 'Port Lands overhaul',
      description: 'Council will be asked…',
      thumb: 'https://cdn.bsky.app/img/thumb',
      domain: 'thestar.com',
    }]);
  });

  it('turns an untitled YouTube card into a YouTube card titled later', () => {
    const uri = 'https://www.youtube.com/watch?v=URDEDlmTVH8';
    expect(getLinkCards(post('Watch', externalEmbed({ uri, title: '', description: 'YouTube video' })))).toEqual([
      { kind: 'youtube', uri, videoId: 'URDEDlmTVH8' },
    ]);
    // Another site's link with a v= parameter isn't YouTube.
    expect(getLinkCards(post('x', externalEmbed({ uri: 'https://example.com/?v=URDEDlmTVH8', title: '' })))).toEqual([]);
  });

  it('drops stored cards with no title', () => {
    expect(getLinkCards(post('x', externalEmbed({ uri: 'https://www.cbc.ca/news/1', title: '' })))).toEqual([]);
  });

  it('replaces Bluesky’s agenda item card with a TMMIS card', () => {
    const url = 'https://secure.toronto.ca/council/agenda-item.do?item=2023.CC12.3';
    const cards = getLinkCards(post('Item', externalEmbed({ uri: url, title: 'Agenda Item History 2023.CC12.3' }), [url]));
    expect(cards).toEqual([{ kind: 'tmmis', uri: url, itemId: '2023.CC12.3' }]);
  });

  it('finds agenda items in links and bare text, once each, pointing old URLs at the current site', () => {
    const cards = getLinkCards(post(
      'See http://app.toronto.ca/tmmis/viewAgendaItemHistory.do?item=2018.MM38.24. Also again.',
      {},
      ['http://app.toronto.ca/tmmis/viewAgendaItemHistory.do?item=2018.MM38.24'],
    ));
    expect(cards).toEqual([{
      kind: 'tmmis',
      uri: 'https://secure.toronto.ca/council/agenda-item.do?item=2018.MM38.24',
      itemId: '2018.MM38.24',
    }]);
  });

  it('shows a stored card alongside agenda item links, and caps the agenda items', () => {
    const items = ['EX1.1', 'EX1.2', 'EX1.3', 'EX1.4'].map(
      n => `https://secure.toronto.ca/council/agenda-item.do?item=2026.${n}`,
    );
    const cards = getLinkCards(post('Items', externalEmbed({ uri: 'https://youtu.be/x', title: 'Council livestream' }), items));
    expect(cards[0]).toMatchObject({ kind: 'external', title: 'Council livestream' });
    expect(cards.filter(c => c.kind === 'tmmis')).toHaveLength(MAX_TMMIS_CARDS);
  });
});

describe('lookupTitle', () => {
  const index = buildTitleIndex(
    [
      { meetingCode: '2026.CC43', votes: [{ itemNumber: 'EX33.1', itemTitle: '701 Fleet Street' }] },
      // A January Council meeting taking up a December committee item.
      { meetingCode: '2023.CC1', votes: [{ itemNumber: 'IE2.5', itemTitle: 'Winter maintenance' }] },
      { meetingCode: '2019.CC5', votes: [{ itemNumber: 'PH1.1', itemTitle: 'Older term' }] },
      { meetingCode: '2026.CC42', votes: [{ itemNumber: 'PH31.10', itemTitle: 'Humber Bay Shores (from votes)' }] },
    ],
    [{
      meetingCode: '2026.CC42',
      items: [
        // Adopted without a recorded vote, so only the items file has it.
        { itemId: '2026.PH31.2', itemNumber: 'PH31.2', title: 'Zoning for Low-Carbon Technologies - Final Report' },
        { itemId: '2026.PH31.10', itemNumber: 'PH31.10', title: 'Humber Bay Shores (from agenda)' },
        // Considered at committee the previous December.
        { itemId: '2025.EX20.1', itemNumber: 'EX20.1', title: 'Carried over' },
        // No link on the page to give its exact ID.
        { itemNumber: 'MM42.1', title: 'A late motion' },
      ],
    }],
  );

  it('uses the items file, including items with no recorded vote', () => {
    expect(lookupTitle('2026.PH31.2', index)).toBe('Zoning for Low-Carbon Technologies - Final Report');
    expect(lookupTitle('2026.PH31.10', index)).toBe('Humber Bay Shores (from agenda)');
    expect(lookupTitle('2025.EX20.1', index)).toBe('Carried over');
    expect(lookupTitle('2026.MM42.1', index)).toBe('A late motion');
  });

  it('matches the item in the same year', () => {
    expect(lookupTitle('2026.EX33.1', index)).toBe('701 Fleet Street');
    expect(lookupTitle('2026.ex33.1', index)).toBe('701 Fleet Street');
  });

  it('matches an item Council took up the following year', () => {
    expect(lookupTitle('2022.IE2.5', index)).toBe('Winter maintenance');
  });

  it('does not match the same item number from another term', () => {
    expect(lookupTitle('2023.PH1.1', index)).toBeNull();
    expect(lookupTitle('2026.EX99.9', index)).toBeNull();
  });
});
