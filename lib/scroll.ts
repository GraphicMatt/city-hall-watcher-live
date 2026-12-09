const NAVIGATION_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

// Correct the jump only when an image above the target shifts its document
// position. Lazy images with reserved space can fire load during a smooth
// scroll, and an unnecessary correction can disrupt that scroll on iOS Safari.
export function scrollToPost(uri: string, options: {
  block?: ScrollLogicalPosition;
  behavior?: ScrollBehavior;
  preferUnreadMarker?: boolean;
  topOffset?: number;
} = {}): () => void {
  const els = document.querySelectorAll<HTMLElement>('[data-post-uri]');
  let target: HTMLElement | null = null;
  for (const el of els) {
    if (el.getAttribute('data-post-uri') === uri) {
      target = el;
      break;
    }
  }
  if (!target) return () => {};

  // If this post has a "New" divider above it, center on the divider itself
  // rather than the whole post container — otherwise a tall image attachment
  // pushes the divider (and the post text) below the fold even though the
  // container is "centered".
  const targetEl: HTMLElement = options.preferUnreadMarker === false
    ? target : target.querySelector<HTMLElement>('[data-unread-marker]') ?? target;
  const block = options.block ?? 'center';

  function scroll(behavior: ScrollBehavior) {
    const previousMargin = targetEl.style.scrollMarginTop;
    if (options.topOffset !== undefined) targetEl.style.scrollMarginTop = `${options.topOffset}px`;
    try {
      targetEl.scrollIntoView({ behavior, block });
    } finally {
      targetEl.style.scrollMarginTop = previousMargin;
    }
  }

  let lastDocY = targetEl.getBoundingClientRect().top + window.scrollY;
  scroll(options.behavior ?? 'smooth');

  // An <img> is "above" the target if the target follows it in document order.
  const isAbove = (img: Element) =>
    Boolean(img.compareDocumentPosition(targetEl) & Node.DOCUMENT_POSITION_FOLLOWING);

  const imagesAbove = Array.from(document.querySelectorAll('img'))
    .filter(img => !img.complete && isAbove(img));

  if (!imagesAbove.length) return () => {};

  let pending = imagesAbove.length;
  function correct() {
    pending -= 1;
    const nextDocY = targetEl.getBoundingClientRect().top + window.scrollY;
    if (Math.abs(nextDocY - lastDocY) > 1) {
      lastDocY = nextDocY;
      scroll('auto');
    }
    if (pending <= 0) cleanup();
  }

  function cleanup() {
    imagesAbove.forEach(img => {
      img.removeEventListener('load', correct);
      img.removeEventListener('error', correct);
    });
    window.removeEventListener('wheel', cleanup);
    window.removeEventListener('touchmove', cleanup);
    window.removeEventListener('pointerdown', cleanup);
    window.removeEventListener('keydown', onKeydown);
    clearTimeout(timeout);
  }

  function onKeydown(event: KeyboardEvent) {
    if (NAVIGATION_KEYS.has(event.key)) cleanup();
  }

  imagesAbove.forEach(img => {
    img.addEventListener('load', correct, { once: true });
    img.addEventListener('error', correct, { once: true });
  });
  window.addEventListener('wheel', cleanup, { passive: true });
  window.addEventListener('touchmove', cleanup, { passive: true });
  window.addEventListener('pointerdown', cleanup, { passive: true });
  window.addEventListener('keydown', onKeydown);

  // Safety net in case some images never fire load/error.
  const timeout = setTimeout(cleanup, 4000);
  return cleanup;
}
