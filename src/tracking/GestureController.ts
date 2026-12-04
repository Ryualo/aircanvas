import type { Engine } from '../engine/Engine';
import { beginSession, eraserRadiusPx, type Session } from '../engine/tools';
import { app, toast, type HandInfo } from '../state/store';
import { classify, features, GestureStabilizer, type GestureName, type P3 } from './gestures';
import { OneEuro } from './OneEuro';
import type { RawHand } from './HandTracker';
import type { Overlay, OverlayHand } from './overlay';
import { HandUI } from './HandUI';

type Side = 'left' | 'right';

/** Fraction of the camera frame trimmed at each edge so you needn't reach the borders. */
const MARGIN_X = 0.12;
const MARGIN_Y = 0.12;
const LOST_MS = 260;
const ROTATE_GAIN = 0.0062; // radians per pixel
const ZOOM_GAIN = 0.0042; // per pixel of vertical fist movement
const JITTER_PX = 0.6; // soft dead-zone that hides tracking tremor when holding still
const PAN_GAIN = 1.6;
const GRAB_GRACE_MS = 250; // keep a fist-grab alive through brief misreads
const DEPTH_GAIN = 9; // world units per 100% hand-size change
const DEPTH_DEADZONE = 0.04;

interface HandRuntime {
  side: Side;
  stab: GestureStabilizer;
  fs: OneEuro;
  display: { x: number; y: number }[];
  lmf: OneEuro[]; // one filter per landmark coordinate: skeleton and pointer stay locked together
  cursor: { x: number; y: number };
  anchor: { x: number; y: number } | null; // last position for delta gestures
  lastSeen: number;
  lastNorm: { x: number; y: number };
  session: Session | null;
  startScale: number;
  scale: number;
  gesture: GestureName;
  // Palm centre, filtered separately: used for pan / rotate / zoom so the
  // reference point never jumps when the pose changes.
  px: OneEuro;
  py: OneEuro;
  palm: { x: number; y: number };
  palmAnchor: { x: number; y: number } | null;
  pinchBlockUntil: number;
  uiPinch: boolean;
  grab: { x: number; y: number } | null; // palm position where the fist grab began
  grabLostAt: number;
  dwell: number | null;
}

const soft = (d: number) => Math.sign(d) * Math.max(0, Math.abs(d) - JITTER_PX);

function newRuntime(side: Side): HandRuntime {
  return {
    side,
    stab: new GestureStabilizer(),
    fs: new OneEuro(0.8, 0.5),
    display: [],
    lmf: Array.from({ length: 42 }, () => (side === 'left' ? new OneEuro(1.4, 0.02) : new OneEuro(1.5, 0.012))),
    cursor: { x: 0, y: 0 },
    anchor: null,
    lastSeen: -1e9,
    lastNorm: { x: 0.5, y: 0.5 },
    session: null,
    startScale: 1,
    scale: 1,
    gesture: 'none',
    px: new OneEuro(side === 'left' ? 1.2 : 1.0, side === 'left' ? 0.03 : 0.02),
    py: new OneEuro(side === 'left' ? 1.2 : 1.0, side === 'left' ? 0.03 : 0.02),
    palm: { x: 0, y: 0 },
    palmAnchor: null,
    pinchBlockUntil: 0,
    uiPinch: false,
    grab: null,
    grabLostAt: 0,
    dwell: null,
  };
}
/** After a fist or two-finger pose, briefly ignore pinches (fingers pass through one when uncurling). */
const PINCH_BLOCK_MS = 320;

const RIGHT_LABELS: Record<GestureName, string> = {
  none: '',
  pinch: 'Draw',
  erase: 'Erase',
  fist: 'Move canvas',
  open: 'Paused',
  point: 'Pointer',
};
const TOOL_LABELS = { draw: 'Draw', shape: 'Place shape', select: 'Grab', erase: 'Erase' } as const;

/**
 * Turns per-hand landmark streams into workspace actions. Each hand has its own
 * filters, stabilizer and session, so both hands work at the same time.
 */
