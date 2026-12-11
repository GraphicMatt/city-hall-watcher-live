import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { scrollToPost } from './scroll';

const uri = 'at://did:plc:author/app.bsky.feed.post/post2';

function setupDom(options: { withMarker?: boolean; withImageAbove?: boolean; targetTop?: number } = {}) {
  const { withMarker = true, withImageAbove = true, targetTop = 500 } = options;
  document.body.innerHTML = '';

  let img: HTMLImageElement | null = null;
  if (withImageAbove) {
    img = document.createElement('img');
    Object.defineProperty(img, 'complete', { value: false, configurable: true });
    document.body.append(img);
  }

  const wrapper = document.createElement('div');
  wrapper.dataset.postUri = uri;
  let marker: HTMLDivElement | null = null;
  if (withMarker) {
    marker = document.createElement('div');
    marker.setAttribute('data-unread-marker', '');
    wrapper.append(marker);
  }
  document.body.append(wrapper);

  let currentTop = targetTop;
  const mockRect = () => ({
    x: 0, y: currentTop, top: currentTop, bottom: currentTop + 40,
    left: 0, right: 320, width: 320, height: 40, toJSON: () => ({}),
  });
  vi.spyOn(wrapper, 'getBoundingClientRect').mockImplementation(mockRect);
  if (marker) vi.spyOn(marker, 'getBoundingClientRect').mockImplementation(mockRect);

  return {
    img,
    wrapper,
    marker,
    setTop(nextTop: number) { currentTop = nextTop; },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(window, 'scrollY', { value: 0, writable: true, configurable: true });
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

it('defaults to centering the unread marker when present', () => {
  const { marker } = setupDom({ withMarker: true, withImageAbove: false });
  scrollToPost(uri);
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ behavior: 'smooth', block: 'center' });
  expect(vi.mocked(Element.prototype.scrollIntoView).mock.instances[0]).toBe(marker);
});

it('does not re-scroll when an image above loads without shifting the target position', () => {
  const { img, setTop } = setupDom({ withMarker: true, withImageAbove: true, targetTop: 500 });
  scrollToPost(uri);
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce();

  // Simulate an in-flight smooth scroll advancing window.scrollY while the
  // element stays at the exact same document Y (500 = 200 + 300).
  Object.defineProperty(window, 'scrollY', { value: 300, writable: true, configurable: true });
  setTop(200);

  img!.dispatchEvent(new Event('load'));
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce();
});

it('re-scrolls with the requested offset when an image above shifts the target', () => {
  const { img, marker, setTop } = setupDom();
  const margins: string[] = [];
  vi.spyOn(marker!, 'scrollIntoView').mockImplementation(() => {
    margins.push(marker!.style.scrollMarginTop);
  });
  scrollToPost(uri, { behavior: 'smooth', block: 'start', topOffset: 72 });
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce();

  // Image expanded layout by 180px (docY moved from 500 to 680).
  setTop(680);
  img!.dispatchEvent(new Event('load'));
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
  expect(Element.prototype.scrollIntoView).toHaveBeenLastCalledWith({ behavior: 'auto', block: 'start' });
  expect(margins).toEqual(['72px', '72px']);
  expect(marker!.style.scrollMarginTop).toBe('');
});

it.each([
  new Event('touchmove'),
  new Event('wheel'),
  new Event('pointerdown'),
  new KeyboardEvent('keydown', { key: 'PageDown' }),
])('cancels pending image corrections on $type', event => {
  const { img, setTop } = setupDom({ withMarker: true, withImageAbove: true, targetTop: 500 });
  scrollToPost(uri, { behavior: 'auto', block: 'start' });
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce();

  window.dispatchEvent(event);
  setTop(700);
  img!.dispatchEvent(new Event('load'));
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce();
});
