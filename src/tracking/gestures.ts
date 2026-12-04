/**
 * Hand-pose classification from MediaPipe's 21 landmarks.
 * Everything is normalized by hand size so it works at any distance, and
 * thresholds use hysteresis + a frame-count stabilizer to avoid flicker.
 */
export type GestureName = 'none' | 'pinch' | 'erase' | 'fist' | 'open' | 'point';

export interface P3 {
  x: number;
  y: number;
  z: number;
}

export interface Features {
  scale: number; // wrist → middle MCP distance
  pinch: number; // thumb tip ↔ index tip / scale
  gap: number; // index tip ↔ middle tip / scale
  thumbOut: number; // thumb tip ↔ index MCP / scale
  indexOut: number; // index tip ↔ palm centre / scale (small when curled into a fist)
  ext: [number, number, number, number]; // index, middle, ring, pinky: wrist→tip / wrist→pip
}

const FINGERS: [number, number][] = [
  [8, 6],
  [12, 10],
  [16, 14],
  [20, 18],
];

function dist(a: P3, b: P3) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** `lm` must be in an isotropic space (e.g. x*width, y*height, z*width). */
export function features(lm: P3[]): Features {
  const w = lm[0];
  const scale = Math.max(1e-6, dist(w, lm[9]));
  const ext = FINGERS.map(([tip, pip]) => dist(w, lm[tip]) / Math.max(1e-6, dist(w, lm[pip]))) as Features['ext'];
  const palm = [0, 5, 9, 13, 17].reduce(
    (acc, i) => ({ x: acc.x + lm[i].x / 5, y: acc.y + lm[i].y / 5, z: acc.z + lm[i].z / 5 }),
    { x: 0, y: 0, z: 0 },
  );
  return {
    scale,
    indexOut: dist(lm[8], palm) / scale,
    pinch: dist(lm[4], lm[8]) / scale,
    gap: dist(lm[8], lm[12]) / scale,
    thumbOut: dist(lm[4], lm[5]) / scale,
    ext,
  };
}

const EXT = 1.28; // finger clearly straight
const FOLD = 1.08; // finger clearly curled

export function classify(f: Features, prev: GestureName): GestureName {
  const [index, middle, ring, pinky] = f.ext;

  // Pinch: thumb + index tips together, index not curled into the palm (that's a fist).
  const pinchOn = prev === 'pinch' ? f.pinch < 0.42 && f.indexOut > 0.45 : f.pinch < 0.26 && f.indexOut > 0.55;
  if (pinchOn) return 'pinch';

  // Fist: all four fingers curled.
  const foldLim = prev === 'fist' ? FOLD + 0.07 : FOLD;
  if (index < foldLim && middle < foldLim && ring < foldLim && pinky < foldLim) return 'fist';

  // Erase: index + middle straight and held together, ring + pinky curled.
  const gapLim = prev === 'erase' ? 0.5 : 0.36;
  const extLim = prev === 'erase' ? EXT - 0.1 : EXT;
  if (index > extLim && middle > extLim && ring < FOLD + 0.1 && pinky < FOLD + 0.15 && f.gap < gapLim && f.pinch > 0.35) {
    return 'erase';
  }

  // Open palm: everything extended, thumb out.
  const openLim = prev === 'open' ? EXT - 0.1 : EXT;
  if (index > openLim && middle > openLim && ring > openLim && pinky > openLim - 0.05 && f.thumbOut > 0.4) return 'open';

  return 'point';
}

/** Require a new pose to persist for a few frames before switching to it. */
export class GestureStabilizer {
  current: GestureName = 'none';
  private candidate: GestureName = 'none';
  private count = 0;

  private needed(next: GestureName): number {
    if (next === 'pinch') return 2; // drawing should feel instant
    if (this.current === 'pinch') return 2; // …and releasing too
    if (next === 'point') return 3;
    return 3; // fist / open / erase — ~100 ms, avoids accidental switches
  }

  update(raw: GestureName): GestureName {
    if (raw === this.current) {
      this.candidate = raw;
      this.count = 0;
      return this.current;
    }
    if (raw === this.candidate) this.count++;
    else {
      this.candidate = raw;
      this.count = 1;
    }
    if (this.count >= this.needed(raw)) {
      this.current = raw;
      this.count = 0;
    }
    return this.current;
  }

  reset() {
    this.current = 'none';
    this.candidate = 'none';
    this.count = 0;
  }
}
