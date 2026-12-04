/** Tiny hand-skeleton glyphs (same 21-landmark topology as the live overlay). */
type Pt = [number, number];
const BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];
const TIPS = [4, 8, 12, 16, 20];

const thumbFolded: Pt[] = [[14, 34], [11, 29], [14, 27], [18, 26.5]];
const curledRingPinky: Pt[] = [[24, 22.5], [24, 17], [24, 21], [24, 24], [28, 24], [28.5, 19.5], [28, 22.5], [27.5, 25]];

const POSES: Record<'open' | 'fist' | 'pinch' | 'erase' | 'point', { pts: Pt[]; hot: number[] }> = {
  open: {
    pts: [[20, 38], [14, 34], [10, 29], [8, 24], [6, 20], [14, 22], [13, 15], [12.5, 10], [12, 6], [19, 21], [19, 13], [19, 8], [19, 3], [24, 22], [25, 15], [25.5, 10], [26, 6], [28, 24], [30, 19], [31, 15], [32, 11]],
    hot: [4, 8, 12, 16, 20],
  },
  fist: {
    pts: [[20, 38], ...thumbFolded, [14, 23], [14, 17], [15, 21], [15.5, 24], [19, 22], [19, 16], [19.5, 20], [20, 23.5], ...curledRingPinky],
    hot: [6, 10, 14, 18],
  },
  pinch: {
    pts: [[20, 38], [14, 34], [10, 29], [9, 24], [10, 19.5], [14, 22], [12, 15], [9.5, 14], [10, 18.5], [19, 21], [19.5, 13], [20, 8], [20.5, 4], [24, 22], [25.5, 15], [26.5, 10.5], [27, 7], [28, 24], [30.5, 19.5], [32, 16], [33, 13]],
    hot: [4, 8],
  },
  erase: {
    pts: [[20, 38], ...thumbFolded, [15, 22], [16, 14], [16.5, 9], [17, 5], [19.5, 21.5], [19.5, 13], [19.5, 8], [19.5, 3.5], ...curledRingPinky],
    hot: [8, 12],
  },
  point: {
    pts: [[20, 38], ...thumbFolded, [15, 22], [16, 14], [16.5, 9], [17, 5], [19, 22], [19, 16], [19.5, 20], [20, 23.5], ...curledRingPinky],
    hot: [8],
  },
};

export type GlyphKind = keyof typeof POSES;

export function GestureGlyph({ kind, active }: { kind: GlyphKind; active?: boolean }) {
  const { pts, hot } = POSES[kind];
  return (
    <svg viewBox="0 0 40 40" className={`glyph${active ? ' active' : ''}`} aria-hidden>
      <g className="bones">
        {BONES.map(([a, b], i) => (
          <line key={i} x1={pts[a][0]} y1={pts[a][1]} x2={pts[b][0]} y2={pts[b][1]} />
        ))}
      </g>
      {pts.map((p, i) =>
        TIPS.includes(i) || hot.includes(i) ? null : <circle key={i} cx={p[0]} cy={p[1]} r={0.9} className="joint" />,
      )}
      {pts.map((p, i) =>
        TIPS.includes(i) || hot.includes(i) ? (
          <circle key={`t${i}`} cx={p[0]} cy={p[1]} r={hot.includes(i) ? 1.9 : 1.3} className={hot.includes(i) ? 'hot' : 'tip'} />
        ) : null,
      )}
    </svg>
  );
}
