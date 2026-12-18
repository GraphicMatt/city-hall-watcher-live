import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import LinkCards from './LinkCards';
import { resetTmmisTitlesForTest } from '@/lib/tmmisTitles';
import { resetYoutubeTitlesForTest } from '@/lib/youtubeTitles';

afterEach(() => {
  resetTmmisTitlesForTest();
  resetYoutubeTitlesForTest();
});

function tmmis(itemId: string) {
  return { kind: 'tmmis' as const, itemId, uri: `https://secure.toronto.ca/council/agenda-item.do?item=${itemId}` };
}

describe('LinkCards', () => {
  it('fetches every agenda item title on the page in one request', async () => {
    const fetchMock = vi.fn(async () => Response.json({
      items: { '2026.EX33.1': '701 Fleet Street - Lease', '2026.CC40.1': null },
    }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <>
        <LinkCards cards={[tmmis('2026.EX33.1')]} />
        <LinkCards cards={[tmmis('2026.CC40.1')]} />
      </>,
    );

    expect(await screen.findByText('701 Fleet Street - Lease')).toBeTruthy();
    expect(screen.getByText('View this item on the City’s meeting site')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/tmmis-items?ids=2026.EX33.1,2026.CC40.1');
  });

  it('falls back to the item link when the lookup fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    render(<LinkCards cards={[tmmis('2026.EX33.1')]} />);
    await waitFor(() => expect(screen.getByText('View this item on the City’s meeting site')).toBeTruthy());
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      'https://secure.toronto.ca/council/agenda-item.do?item=2026.EX33.1',
    );
  });

  it('titles an untitled YouTube card from oEmbed, with the video’s thumbnail', async () => {
    const fetchMock = vi.fn(async () => Response.json({ title: 'City Council - December 9, 2026' }));
    vi.stubGlobal('fetch', fetchMock);
    render(<LinkCards cards={[{ kind: 'youtube', uri: 'https://www.youtube.com/watch?v=URDEDlmTVH8', videoId: 'URDEDlmTVH8' }]} />);
    expect(await screen.findByText('City Council - December 9, 2026')).toBeTruthy();
    expect(document.querySelector('img')?.getAttribute('src')).toBe('https://i.ytimg.com/vi/URDEDlmTVH8/hqdefault.jpg');
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('youtube.com/oembed');
  });

  it('falls back to “Watch on YouTube” when oEmbed has no title', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Not Found', { status: 404 })));
    render(<LinkCards cards={[{ kind: 'youtube', uri: 'https://youtu.be/URDEDlmTVH8', videoId: 'URDEDlmTVH8' }]} />);
    expect(await screen.findByText('Watch on YouTube')).toBeTruthy();
  });

  it('renders a stored Bluesky card with its thumbnail', () => {
    render(<LinkCards cards={[{
      kind: 'external', uri: 'https://www.thestar.com/a', title: 'Port Lands', description: 'Council will…',
      thumb: 'https://cdn.bsky.app/img/t', domain: 'thestar.com',
    }]} />);
    expect(screen.getByRole('link').textContent).toContain('Port Lands');
    expect(document.querySelector('img')?.getAttribute('src')).toBe('https://cdn.bsky.app/img/t');
  });
});