export class GestureController {
  private hands: Record<Side, HandRuntime> = { left: newRuntime('left'), right: newRuntime('right') };
  private warned2d = false;
  readonly ui = { left: new HandUI(), right: new HandUI() };

  constructor(private engine: Engine, private overlay: Overlay) {}

  handle(raw: RawHand[], t: number, videoAspect: number) {
    const assigned = this.assign(raw, t);
    for (const side of ['left', 'right'] as Side[]) {
      const h = this.hands[side];
      const data = assigned[side];
      if (data) {
        h.lastSeen = t;
        this.update(h, data, t, videoAspect);
      } else if (t - h.lastSeen > LOST_MS && h.gesture !== 'none') {
        this.release(h);
      }
    }
    this.publish(t);
  }

  reset() {
    for (const h of Object.values(this.hands)) this.release(h);
    this.overlay.setHands([]);
    app.set({ hands: { left: null, right: null } });
  }

  // -------------------------------------------------------------- side assignment
  /**
   * Decide which physical hand each detection is. MediaPipe's left/right label
   * is unreliable for some poses (a fist looks the same either way), so a hand
   * that was just tracked keeps its identity by position; the label is only
   * used for hands that weren't seen a moment ago.
   */
  private assign(raw: RawHand[], t: number): Partial<Record<Side, RawHand>> {
    const swap = app.get().swapHands;
    const labelSide = (h: RawHand): Side => ((h.label === 'Right') !== swap ? 'right' : 'left');
    const pos = (h: RawHand) => ({ x: 1 - h.landmarks[0].x, y: h.landmarks[0].y });
    const recent = (s: Side) => t - this.hands[s].lastSeen < 700;
    const dist = (h: RawHand, s: Side) => {
      const a = pos(h);
      const b = this.hands[s].lastNorm;
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const out: Partial<Record<Side, RawHand>> = {};
    if (raw.length >= 2) {
      const [a, b] = raw;
      if (recent('left') && recent('right')) {
        // Keep identities: pick the pairing with the least total movement.
        const keep = dist(a, 'left') + dist(b, 'right');
        const flip = dist(a, 'right') + dist(b, 'left');
        out.left = keep <= flip ? a : b;
        out.right = keep <= flip ? b : a;
      } else if (labelSide(a) !== labelSide(b)) {
        out[labelSide(a)] = a;
        out[labelSide(b)] = b;
      } else {
        const [l, r] = pos(a).x < pos(b).x ? [a, b] : [b, a];
        out.left = l;
        out.right = r;
      }
    } else if (raw.length === 1) {
      const h = raw[0];
      let side = labelSide(h);
      const tracked = (['left', 'right'] as Side[]).filter((s) => recent(s) && dist(h, s) < 0.25);
      if (tracked.length) side = tracked.sort((x, y) => dist(h, x) - dist(h, y))[0];
      out[side] = h;
    }
    return out;
  }

  // -------------------------------------------------------------- per-hand update
  private toScreen(x: number, y: number) {
    const W = this.engine.width;
    const H = this.engine.height;
    return {
      x: ((1 - x - MARGIN_X) / (1 - 2 * MARGIN_X)) * W,
      y: ((y - MARGIN_Y) / (1 - 2 * MARGIN_Y)) * H,
    };
  }

  private update(h: HandRuntime, data: RawHand, t: number, aspect: number) {
    const lm = data.landmarks;
    const iso: P3[] = lm.map((p) => ({ x: p.x * aspect, y: p.y, z: p.z * aspect }));
    const f = features(iso);
    let raw = classify(f, h.stab.current);
    const cur = h.stab.current;
    if (raw === 'pinch' && cur !== 'pinch' && (cur === 'fist' || cur === 'erase' || t < h.pinchBlockUntil)) raw = 'point';
    const gesture = h.stab.update(raw);
    if ((h.gesture === 'fist' || h.gesture === 'erase') && gesture !== h.gesture) h.pinchBlockUntil = t + PINCH_BLOCK_MS;
    h.lastNorm = { x: 1 - lm[0].x, y: lm[0].y };

    // Filter every landmark the same way, then derive the pointer from the
    // filtered skeleton, so the ring sits exactly on the drawn fingertip.
    const pts = lm.map((p, i) => {
      const q = this.toScreen(p.x, p.y);
      return { x: h.lmf[i * 2].filter(q.x, t), y: h.lmf[i * 2 + 1].filter(q.y, t) };
    });
    h.display = pts;
    // Pointer = index fingertip, always. (Blending toward the thumb made the
    // pointer slide sideways as the thumb snapped in for a pinch.)
    h.cursor = { ...pts[8] };
    const palm = { x: (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5, y: (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5 };
    const ps = this.toScreen(palm.x, palm.y);
    h.palm = { x: h.px.filter(ps.x, t), y: h.py.filter(ps.y, t) };
    h.scale = h.fs.filter(f.scale, t);

    if (gesture !== h.gesture) this.transition(h, gesture);
    this.act(h);
    if (h.side === 'right') this.updateGrab(h, t);
    const ui = this.ui[h.side];
    ui.enabled = app.get().dwellClick;
    h.dwell = !h.session && !h.uiPinch ? ui.update(this.client(h.cursor), gesture === 'point', t) : null;
  }

  /** Right fist = grab the canvas: it follows your hand's movement since the grab started. */
  private updateGrab(h: HandRuntime, t: number) {
    const rig = this.engine.rig;
    if (h.gesture === 'fist') {
      if (!h.grab) {
        h.grab = { ...h.palm };
        rig.beginGrab();
      }
      h.grabLostAt = 0;
      rig.grabTo((h.palm.x - h.grab.x) * PAN_GAIN, (h.palm.y - h.grab.y) * PAN_GAIN, this.engine.height);
      this.engine.requestRender();
    } else if (h.grab) {
      if (!h.grabLostAt) h.grabLostAt = t;
      if (t - h.grabLostAt > GRAB_GRACE_MS || h.gesture === 'pinch' || h.gesture === 'erase') {
        h.grab = null;
        rig.endGrab();
      }
    }
  }

  private client(p: { x: number; y: number }) {
    const r = this.engine.container.getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  }

  private transition(h: HandRuntime, next: GestureName) {
    this.end(h);
    h.gesture = next;
    h.anchor = { ...h.cursor };
    h.palmAnchor = { ...h.palm };
    h.startScale = h.scale;
    // Either hand: a pinch while pointing at the interface clicks it.
    if (next === 'pinch' && this.ui[h.side].pinchStart(this.client(h.cursor))) {
      h.uiPinch = true;
      return;
    }
    if (h.side === 'right') {
      const p = this.clamped(h.cursor);
      if (next === 'pinch') h.session = beginSession(this.engine, app.get().tool === 'erase' ? 'erase' : app.get().tool, p);
      else if (next === 'erase') h.session = beginSession(this.engine, 'erase', p);
    } else if (next === 'pinch' && this.engine.rig.mode === '2d' && !this.warned2d && !this.grabbing()) {
      this.warned2d = true;
      toast('Rotation works in 3D — switch with the toggle at the top');
    }
  }

  private clamped(p: { x: number; y: number }) {
    return {
      x: Math.min(this.engine.width, Math.max(0, p.x)),
      y: Math.min(this.engine.height, Math.max(0, p.y)),
    };
  }

  private grabbing(): Session | null {
    const s = this.hands.right.session;
    return s && s.kind === 'select' && s.rotate ? s : null;
  }

  private act(h: HandRuntime) {
    const c = h.cursor;
    h.anchor = { ...c };
    const pa = h.palmAnchor ?? h.palm;
    const dx = h.palm.x - pa.x;
    const dy = h.palm.y - pa.y;
    h.palmAnchor = { ...h.palm };

    if (h.uiPinch) {
      this.ui[h.side].pinchMove(this.client(c));
      return;
    }
    if (h.side === 'right') {
      if (h.session) {
        let depth = 0;
        const s = app.get();
        if (h.session.kind === 'draw' && s.handDepth && s.mode === '3d') {
          const rel = h.scale / Math.max(1e-6, h.startScale) - 1;
          const dz = Math.abs(rel) < DEPTH_DEADZONE ? 0 : rel - Math.sign(rel) * DEPTH_DEADZONE;
          depth = dz * DEPTH_GAIN;
        }
        h.session.move({ ...this.clamped(c), depth });
      }
      return; // fist panning is handled by updateGrab()
    }

    // Left hand — pinch & drag rotates ("grab the world"), fist up/down zooms,
    // open hand rests. Pinch/fist are relaxed poses with a clear on/off.
    const sx = soft(dx);
    const sy = soft(dy);
    if (!sx && !sy) return;
    const grab = this.grabbing();
    if (h.gesture === 'pinch') {
      if (grab) grab.rotate!(sx * ROTATE_GAIN, sy * ROTATE_GAIN);
      else if (this.engine.rig.rotate(sx * ROTATE_GAIN, sy * ROTATE_GAIN)) this.engine.requestRender();
    } else if (h.gesture === 'fist' && sy) {
      const factor = Math.exp(-sy * ZOOM_GAIN);
      if (grab) grab.scale!(factor);
      else this.engine.rig.zoom(factor);
      this.engine.requestRender();
    }
  }

  private end(h: HandRuntime) {
    if (h.uiPinch) {
      this.ui[h.side].pinchEnd();
      h.uiPinch = false;
    }
    if (h.session) {
      h.session.end();
      h.session = null;
    }
  }

  private release(h: HandRuntime) {
    this.end(h);
    h.gesture = 'none';
    h.stab.reset();
    h.lmf.forEach((f) => f.reset());
    h.fs.reset();
    h.px.reset();
    h.py.reset();
    h.display = [];
    h.anchor = null;
    h.palmAnchor = null;
    h.dwell = null;
    if (h.grab) {
      h.grab = null;
      this.engine.rig.endGrab();
    }
    this.ui[h.side].clear();
  }

  // -------------------------------------------------------------- UI output
  private label(h: HandRuntime): string {
    if (h.uiPinch) return this.ui[h.side].adjusting ? 'Adjusting' : 'Click';
    if (h.gesture === 'point' && this.ui[h.side].adjusting) return 'Adjusting';
    if (h.gesture === 'point' && h.dwell !== null) return 'Hold to select';
    if (h.side === 'right') {
      if (h.gesture === 'pinch') return h.uiPinch ? 'Click' : TOOL_LABELS[app.get().tool];

      return RIGHT_LABELS[h.gesture];
    }
    const grab = !!this.grabbing();
    if (h.gesture === 'pinch') return grab ? 'Rotate object' : this.engine.rig.mode === '2d' ? 'Rotate (3D only)' : 'Rotate';
    if (h.gesture === 'fist') return grab ? 'Scale object' : `Zoom ${this.engine.rig.zoomPercent}%`;
    return 'Rest';
  }

  private publish(t: number) {
    const visible: OverlayHand[] = [];
    const info: Record<Side, HandInfo | null> = { left: null, right: null };
    const eraseRadius = eraserRadiusPx(app.get().size);
    for (const h of Object.values(this.hands)) {
      if (h.gesture === 'none' || !h.display.length || t - h.lastSeen > LOST_MS) continue;
      const label = this.label(h);
      visible.push({
        side: h.side,
        points: h.display,
        cursor: h.cursor,
        gesture: h.gesture,
        label: `${h.side === 'left' ? 'L' : 'R'} · ${label}`,
        eraseRadius,
        dwell: h.dwell,
      });
      info[h.side] = { gesture: h.gesture, action: label };
    }
    this.overlay.setHands(visible);
    const prev = app.get().hands;
    const same = (a: HandInfo | null, b: HandInfo | null) => a?.gesture === b?.gesture && a?.action === b?.action;
    if (!same(prev.left, info.left) || !same(prev.right, info.right)) app.set({ hands: info });
  }
}
