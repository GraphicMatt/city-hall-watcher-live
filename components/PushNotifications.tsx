'use client';

import { useEffect, useRef, useState } from 'react';

interface Settings {
  rootUri: string;
  token: string;
  tabId: string;
  publicKey: string | null;
  subscribed: boolean;
  supported: boolean;
  needsInstall: boolean;
  blocked: boolean;
  needsReenable?: boolean;
  pendingRemoval?: Promise<boolean>;
}

const TOKEN_KEY = 'chw:push:device';
const CHANGE_KEY = 'chw:push:changed';

export default function PushNotifications({ rootUri, live = true }: { rootUri: string; live?: boolean }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const mutation = useRef({ version: 0, inProgress: false });
  const serverSubscribedRoot = useRef<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let tabId = '';
    let registration: ServiceWorkerRegistration | undefined;
    let pendingRemoval: Promise<boolean> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let loadVersion = 0;

    async function removeStaleSubscription(token: string) {
      try {
        const response = await fetch('/api/push', {
          method: 'DELETE', keepalive: true,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ rootUri }),
        });
        if (!response.ok) return false;
        if (serverSubscribedRoot.current === rootUri) serverSubscribedRoot.current = null;
        localStorage.setItem(CHANGE_KEY, crypto.randomUUID());
        return true;
      } catch { /* A later load will retry if the record is still there. */ }
      return false;
    }

    function startRemoval(token: string) {
      pendingRemoval ??= removeStaleSubscription(token).finally(() => { pendingRemoval = undefined; });
      return pendingRemoval;
    }

    function retryWhenVisible() {
      retry = setTimeout(() => {
        if (document.visibilityState === 'visible') void load();
      }, 500);
    }

    async function load(retryOnFailure = false) {
      clearTimeout(retry);
      if (mutation.current.inProgress) return;
      const version = ++loadVersion;
      const mutationVersion = mutation.current.version;
      const isCurrent = () => !disposed && version === loadVersion && mutationVersion === mutation.current.version;
      try {
        const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const standalone = window.matchMedia('(display-mode: standalone)').matches;
        const supported = window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
        if (!window.isSecureContext) {
          if (isCurrent()) setSettings({ rootUri, token: '', tabId: '', publicKey: null, subscribed: false, supported: false, needsInstall: ios && !standalone, blocked: false });
          return;
        }
        tabId ||= crypto.randomUUID();
        let token = localStorage.getItem(TOKEN_KEY);
        if (!token) {
          token = crypto.randomUUID();
          localStorage.setItem(TOKEN_KEY, token);
        }
        const permission = supported ? Notification.permission : undefined;
        const blocked = permission === 'denied';
        if (supported && !blocked) {
          registration ??= await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
        }
        const canReceive = permission === 'granted' && Boolean(await registration?.pushManager.getSubscription());
        if (!isCurrent()) return;
        const removal = supported && !canReceive && serverSubscribedRoot.current === rootUri
          ? startRemoval(token)
          : undefined;
        if (supported && !canReceive) {
          // Clear a stale “on” state even if networking is still resuming.
          setSettings(previous => previous?.rootUri === rootUri ? {
            ...previous, subscribed: false, blocked, pendingRemoval: removal,
            needsReenable: previous.subscribed || previous.needsReenable,
          } : previous);
        }
        if (removal) {
          const removed = await removal;
          if (isCurrent()) {
            if (removed) setError('');
            else if (retryOnFailure) retryWhenVisible();
          }
          return;
        }

        const response = await fetch(`/api/push?rootUri=${encodeURIComponent(rootUri)}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
        });
        if (!response.ok) throw new Error('Could not check notification settings.');
        const data = await response.json();
        if (!isCurrent()) return;
        const subscribed = Boolean(data.subscribed && canReceive);
        const stale = Boolean(data.subscribed && supported && !canReceive);
        serverSubscribedRoot.current = data.subscribed ? rootUri : null;
        const removalAfterLoad = stale ? startRemoval(token) : undefined;
        setSettings(previous => ({
          rootUri, token, tabId, publicKey: data.publicKey, subscribed,
          supported, needsInstall: ios && !standalone, blocked, pendingRemoval: removalAfterLoad,
          needsReenable: !subscribed && (stale || (previous?.rootUri === rootUri && previous.needsReenable)),
        }));
        setError('');
      } catch {
        if (!isCurrent()) return;
        if (retryOnFailure) {
          retryWhenVisible();
        } else {
          setError('Could not load notification settings. Please try again.');
        }
      }
    }
    void load();
    const changed = (event: StorageEvent) => { if (event.key === CHANGE_KEY) void load(); };
    const resumed = () => { if (document.visibilityState === 'visible') void load(true); };
    window.addEventListener('storage', changed);
    document.addEventListener('visibilitychange', resumed);
    return () => {
      disposed = true;
      clearTimeout(retry);
      window.removeEventListener('storage', changed);
      document.removeEventListener('visibilitychange', resumed);
    };
  }, [rootUri, attempt]);

  const presenceToken = settings?.rootUri === rootUri && settings.subscribed ? settings.token : undefined;
  const presenceTabId = settings?.tabId;
  useEffect(() => {
    if (!presenceToken || !presenceTabId || !live) return;
    let queue = Promise.resolve();
    function report(visible = document.visibilityState === 'visible' && document.hasFocus()) {
      // Serialize this tab's transitions so a slow heartbeat cannot overwrite
      // a later blur. Keepalive lets the final transition survive navigation.
      queue = queue.then(async () => {
        try {
          await fetch('/api/push', {
            method: 'PATCH', keepalive: true,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${presenceToken}` },
            body: JSON.stringify({ rootUri, tabId: presenceTabId, visible }),
          });
        } catch { /* The presence lease expires if the device goes offline. */ }
      });
    }
    const changed = () => report();
    const hidden = () => report(false);
    report();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && document.hasFocus()) report(true);
    }, 15_000);
    window.addEventListener('focus', changed);
    window.addEventListener('blur', hidden);
    window.addEventListener('pagehide', hidden);
    document.addEventListener('visibilitychange', changed);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', changed);
      window.removeEventListener('blur', hidden);
      window.removeEventListener('pagehide', hidden);
      document.removeEventListener('visibilitychange', changed);
      report(false);
    };
  }, [presenceToken, presenceTabId, live, rootUri]);

  async function toggle() {
    if (!settings || settings.rootUri !== rootUri || mutation.current.inProgress) return;
    mutation.current = { version: mutation.current.version + 1, inProgress: true };
    setBusy(true);
    setError('');
    try {
      let subscription: PushSubscriptionJSON | undefined;
      if (!settings.subscribed) {
        // Request permission directly from the click, before any network or
        // service-worker awaits; iOS requires an explicit user gesture.
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') throw new Error('Notifications are blocked. Enable them in your browser or device settings.');
        // Finish any stale DELETE before saving a fresh subscription.
        await settings.pendingRemoval;
        const registration = await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        const native = existing ?? await registration.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: settings.publicKey!,
        });
        subscription = native.toJSON();
      }
      const response = await fetch('/api/push', {
        method: settings.subscribed ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.token}` },
        body: JSON.stringify({ rootUri, ...(subscription ? { subscription } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not update notifications.');
      serverSubscribedRoot.current = data.subscribed ? rootUri : null;
      setSettings({ ...settings, subscribed: data.subscribed, needsReenable: false });
      // Opting out of one thread leaves other thread subscriptions intact.
      localStorage.setItem(CHANGE_KEY, crypto.randomUUID());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update notifications.');
    } finally {
      mutation.current.inProgress = false;
      setBusy(false);
    }
  }

  if (!settings) return error ? (
    <div className="text-sm text-chw-secondary" role="status">
      {error}{' '}
      <button className="underline" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Try again</button>
    </div>
  ) : null;

  const canEnable = settings.publicKey && settings.supported && !settings.needsInstall && !settings.blocked && live;
  const explanation = settings.subscribed
    ? live ? 'This thread only. At most one alert every five minutes, while you’re away.' : 'Paused. Alerts resume if coverage of this thread restarts.'
    : settings.needsInstall ? 'On iPhone or iPad: use Share → Add to Home Screen, then open the app to enable notifications.'
    : !settings.supported ? 'Push notifications need a supported browser over HTTPS.'
    : settings.blocked ? 'Notifications are blocked for this site. Allow them in your browser or device settings, then return to this page.'
    : !settings.publicKey ? 'Notifications aren’t available yet.'
    : !live ? 'Coverage has ended. Notifications can be enabled when this thread is live.'
    : settings.needsReenable ? 'Notifications are off. Check your device’s notification settings, then tap Notify me to subscribe again.'
    : 'New posts in this thread only. At most one alert every five minutes.';

  return (
    <div className="border border-border rounded-xl bg-card px-4 py-3 mb-4">
      <div className="flex items-center gap-2">
        <button
          type="button" aria-pressed={settings.subscribed}
          disabled={busy || (!settings.subscribed && !canEnable)}
          onClick={toggle}
          className="text-sm font-semibold text-chw-text disabled:opacity-50 enabled:cursor-pointer hover:underline"
        >
          {busy ? 'Updating…' : settings.subscribed ? 'Notifications on — turn off' : 'Notify me'}
        </button>
        <span className="text-[10px] font-mono uppercase tracking-wide text-chw-tertiary border border-border rounded px-1.5 py-px">Beta</span>
      </div>
      <p className="text-xs text-chw-secondary mt-1">{explanation}</p>
      <p className="text-xs text-chw-tertiary mt-1">
        Notifications are new. If they don’t work on your phone, especially on Android,{' '}
        <a href="https://bsky.app/profile/graphicmatt.com" className="underline hover:text-chw-text" target="_blank" rel="noopener noreferrer">let Matt know on Bluesky</a>.
      </p>
      {error && <p className="text-xs text-chw-secondary mt-2" role="alert">{error}</p>}
    </div>
  );
}
