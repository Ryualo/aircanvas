import { Plus } from 'lucide-react';
import { useRef } from 'react';
import { app, DEFAULT_PALETTE, sizeToRadius, useApp } from '../state/store';

function StrokePreview({ color, size }: { color: string; size: number }) {
  const w = Math.max(1.5, Math.min(14, size * 0.42));
  return (
    <svg viewBox="0 0 80 28" className="stroke-preview" aria-hidden>
      <path
        d="M6 16 C 18 4, 28 4, 40 14 S 62 24, 74 12"
        fill="none"
        stroke={color}
        strokeWidth={w}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BottomBar() {
  const color = useApp((s) => s.color);
  const size = useApp((s) => s.size);
  const depth = useApp((s) => s.depth);
  const mode = useApp((s) => s.mode);
  const custom = useApp((s) => s.customColors);
  const addRef = useRef<HTMLInputElement>(null);
  const palette = DEFAULT_PALETTE.concat(custom.filter((c) => !DEFAULT_PALETTE.includes(c)));

  return (
    <footer className="bottombar panel">
      <StrokePreview color={color} size={size} />
      <label className="slider" data-tip={`Size ${(sizeToRadius(size) * 100).toFixed(1)}`} data-tip-side="top">
        <span>Size</span>
        <input
          type="range"
          min={1}
          max={40}
          value={size}
          onChange={(e) => app.set({ size: +e.target.value })}
          style={{ ['--p' as string]: `${((size - 1) / 39) * 100}%` }}
        />
      </label>
      <label className={`slider depth${mode === '2d' ? ' muted' : ''}`} data-tip="Drawing depth (toward / away from you)" data-tip-side="top">
        <span>Depth</span>
        <input
          type="range"
          min={-5}
          max={5}
          step={0.1}
          value={depth}
          onChange={(e) => app.set({ depth: +e.target.value })}
          onDoubleClick={() => app.set({ depth: 0 })}
          style={{ ['--p' as string]: `${((depth + 5) / 10) * 100}%` }}
        />
        <output>{depth > 0 ? '+' : ''}{depth.toFixed(1)}</output>
      </label>
      <div className="swatches" role="radiogroup" aria-label="Colour">
        {palette.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={c === color}
            aria-label={c}
            className={`swatch${c.toLowerCase() === color.toLowerCase() ? ' on' : ''}`}
            style={{ background: c }}
            onClick={() => app.set({ color: c })}
            onContextMenu={(e) => {
              if (!custom.includes(c)) return;
              e.preventDefault();
              app.set({ customColors: custom.filter((x) => x !== c) });
            }}
          />
        ))}
        <button type="button" className="swatch add" aria-label="Add custom colour" onClick={() => addRef.current?.click()}>
          <Plus size={18} />
        </button>
        <input
          ref={addRef}
          className="hidden-color"
          type="color"
          defaultValue="#ffffff"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const c = e.target.value;
            const next = custom.filter((x) => x !== c).concat([c]).slice(-4);
            app.set({ color: c, customColors: next });
          }}
        />
      </div>
    </footer>
  );
}
