import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import LivePoller from './LivePoller';
import ArchiveViewer from './ArchiveViewer';
import PostList from './PostList';
import { fetchThreadPosts } from '@/lib/bluesky';
import type { BlueskyPost } from '@/lib/bluesky';
import { getLastRead, setLastRead } from '@/lib/lastRead';
import { beginLiveVisit } from '@/lib/liveVisit';
import { intersect, TestIntersectionObserver } from '../tests/browser';

vi.mock('@/lib/bluesky', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/bluesky')>(), fetchThreadPosts: vi.fn(),
}));
vi.mock('./SiteHeader', () => ({ default: () => <header>City Hall Watcher</header> }));

const rootUri = 'at://did:plc:author/app.bsky.feed.post/meeting';
function post(id: number): BlueskyPost {
  return {
    uri: `at://did:plc:author/app.bsky.feed.post/post${id}`, cid: `cid${id}`,
    author: { did: 'did:plc:author', handle: 'author' },
    likeCount: id, repostCount: 4 - id,
    record: { text: `Coverage update ${id}` }, indexedAt: `2026-11-15T10:0${id}:00.000Z`,
  };
}
const posts = [post(1), post(2), post(3)];
const card = (id: number) => screen.getByText(`Coverage update ${id}`).closest('.post-card')!;
const marker = (id: number) => card(id).querySelector<HTMLElement>('[data-post-start]')!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(fetchThreadPosts).mockReset().mockResolvedValue(posts);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'live', rootUri }))));
});

async function open(root = rootUri, strict = false) {
  const element = <LivePoller key={root} rootUri={root} authorDid="did:plc:author" />;
  const view = render(strict ? <StrictMode>{element}</StrictMode> : element);
  await act(async () => {});
  return view;
}

function openArchive() {
  return render(<ArchiveViewer posts={posts} label="Council" postCount={posts.length} slug="archive" />);
}

function expectSort(order: string, postIds: number[]) {
  expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe(order);
  expect(Array.from(document.querySelectorAll('[data-post-uri]'), post => post.id)).toEqual(
    postIds.map(id => `post-post${id}`),
  );
}

it('remembers both chronological sorts across live thread visits', async () => {
  const live = await open();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'oldest' } });
  expectSort('oldest', [1, 2, 3]);
  live.unmount();

  const reloadedLive = await open();
  expectSort('oldest', [1, 2, 3]);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'newest' } });
  reloadedLive.unmount();

  await open();
  expectSort('newest', [3, 2, 1]);
  expect(localStorage.getItem('chw-post-sort')).toBe('newest');
});

it.each([
  { order: 'most-liked', postIds: [3, 2, 1] },
  { order: 'most-reposted', postIds: [1, 2, 3] },
])('keeps $order local to the current live thread visit', async ({ order, postIds }) => {
  localStorage.setItem('chw-post-sort', 'oldest');
  const live = await open();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: order } });
  expectSort(order, postIds);
  expect(localStorage.getItem('chw-post-sort')).toBe('oldest');
  live.unmount();

  await open();
  expectSort('oldest', [1, 2, 3]);
});

it('opens archives oldest first and keeps archive selections local', () => {
  localStorage.setItem('chw-post-sort', 'newest');
  const archive = openArchive();
  expectSort('oldest', [1, 2, 3]);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'most-liked' } });
  expectSort('most-liked', [3, 2, 1]);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'oldest' } });
  expect(localStorage.getItem('chw-post-sort')).toBe('newest');
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'newest' } });
  expectSort('newest', [3, 2, 1]);
  archive.unmount();

  openArchive();
  expectSort('oldest', [1, 2, 3]);
});

it.each([null, 'invalid', 'most-liked', 'most-reposted'])('uses the live default with saved sort %s', async saved => {
  if (saved !== null) localStorage.setItem('chw-post-sort', saved);
  await open();
  expectSort('newest', [3, 2, 1]);
});

