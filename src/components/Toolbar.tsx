import { Box, Circle, Cylinder, Eraser, MousePointer2, Pencil, Focus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { app, useApp } from '../state/store';
import type { ShapeKind, Tool } from '../engine/types';
import { getEngine } from '../runtime';
import { IconButton } from './IconButton';

const SHAPES: { kind: ShapeKind; label: string; Icon: typeof Box }[] = [
  { kind: 'cube', label: 'Cube', Icon: Box },
  { kind: 'sphere', label: 'Sphere', Icon: Circle },
  { kind: 'cylinder', label: 'Cylinder', Icon: Cylinder },
];

export function Toolbar() {
  const tool = useApp((s) => s.tool);
  const shape = useApp((s) => s.shape);
  const color = useApp((s) => s.color);
  const [flyout, setFlyout] = useState(false);
  const colorRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!flyout) return;
    const close = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setFlyout(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [flyout]);

  const pick = (t: Tool) => app.set({ tool: t });
  const ShapeIcon = SHAPES.find((s) => s.kind === shape)!.Icon;

  return (
    <nav className="toolbar panel" aria-label="Tools">
      <IconButton label="Draw (B)" tipSide="right" active={tool === 'draw'} onClick={() => pick('draw')}>
        <Pencil size={19} />
      </IconButton>
      <IconButton label="Eraser (E)" tipSide="right" active={tool === 'erase'} onClick={() => pick('erase')}>
        <Eraser size={19} />
      </IconButton>
      <IconButton label="Select & move (V)" tipSide="right" active={tool === 'select'} onClick={() => pick('select')}>
        <MousePointer2 size={19} />
      </IconButton>
      <div className="flyout-wrap" ref={wrapRef}>
        <IconButton
          label="3D shapes (G)"
          tipSide="right"
          active={tool === 'shape'}
          onClick={() => {
            if (tool === 'shape') setFlyout((f) => !f);
            else {
              pick('shape');
              setFlyout(true);
            }
          }}
        >
          <ShapeIcon size={19} />
          <span className="corner-mark" />
        </IconButton>
        {flyout && (
          <div className="flyout panel">
            {SHAPES.map(({ kind, label, Icon }, i) => (
              <button
                key={kind}
                type="button"
                className={`flyout-item${shape === kind ? ' on' : ''}`}
                onClick={() => {
                  app.set({ shape: kind, tool: 'shape' });
                  setFlyout(false);
                }}
              >
                <Icon size={18} />
                <span>{label}</span>
                <kbd>{i + 1}</kbd>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="sep" />
      <button
        type="button"
        className="color-dot"
        aria-label="Pick colour"
        data-tip="Colour"
        data-tip-side="right"
        style={{ background: color }}
        onClick={() => colorRef.current?.click()}
      />
      <input
        ref={colorRef}
        className="hidden-color"
        type="color"
        value={color}
        onChange={(e) => app.set({ color: e.target.value })}
        tabIndex={-1}
        aria-hidden
      />
      <IconButton
        label="Reset view (0)"
        tipSide="right"
        onClick={() => {
          getEngine()?.rig.reset();
          getEngine()?.requestRender();
        }}
      >
        <Focus size={20} />
      </IconButton>
    </nav>
  );
}
