import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { BlueskyPost } from '@/lib/bluesky';
import PostList from './PostList';

const posts: BlueskyPost[] = [
  { id: 'update', text: 'Morning update', indexedAt: '2026-12-10T14:46:00Z' },
  { id: 'signoff', text: 'Evening sign-off', indexedAt: '2026-12-10T02:00:00Z' },
  { id: 'continuation', text: 'This thread has continued.', indexedAt: '2026-12-10T14:44:00Z' },
].map(({ id, text, indexedAt }) => ({
  uri: `at://did:plc:author/app.bsky.feed.post/${id}`,
  cid: id,
  author: { did: 'did:plc:author', handle: 'author' },
  record: { text },
  indexedAt,
}));

it.each([
  { order: 'newest', expected: ['Morning update', 'This thread has continued.', 'Day Break', 'Evening sign-off'] },
  { order: 'oldest', expected: ['Evening sign-off', 'Day Break', 'This thread has continued.', 'Morning update'] },
] as const)('places the day break between the evening and morning posts in $order order', ({ order, expected }) => {
  render(<PostList posts={posts} newUris={new Set()} order={order} />);

  const entries = screen.getAllByText(/^(Morning update|Evening sign-off|This thread has continued\.|Day Break)$/);
  expect(entries.map(entry => entry.textContent)).toEqual(expected);
});