it('still lets readers change the live sort when storage is unavailable', async () => {
  const unavailable = () => { throw new DOMException('Storage disabled', 'SecurityError'); };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(unavailable);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(unavailable);

  await open();
  expectSort('newest', [3, 2, 1]);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'oldest' } });
  expectSort('oldest', [1, 2, 3]);
});

it('reads the latest saved sort when going back to a cached live thread', async () => {
  await open();
  expectSort('newest', [3, 2, 1]);
  localStorage.setItem('chw-post-sort', 'oldest');
  fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
  expectSort('oldest', [1, 2, 3]);
});

it('does not fade, auto-scroll or mark fetched posts read on a first visit', async () => {
  await open();
  expect(document.querySelectorAll('.post-card-read')).toHaveLength(0);
  expect(getLastRead(rootUri)).toBeNull();
  expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
});

it('saves a post only after three seconds and freezes the current visit’s appearance', async () => {
  await open();
  act(() => { intersect(marker(2)); vi.advanceTimersByTime(2999); });
  expect(getLastRead(rootUri)).toBeNull();
  act(() => { vi.advanceTimersByTime(1); });
  expect(getLastRead(rootUri)).toBe(post(2).indexedAt);
  expect(document.querySelectorAll('.post-card-read')).toHaveLength(0);
  act(() => { intersect(marker(1)); vi.advanceTimersByTime(3000); });
  expect(getLastRead(rootUri)).toBe(post(2).indexedAt);
});

it('fades through the saved cutoff and scrolls to the newest post on return', async () => {
  const first = await open();
  act(() => { intersect(marker(2)); vi.advanceTimersByTime(3000); });
  first.unmount();
  await open();
  expect(card(1).classList.contains('post-card-read')).toBe(true);
  expect(card(2).classList.contains('post-card-read')).toBe(true);
  expect(card(3).classList.contains('post-card-read')).toBe(false);
  expect(vi.mocked(Element.prototype.scrollIntoView).mock.instances[0]).toBe(document.getElementById('post-post3'));
  expect(screen.getByRole('button', { name: /1 new post/ })).toBeTruthy();
});

it('returns to the latest post even if no post qualified during the previous visit', async () => {
  const first = await open();
  first.unmount();
  await open();
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce();
  expect(document.querySelectorAll('.post-card-read')).toHaveLength(0);
});

it('marks every currently loaded post read immediately on explicit Mark read', async () => {
  setLastRead(rootUri, post(1).indexedAt);
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Mark read' }));
  expect(getLastRead(rootUri)).toBe(post(3).indexedAt);
  expect(document.querySelectorAll('.post-card-read')).toHaveLength(3);
  expect(screen.queryByRole('button', { name: 'Mark read' })).toBeNull();
});

it.each(['live', 'archive'])('jumps to the first displayed unread post on the %s feed', async (feed) => {
  const readKey = feed === 'live' ? rootUri : 'meeting-archive';
  setLastRead(readKey, post(1).indexedAt);
  if (feed === 'live') {
    await open();
  } else {
    render(<ArchiveViewer posts={posts} label="Meeting" postCount={posts.length} slug={readKey} />);
  }

  const sort = screen.getByRole('combobox');
  const scroll = vi.mocked(Element.prototype.scrollIntoView);
  for (const [order, id, markerSelector] of [
    ['newest', 3, null],
    ['oldest', 2, '[data-unread-marker]'],
    ['most-liked', 3, null],
    ['most-reposted', 2, null],
  ] as const) {
    fireEvent.change(sort, { target: { value: order } });
    scroll.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Jump to 2 new posts' }));
    const wrapper = document.getElementById(`post-post${id}`)!;
    const target = markerSelector ? wrapper.querySelector(markerSelector) : wrapper;
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ behavior: 'smooth', block: 'start' });
    expect(scroll.mock.instances[0]).toBe(target);
  }

  scroll.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Mark read' }));
  expect(scroll).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /new posts/ })).toBeNull();
  expect(screen.getByRole('status', { name: 'Read status' }).textContent).toBe('All posts read');
  expect(getLastRead(readKey)).toBe(post(3).indexedAt);
});

