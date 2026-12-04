import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { ShapeKind, Tool, ViewMode } from '../engine/types';
import type { GestureName } from '../tracking/gestures';

export const DEFAULT_PALETTE = ['#ffffff', '#a78bfa', '#f472b6', '#f87171', '#fbbf24', '#a3e635', '#2dd4bf', '#60a5fa'];

export interface Settings {
  mode: ViewMode;
  tool: Tool;
  shape: ShapeKind;
  color: string;
  size: number; // 1..40 brush size
  depth: number; // -5..5 drawing plane offset
  customColors: string[];
  swapHands: boolean;
  handDepth: boolean; // push/pull hand to draw in depth (3D)
  glow: boolean;
  grid: boolean;
  guideOpen: boolean;
  lowPower: boolean;
  dwellClick: boolean;
}

export type TrackingStatus = 'off' | 'loading' | 'starting' | 'running' | 'error';

export interface HandInfo {
  gesture: GestureName;
  action: string;
}

interface AppState extends Settings {
  tracking: TrackingStatus;
  trackingError: string | null;
  hands: { left: HandInfo | null; right: HandInfo | null };
  selectedId: string | null;
  menuOpen: boolean;
  toast: { id: number; text: string } | null;
  hydrated: boolean;
}

export const SETTINGS_KEYS: (keyof Settings)[] = [
  'mode', 'tool', 'shape', 'color', 'size', 'depth', 'customColors',
  'swapHands', 'handDepth', 'glow', 'grid', 'guideOpen', 'lowPower', 'dwellClick',
];

const narrow = typeof window !== 'undefined' && window.innerWidth < 760;

/** Rough guess at a weak device: few cores, little memory, or a phone. */
export function detectLowEnd(): boolean {
  if (typeof navigator === 'undefined') return false;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  return cores <= 4 || mem <= 4 || mobile;
}
const lowEnd = detectLowEnd();

export const appStore = createStore<AppState>(() => ({
  mode: '3d',
  tool: 'draw',
  shape: 'cube',
  color: '#a78bfa',
  size: 6,
  depth: 0,
  customColors: [],
  swapHands: false,
  handDepth: true,
  glow: !lowEnd,
  grid: true,
  guideOpen: !narrow,
  lowPower: lowEnd,
  dwellClick: true,
  tracking: 'off',
  trackingError: null,
  hands: { left: null, right: null },
  selectedId: null,
  menuOpen: false,
  toast: null,
  hydrated: false,
}));

export function useApp<T>(selector: (s: AppState) => T): T {
  return useStore(appStore, selector);
}

export const app = {
  get: appStore.getState,
  set: appStore.setState,
};

let toastId = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, ms = 2600) {
  clearTimeout(toastTimer);
  appStore.setState({ toast: { id: ++toastId, text } });
  toastTimer = setTimeout(() => appStore.setState({ toast: null }), ms);
}

/** Brush size slider value (1..40) → tube radius in world units. */
export function sizeToRadius(size: number) {
  return 0.004 + size * 0.0045;
}
