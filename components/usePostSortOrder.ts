import { useState, useSyncExternalStore } from 'react';
import type { SortOrder } from './PostList';

const STORAGE_KEY = 'chw-post-sort';
const CHANGE_EVENT = 'chw-post-sort-change';

type ChronologicalOrder = 'newest' | 'oldest';

function isChronologicalOrder(value: string | null): value is ChronologicalOrder {
  return value === 'newest' || value === 'oldest';
}

function readSortOrder(): ChronologicalOrder | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return isChronologicalOrder(value) ? value : null;
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === STORAGE_KEY || event.key === null) onChange();
  }

  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  window.addEventListener('pageshow', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pageshow', onChange);
  };
}

// Use the live thread default for server rendering and hydration.
const getServerSnapshot = () => null;

export function usePostSortOrder() {
  const savedOrder = useSyncExternalStore(subscribe, readSortOrder, getServerSnapshot);
  const [unsavedOrder, setUnsavedOrder] = useState<SortOrder | null>(null);

  function setOrder(value: string) {
    if (value === 'most-liked' || value === 'most-reposted') {
      setUnsavedOrder(value);
      return;
    }
    if (!isChronologicalOrder(value)) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch {
      setUnsavedOrder(value);
      return;
    }
    setUnsavedOrder(null);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }

  return [unsavedOrder ?? savedOrder ?? 'newest', setOrder] as const;
}
