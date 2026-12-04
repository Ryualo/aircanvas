import { ChevronRight, Hand } from 'lucide-react';
import { app, useApp } from '../state/store';
import type { GestureName } from '../tracking/gestures';
import { GestureGlyph, type GlyphKind } from './GestureGlyph';

interface Row {
  glyph: GlyphKind;
  name: string;
  action: string;
  gesture: GestureName;
}

const TOOL_NAMES = { draw: 'Draw', erase: 'Erase', select: 'Grab & move', shape: 'Place shape' } as const;

const RIGHT: Row[] = [
  { glyph: 'pinch', name: 'Pinch', action: 'Use tool', gesture: 'pinch' },
  { glyph: 'erase', name: 'Two fingers', action: 'Erase', gesture: 'erase' },
  { glyph: 'fist', name: 'Fist', action: 'Move canvas', gesture: 'fist' },
  { glyph: 'open', name: 'Open palm', action: 'Pause', gesture: 'open' },
  { glyph: 'point', name: 'Point & hold', action: 'Click a button', gesture: 'point' },
];
const LEFT: Row[] = [
  { glyph: 'pinch', name: 'Pinch + drag', action: 'Rotate view', gesture: 'pinch' },
  { glyph: 'fist', name: 'Fist, up / down', action: 'Zoom in / out', gesture: 'fist' },
  { glyph: 'open', name: 'Open hand', action: 'Rest', gesture: 'open' },
];

export function GestureGuide() {
  const open = useApp((s) => s.guideOpen);
  const hands = useApp((s) => s.hands);
  const tracking = useApp((s) => s.tracking);
  const tool = useApp((s) => s.tool);

  if (!open) {
    return (
      <button type="button" className="guide-tab panel" onClick={() => app.set({ guideOpen: true })} aria-label="Show gesture guide">
        <Hand size={18} />
        <span>Gestures</span>
      </button>
    );
  }

  const section = (title: string, rows: Row[], current: GestureName | undefined) => (
    <div className="guide-section">
      <div className="guide-sub">{title}</div>
      {rows.map((r) => {
        const active = tracking === 'running' && current === r.gesture;
        return (
          <div key={r.name} className={`guide-row${active ? ' active' : ''}`}>
            <GestureGlyph kind={r.glyph} active={active} />
            <div>
              <div className="g-name">{r.name}</div>
              <div className="g-action">
                {r.action === 'Use tool' ? (
                  <>
                    Use tool · <span className="g-tool">{TOOL_NAMES[tool]}</span>
                  </>
                ) : (
                  r.action
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <aside className="guide panel" aria-label="Gesture guide">
      <div className="guide-head">
        <span>Gestures</span>
        <button type="button" className="icon-btn small" aria-label="Collapse gesture guide" onClick={() => app.set({ guideOpen: false })}>
          <ChevronRight size={18} />
        </button>
      </div>
      {section('Right hand', RIGHT, hands.right?.gesture)}
      {section('Left hand', LEFT, hands.left?.gesture)}
      <p className="guide-foot">Grab an object with the Select tool, then pinch-drag with your left hand to rotate it, or fist up/down to scale it.</p>
    </aside>
  );
}
