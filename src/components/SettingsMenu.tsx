import { Box, FileDown, ImageDown, Trash, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { app, toast, useApp } from '../state/store';
import { doc } from '../state/doc';
import { getEngine, startTracking, stopTracking } from '../runtime';
import { exportGLTF, exportPNG } from '../engine/export';

function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle-row">
      <div>
        <div>{label}</div>
        {hint && <small>{hint}</small>}
      </div>
      <input type="checkbox" role="switch" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden />
    </label>
  );
}

export function SettingsMenu() {
  const open = useApp((s) => s.menuOpen);
  const s = useApp((st) => st);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!ref.current?.contains(t) && !t.closest('[aria-label="Menu & settings"]')) app.set({ menuOpen: false });
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && app.set({ menuOpen: false });
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  if (!open) return null;
  const engine = getEngine();
  const empty = doc.items.length === 0;

  const glb = async (binary: boolean) => {
    if (!engine) return;
    if (empty) return toast('Nothing to export yet');
    try {
      await exportGLTF(engine, binary);
      toast(`Exported ${binary ? 'GLB' : 'glTF'} model`);
    } catch (e) {
      console.error(e);
      toast('Export failed');
    }
  };

  return (
    <div className="menu panel" ref={ref} role="dialog" aria-label="Settings">
      <div className="menu-head">
        <span>Settings</span>
        <button type="button" className="icon-btn small" aria-label="Close" onClick={() => app.set({ menuOpen: false })}>
          <X size={18} />
        </button>
      </div>

      <div className="menu-sec">
        <div className="menu-title">Export</div>
        <div className="menu-grid">
          <button type="button" className="menu-btn" onClick={() => engine && (exportPNG(engine), toast('Saved PNG'))}>
            <ImageDown size={17} /> PNG image
          </button>
          <button type="button" className="menu-btn" onClick={() => glb(true)}>
            <Box size={17} /> GLB model
          </button>
          <button type="button" className="menu-btn" onClick={() => glb(false)}>
            <FileDown size={17} /> glTF model
          </button>
        </div>
      </div>

      <div className="menu-sec">
        <div className="menu-title">Hand tracking</div>
        <Toggle
          label="Use webcam gestures"
          hint="Processed locally · camera feed never shown"
          value={s.tracking === 'running' || s.tracking === 'loading' || s.tracking === 'starting'}
          onChange={(v) => (v ? startTracking() : stopTracking())}
        />
        <Toggle label="Hover to click" hint="Point at a button with your right index finger and hold" value={s.dwellClick} onChange={(v) => app.set({ dwellClick: v })} />
        <Toggle label="Draw in depth" hint="Push / pull your hand while pinching (3D)" value={s.handDepth} onChange={(v) => app.set({ handDepth: v })} />
        <Toggle label="Swap left / right hands" hint="If your hands are detected the wrong way round" value={s.swapHands} onChange={(v) => app.set({ swapHands: v })} />
      </div>

      <div className="menu-sec">
        <div className="menu-title">View</div>
        <Toggle label="Low-power mode" hint="Lower resolution, no glow, lighter tracking" value={s.lowPower} onChange={(v) => app.set({ lowPower: v })} />
        <Toggle label="Glow" value={s.glow && !s.lowPower} onChange={(v) => app.set({ glow: v, ...(v ? { lowPower: false } : {}) })} />
        <Toggle label="Grid" value={s.grid} onChange={(v) => app.set({ grid: v })} />
      </div>

      <div className="menu-sec">
        <button
          type="button"
          className="menu-btn danger wide"
          disabled={empty}
          onClick={() => {
            doc.clear();
            app.set({ selectedId: null, menuOpen: false });
            toast('Canvas cleared — undo to restore');
          }}
        >
          <Trash size={17} /> Clear canvas
        </button>
      </div>

      <details className="shortcuts">
        <summary>Mouse &amp; keyboard</summary>
        <ul>
          <li><kbd>Left drag</kbd> use tool</li>
          <li><kbd>Right drag</kbd> rotate (3D) · pan (2D)</li>
          <li><kbd>Middle</kbd> / <kbd>Space</kbd>+drag pan</li>
          <li><kbd>Wheel</kbd> zoom · <kbd>Tab</kbd> 2D/3D</li>
          <li><kbd>B</kbd> draw <kbd>E</kbd> erase <kbd>V</kbd> select <kbd>G</kbd> shapes</li>
          <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / arrows move canvas · <kbd>Shift</kbd> faster</li>
          <li><kbd>[</kbd> <kbd>]</kbd> brush size · <kbd>H</kbd> hands</li>
          <li>Touch: one finger draws, two fingers navigate</li>
        </ul>
      </details>
    </div>
  );
}
