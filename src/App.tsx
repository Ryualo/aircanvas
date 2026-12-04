import { useEffect } from 'react';
import { TopBar } from './components/TopBar';
import { Toolbar } from './components/Toolbar';
import { GestureGuide } from './components/GestureGuide';
import { BottomBar } from './components/BottomBar';
import { SelectionBar } from './components/SelectionBar';
import { SettingsMenu } from './components/SettingsMenu';
import { StatusLayer } from './components/StatusLayer';
import { Workspace } from './components/Workspace';
import { app, useApp } from './state/store';
import { doc } from './state/doc';
import { getEngine, startTracking, stopTracking } from './runtime';
import { deleteSelected, duplicateSelected, rotateSelected, scaleSelected } from './engine/ops';

/** Hold W/A/S/D or the arrow keys to move the canvas (Shift = faster). */
function useKeyPan() {
  useEffect(() => {
    const held = new Set<string>();
    const DIRS: Record<string, [number, number]> = {
      w: [0, 1], arrowup: [0, 1], s: [0, -1], arrowdown: [0, -1],
      a: [1, 0], arrowleft: [1, 0], d: [-1, 0], arrowright: [-1, 0],
    };
    let raf = 0;
    let last = 0;
    let fast = false;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
      last = now;
      const en = getEngine();
      if (en && held.size) {
        let x = 0;
        let y = 0;
        held.forEach((k) => {
          x += DIRS[k][0];
          y += DIRS[k][1];
        });
        const speed = (fast ? 1400 : 600) * dt; // screen px per frame
        en.rig.panSmooth(x * speed, y * speed, en.height);
        en.requestRender();
        raf = requestAnimationFrame(tick);
      } else raf = 0;
    };
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (!(k in DIRS) || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement).closest('input[type="text"], textarea, [contenteditable], input[type="range"]')) return;
      e.preventDefault();
      fast = e.shiftKey;
      held.add(k);
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };
    const up = (e: KeyboardEvent) => {
      held.delete(e.key.toLowerCase());
      fast = e.shiftKey;
    };
    const blur = () => held.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      cancelAnimationFrame(raf);
    };
  }, []);
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input[type="text"], textarea, [contenteditable]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const s = app.get();
      if (mod && k === 'z') {
        e.preventDefault();
        return e.shiftKey ? doc.redo() : doc.undo();
      }
      if (mod && k === 'y') {
        e.preventDefault();
        return doc.redo();
      }
      if (mod && k === 'd') {
        e.preventDefault();
        const en = getEngine();
        if (en) duplicateSelected(en);
        return;
      }
      if (mod || e.altKey) return;
      const en = getEngine();
      switch (k) {
        case 'b': case 'p': return app.set({ tool: 'draw' });
        case 'e': return app.set({ tool: 'erase' });
        case 'v': return app.set({ tool: 'select' });
        case 'g': return app.set({ tool: 'shape' });
        case '1': return app.set({ tool: 'shape', shape: 'cube' });
        case '2': return app.set({ tool: 'shape', shape: 'sphere' });
        case '3': return app.set({ tool: 'shape', shape: 'cylinder' });
        case '[': return s.selectedId ? scaleSelected(1 / 1.12) : app.set({ size: Math.max(1, s.size - 2) });
        case ']': return s.selectedId ? scaleSelected(1.12) : app.set({ size: Math.min(40, s.size + 2) });
        case 'r': return en && rotateSelected(en, 'yaw', Math.PI / 12);
        case 't': return en && rotateSelected(en, 'pitch', Math.PI / 12);
        case 'h': return s.tracking === 'off' || s.tracking === 'error' ? startTracking() : stopTracking();
        case '0': en?.rig.reset(); return en?.requestRender();
        case 'delete': case 'backspace': return deleteSelected();
        case 'escape': return app.set({ selectedId: null, menuOpen: false });
        case 'tab':
          e.preventDefault();
          return app.set({ mode: s.mode === '2d' ? '3d' : '2d' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export default function App() {
  useShortcuts();
  useKeyPan();
  const mode = useApp((s) => s.mode);
  return (
    <div className={`app mode-${mode}`}>
      <Workspace />
      <TopBar />
      <Toolbar />
      <GestureGuide />
      <SelectionBar />
      <BottomBar />
      <SettingsMenu />
      <StatusLayer />
    </div>
  );
}
