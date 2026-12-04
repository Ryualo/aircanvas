import { appStore, SETTINGS_KEYS, type Settings } from './store';
import { docStore, doc } from './doc';
import type { Item } from '../engine/types';

/** Tiny IndexedDB key-value wrapper. Falls back silently when unavailable. */
const DB_NAME = 'aircanvas';
const STORE = 'kv';

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function pickSettings(): Partial<Settings> {
  const s = appStore.getState();
  const out: Record<string, unknown> = {};
  for (const k of SETTINGS_KEYS) out[k] = s[k];
  return out as Partial<Settings>;
}

function isValidItem(i: unknown): i is Item {
  const it = i as Item;
  return !!it && typeof it.id === 'string' && (it.kind === 'stroke' || it.kind === 'shape') && !!it.transform;
}

export async function hydrate() {
  try {
    const [settings, items] = await Promise.all([
      idbGet<Partial<Settings>>('settings'),
      idbGet<Item[]>('artwork'),
    ]);
    if (settings) {
      const clean: Partial<Settings> = {};
      for (const k of SETTINGS_KEYS) if (k in settings) (clean as Record<string, unknown>)[k] = settings[k];
      appStore.setState(clean);
    }
    if (Array.isArray(items)) doc.load(items.filter(isValidItem));
  } catch (e) {
    console.warn('[persist] could not load saved data', e);
  }
  appStore.setState({ hydrated: true });
  startAutosave();
}

function debounce(fn: () => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  return () => {
    clearTimeout(t);
    t = setTimeout(fn, ms);
  };
}

function startAutosave() {
  const saveSettings = debounce(() => idbSet('settings', pickSettings()).catch(() => {}), 400);
  const saveArt = debounce(() => idbSet('artwork', docStore.getState().items).catch(() => {}), 700);
  let lastSettings = JSON.stringify(pickSettings());
  appStore.subscribe(() => {
    const now = JSON.stringify(pickSettings());
    if (now !== lastSettings) {
      lastSettings = now;
      saveSettings();
    }
  });
  docStore.subscribe((s, prev) => {
    if (s.items !== prev.items) saveArt();
  });
  window.addEventListener('pagehide', () => {
    idbSet('settings', pickSettings()).catch(() => {});
    idbSet('artwork', docStore.getState().items).catch(() => {});
  });
}
