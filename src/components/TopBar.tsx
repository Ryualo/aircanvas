import { Hand, LoaderCircle, Menu, Redo2, Undo2 } from 'lucide-react';
import { app, useApp } from '../state/store';
import { doc, useDoc } from '../state/doc';
import { startTracking, stopTracking } from '../runtime';
import { IconButton } from './IconButton';

function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
        <path d="M2 11h3l2.5-6 4 11 2.5-7 1.5 2H18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>AirCanvas</span>
    </div>
  );
}

export function TopBar() {
  const mode = useApp((s) => s.mode);
  const tracking = useApp((s) => s.tracking);
  const menuOpen = useApp((s) => s.menuOpen);
  const canUndo = useDoc((s) => s.past.length > 0);
  const canRedo = useDoc((s) => s.future.length > 0);
  const busy = tracking === 'loading' || tracking === 'starting';
  const on = tracking === 'running';

  return (
    <header className="topbar">
      <Logo />
      <div className="mode-toggle" role="tablist" aria-label="View mode">
        <span className={`mode-pill ${mode}`} aria-hidden />
        <button role="tab" aria-selected={mode === '2d'} className={mode === '2d' ? 'on' : ''} onClick={() => app.set({ mode: '2d' })}>
          2D
        </button>
        <button role="tab" aria-selected={mode === '3d'} className={mode === '3d' ? 'on' : ''} onClick={() => app.set({ mode: '3d' })}>
          3D
        </button>
      </div>
      <div className="top-actions">
        <button
          type="button"
          className={`track-btn ${on ? 'on' : ''} ${tracking === 'error' ? 'err' : ''}`}
          onClick={() => (on || busy ? stopTracking() : startTracking())}
          aria-label={on ? 'Turn hand tracking off' : 'Turn hand tracking on'}
          data-tip={on ? 'Hand tracking on (H)' : 'Enable hand tracking (H)'}
          data-tip-side="bottom"
        >
          {busy ? <LoaderCircle size={15} className="spin" /> : <Hand size={15} />}
          <span className="track-label">{busy ? (tracking === 'loading' ? 'Loading model…' : 'Starting camera…') : on ? 'Camera on' : 'Use hands'}</span>
          <span className="dot" />
        </button>
        <IconButton label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={() => doc.undo()}>
          <Undo2 size={18} />
        </IconButton>
        <IconButton label="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={() => doc.redo()}>
          <Redo2 size={18} />
        </IconButton>
        <IconButton label="Menu & settings" active={menuOpen} onClick={() => app.set({ menuOpen: !menuOpen })}>
          <Menu size={18} />
        </IconButton>
      </div>
    </header>
  );
}