it('does not move the reader or fade new posts when later polls add posts', async () => {
  setLastRead(rootUri, post(1).indexedAt);
  await open();
  vi.mocked(Element.prototype.scrollIntoView).mockClear();
  vi.mocked(fetchThreadPosts).mockResolvedValue([...posts, post(4)]);
  await act(async () => { vi.advanceTimersByTime(45_000); });
  expect(card(4).classList.contains('post-card-read')).toBe(false);
  expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  expect(card(1).classList.contains('post-card-read')).toBe(true);
});

it('preserves manual scrolling that starts before the first fetch finishes', async () => {
  setLastRead(rootUri, post(1).indexedAt);
  let finish!: (value: BlueskyPost[]) => void;
  vi.mocked(fetchThreadPosts).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  render(<LivePoller rootUri={rootUri} authorDid="did:plc:author" />);
  fireEvent.wheel(window);
  await act(async () => { finish(posts); });
  expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
});

it('gives a direct post link priority over the newest post', async () => {
  setLastRead(rootUri, post(1).indexedAt);
  history.replaceState(null, '', '/#post-post2');
  await open();
  expect(vi.mocked(Element.prototype.scrollIntoView).mock.instances[0]).toBe(document.getElementById('post-post2'));
});

it('does not scroll again or change fading when returning to an open tab', async () => {
  setLastRead(rootUri, post(1).indexedAt);
  await open();
  vi.mocked(Element.prototype.scrollIntoView).mockClear();
  vi.mocked(document.hasFocus).mockReturnValue(false);
  fireEvent.blur(window);
  vi.mocked(document.hasFocus).mockReturnValue(true);
  fireEvent.focus(window);
  expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  expect(document.querySelectorAll('.post-card-read')).toHaveLength(1);
});

it('takes a fresh visit snapshot on browser Back from the page cache', async () => {
  await open();
  act(() => { intersect(marker(2)); vi.advanceTimersByTime(3000); });
  await act(async () => {
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
  });
  expect(document.querySelectorAll('.post-card-read')).toHaveLength(2);
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce();
});

it('does not mistake React Strict Mode effect replay for a return visit', async () => {
  await open(rootUri, true);
  expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  expect(getLastRead(rootUri)).toBeNull();
});

it('does not apply another thread’s progress or late fetch result', async () => {
  beginLiveVisit(rootUri);
  setLastRead(rootUri, post(3).indexedAt);
  let finishOld!: (value: BlueskyPost[]) => void;
  vi.mocked(fetchThreadPosts).mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; }));
  const view = render(<LivePoller key={rootUri} rootUri={rootUri} authorDid="did:plc:author" />);
  const other = rootUri.replace('/meeting', '/other');
  view.rerender(<LivePoller key={other} rootUri={other} authorDid="did:plc:author" />);
  await act(async () => {});
  await act(async () => { finishOld([post(4)]); });
  expect(screen.queryByText('Coverage update 4')).toBeNull();
  expect(document.querySelectorAll('.post-card-read')).toHaveLength(0);
  expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
});

it('keeps archive visibility tracking immediate and unfaded', () => {
  const seen = vi.fn();
  render(<PostList posts={posts} newUris={new Set()} order="oldest" slug="archive" onPostSeen={seen} />);
  const wrapper = document.getElementById('post-post1')!;
  act(() => { intersect(wrapper, 0.5); });
  expect(seen).toHaveBeenCalledExactlyOnceWith(post(1).indexedAt);
  expect(document.querySelectorAll('.post-card-read')).toHaveLength(0);
  expect(TestIntersectionObserver.instances[0].thresholds).toEqual([0.5]);
});
