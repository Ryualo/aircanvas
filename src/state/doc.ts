import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Item } from '../engine/types';

/**
 * The artwork document with undo/redo.
 * Items are immutable: every change creates new item objects, so a history
 * snapshot is just an array of references (cheap structural sharing).
 */
const MAX_HISTORY = 150;

interface DocState {
  items: Item[];
  past: Item[][];
  future: Item[][];
  /** Snapshot taken at the start of a multi-step gesture (erase drag, move…). */
  pending: Item[] | null;
}

export const docStore = createStore<DocState>(() => ({
  items: [],
  past: [],
  future: [],
  pending: null,
}));

const set = docStore.setState;
const get = docStore.getState;

function pushPast(snapshot: Item[]) {
  const past = get().past.concat([snapshot]);
  if (past.length > MAX_HISTORY) past.shift();
  return past;
}

export const doc = {
  get items() {
    return get().items;
  },
  find(id: string) {
    return get().items.find((i) => i.id === id);
  },
  /** Replace all items as one undoable step. */
  commit(items: Item[]) {
    const s = get();
    if (items === s.items) return;
    if (s.pending) {
      set({ items });
      return;
    }
    set({ items, past: pushPast(s.items), future: [] });
  },
  add(item: Item) {
    doc.commit(get().items.concat([item]));
  },
  update(id: string, fn: (item: Item) => Item) {
    doc.commit(get().items.map((i) => (i.id === id ? fn(i) : i)));
  },
  remove(ids: string[]) {
    const set_ = new Set(ids);
    doc.commit(get().items.filter((i) => !set_.has(i.id)));
  },
  clear() {
    if (get().items.length) doc.commit([]);
  },
  /** Group following changes into a single history entry. */
  begin() {
    if (!get().pending) set({ pending: get().items });
  },
  end() {
    const s = get();
    if (!s.pending) return;
    if (s.pending !== s.items) set({ pending: null, past: pushPast(s.pending), future: [] });
    else set({ pending: null });
  },
  undo() {
    doc.end();
    const s = get();
    if (!s.past.length) return;
    const prev = s.past[s.past.length - 1];
    set({ items: prev, past: s.past.slice(0, -1), future: [s.items].concat(s.future) });
  },
  redo() {
    doc.end();
    const s = get();
    if (!s.future.length) return;
    const [next, ...rest] = s.future;
    set({ items: next, past: pushPast(s.items), future: rest });
  },
  /** Load without creating history. */
  load(items: Item[]) {
    set({ items, past: [], future: [], pending: null });
  },
};

export function useDoc<T>(selector: (s: DocState) => T): T {
  return useStore(docStore, selector);
}
