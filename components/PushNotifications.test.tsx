// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import PushNotifications from './PushNotifications';

const rootUri = 'at://did:plc:author/app.bsky.feed.post/root';
const publicKey = 'A'.repeat(87);
const permission = vi.fn();
const getSubscription = vi.fn();
const nativeUnsubscribe = vi.fn();
const nativeSubscribe = vi.fn();
const browserSubscription = { toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/push/token', keys: { auth: 'auth', p256dh: 'key' } }), unsubscribe: nativeUnsubscribe };
const requests = vi.fn<typeof fetch>();
const removalRequests = () => requests.mock.calls.filter(([, init]) => init?.method === 'DELETE');

function serverSubscribed(state: NotificationPermission, currentSubscription: typeof browserSubscription | null) {
  vi.stubGlobal('Notification', { permission: state, requestPermission: permission });
  getSubscription.mockResolvedValue(currentSubscription);
  requests.mockResolvedValueOnce(Response.json({ publicKey, subscribed: true }));
}

beforeEach(() => {
  vi.clearAllMocks();
  // Node 26 exposes an unconfigured global localStorage which can shadow
  // jsdom's implementation. Use the actual DOM storage in this test.
  vi.stubGlobal('localStorage', Reflect.get(globalThis, 'jsdom').window.localStorage);
  localStorage.clear();
  permission.mockResolvedValue('granted');
  getSubscription.mockResolvedValue(null);
  nativeSubscribe.mockResolvedValue(browserSubscription);
  vi.stubGlobal('Notification', { permission: 'default', requestPermission: permission });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
  const registration = { pushManager: { getSubscription, subscribe: nativeSubscribe } };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
    register: vi.fn().mockResolvedValue(registration),
    ready: Promise.resolve(registration),
  } });
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  requests.mockImplementation(async (_url, init) => new Response(JSON.stringify(
    init?.method === 'POST' ? { subscribed: true } :
    init?.method === 'DELETE' ? { subscribed: false } :
    init?.method === 'PATCH' ? { ok: true } : { publicKey, subscribed: false }
  ), { status: 200 }));
  vi.stubGlobal('fetch', requests);
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('notification controls', () => {
  it('requests permission only on opt-in and unsubscribes only the thread', async () => {
    render(<PushNotifications rootUri={rootUri} />);
    const toggle = await screen.findByRole('button', { name: 'Notify me' });
    expect(permission).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    await screen.findByRole('button', { name: 'Notifications on — turn off' });
    expect(permission).toHaveBeenCalledOnce();
    expect(nativeSubscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: publicKey });
    const optIn = requests.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(optIn?.[1]?.body))).toMatchObject({ rootUri, subscription: browserSubscription.toJSON() });
    fireEvent.click(screen.getByRole('button', { name: 'Notifications on — turn off' }));
    await screen.findByRole('button', { name: 'Notify me' });
    const optOut = requests.mock.calls.find(([, init]) => init?.method === 'DELETE');
    expect(JSON.parse(String(optOut?.[1]?.body))).toEqual({ rootUri });
    expect(nativeUnsubscribe).not.toHaveBeenCalled();
  });

  it('explains Home Screen installation on an uninstalled iPhone', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('iPhone');
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    render(<PushNotifications rootUri={rootUri} />);
    const toggle = await screen.findByRole('button', { name: 'Notify me' });
    expect(toggle.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/Share → Add to Home Screen/)).toBeTruthy();
    expect(permission).not.toHaveBeenCalled();
  });

  it('does not enable a server subscription after permission is declined', async () => {
    permission.mockResolvedValue('denied');
    render(<PushNotifications rootUri={rootUri} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Notify me' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('Notifications are blocked'));
    expect(requests.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('reports focused reading and background transitions separately', async () => {
    let focused = false;
    vi.mocked(document.hasFocus).mockImplementation(() => focused);
    render(<PushNotifications rootUri={rootUri} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Notify me' }));
    await screen.findByRole('button', { name: 'Notifications on — turn off' });
    focused = true;
    fireEvent.focus(window);
    const presenceBodies = () => requests.mock.calls.filter(([, init]) => init?.method === 'PATCH')
      .map(([, init]) => JSON.parse(String(init?.body)));
    await waitFor(() => expect(presenceBodies().some(body => body.visible === true)).toBe(true));
    focused = false;
    fireEvent.blur(window);
    await waitFor(() => expect(presenceBodies().at(-1)?.visible).toBe(false));
    expect(presenceBodies().every(body => body.rootUri === rootUri)).toBe(true);
  });

  it('leaves the opt-in off when the server rejects the request', async () => {
    requests.mockImplementation(async (_url, init) => new Response(JSON.stringify(
      init?.method === 'POST' ? { error: 'This thread is not currently live' } : { publicKey, subscribed: false }
    ), { status: init?.method === 'POST' ? 409 : 200 }));
    render(<PushNotifications rootUri={rootUri} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Notify me' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'This thread is not currently live');
    expect(screen.getByRole('button', { name: 'Notify me' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('shows revoked permission as blocked while removal is pending and retries after failure', async () => {
    serverSubscribed('denied', browserSubscription);
    let finishRemoval!: (response: Response) => void;
    requests.mockReturnValueOnce(new Promise(resolve => { finishRemoval = resolve; }));
    const { unmount } = render(<PushNotifications rootUri={rootUri} />);

    const toggle = await screen.findByRole('button', { name: 'Notify me' });
    expect(toggle.hasAttribute('disabled')).toBe(true);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText(/Notifications are blocked for this site/)).toBeTruthy();
    expect(JSON.parse(String(removalRequests()[0]?.[1]?.body))).toEqual({ rootUri });

    await act(async () => { finishRemoval(new Response(null, { status: 500 })); });
    expect(screen.getByText(/Notifications are blocked for this site/)).toBeTruthy();
    unmount();

    serverSubscribed('denied', browserSubscription);
    render(<PushNotifications rootUri={rootUri} />);
    await waitFor(() => expect(removalRequests()).toHaveLength(2));
  });

  it('cleans up a server subscription after permission is reset', async () => {
    serverSubscribed('default', browserSubscription);
    render(<PushNotifications rootUri={rootUri} />);
    const toggle = await screen.findByRole('button', { name: 'Notify me' });
    expect(toggle.hasAttribute('disabled')).toBe(false);
    expect(removalRequests()).toHaveLength(1);
  });

  it('waits for cleanup of a missing browser subscription before saving a fresh opt-in', async () => {
    serverSubscribed('granted', null);
    let finishRemoval!: (response: Response) => void;
    requests.mockReturnValueOnce(new Promise(resolve => { finishRemoval = resolve; }));
    render(<PushNotifications rootUri={rootUri} />);
    const toggle = await screen.findByRole('button', { name: 'Notify me' });
    await act(async () => { fireEvent.click(toggle); });
    expect(permission).toHaveBeenCalledOnce();
    expect(requests.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);

    await act(async () => { finishRemoval(Response.json({ subscribed: false })); });
    await screen.findByRole('button', { name: 'Notifications on — turn off' });
    expect(removalRequests()).toHaveLength(1);
    expect(nativeSubscribe).toHaveBeenCalledOnce();
  });

  it('keeps a healthy browser and server subscription on', async () => {
    serverSubscribed('granted', browserSubscription);
    render(<PushNotifications rootUri={rootUri} />);
    await screen.findByRole('button', { name: 'Notifications on — turn off' });
    expect(removalRequests()).toHaveLength(0);
    expect(permission).not.toHaveBeenCalled();
  });

  it.each([
    ['denied', /Notifications are blocked for this site/],
    ['default', /Notifications are off. Check your device/],
  ] as const)('reconciles %s permission when the app returns to the foreground', async (state, guidance) => {
    serverSubscribed('granted', browserSubscription);
    render(<PushNotifications rootUri={rootUri} />);
    await screen.findByRole('button', { name: 'Notifications on — turn off' });

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => { fireEvent(document, new Event('visibilitychange')); });
    expect(requests.mock.calls.filter(([, init]) => !init?.method)).toHaveLength(1);

    vi.stubGlobal('Notification', { permission: state, requestPermission: permission });
    visibility.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    await screen.findByRole('button', { name: 'Notify me' });
    expect(screen.getByText(guidance)).toBeTruthy();
    expect(removalRequests()).toHaveLength(1);
    expect(permission).not.toHaveBeenCalled();
  });

  it('shows the browser state while networking resumes and retries failed cleanup without another settings read', async () => {
    serverSubscribed('granted', browserSubscription);
    render(<PushNotifications rootUri={rootUri} live={false} />);
    await screen.findByRole('button', { name: 'Notifications on — turn off' });

    vi.stubGlobal('Notification', { permission: 'denied', requestPermission: permission });
    requests.mockRejectedValueOnce(new TypeError('Load failed'));
    requests.mockResolvedValueOnce(Response.json({ subscribed: false }));
    fireEvent(document, new Event('visibilitychange'));

    expect(await screen.findByText(/Notifications are blocked for this site/)).toBeTruthy();
    expect(removalRequests()).toHaveLength(1);
    await waitFor(() => expect(removalRequests()).toHaveLength(2));
    expect(requests.mock.calls.filter(([, init]) => !init?.method)).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('labels the feature as a beta and links to feedback', async () => {
    render(<PushNotifications rootUri={rootUri} />);
    await screen.findByRole('button', { name: 'Notify me' });
    expect(screen.getByText('Beta')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'let Matt know on Bluesky' }).getAttribute('href')).toBe('https://bsky.app/profile/graphicmatt.com');
  });
});
