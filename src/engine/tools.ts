import { Box3, CatmullRomCurve3, Group, Quaternion, Vector3, type Object3D } from 'three';
import type { Engine, ScreenPoint } from './Engine';
import { buildShapeObject, buildTubeGroup, disposeObject, strokeMaterial } from './builders';
import { doc } from '../state/doc';
import { app, sizeToRadius } from '../state/store';
import { uid, type Item, type ShapeItem, type StrokeItem } from './types';

/** A screen-space input sample. `depth` is an extra world offset toward the viewer. */
export interface Sample extends ScreenPoint {
  depth?: number;
}

export interface Session {
  readonly kind: 'draw' | 'erase' | 'shape' | 'select';
  move(p: Sample): void;
  end(): void;
  /** Optional two-handed manipulation hooks (used while grabbing). */
  rotate?(dYaw: number, dPitch: number): void;
  scale?(factor: number): void;
}

const round = (n: number) => Math.round(n * 1e4) / 1e4;

// ------------------------------------------------------------------ Draw
class StrokeSession implements Session {
  readonly kind = 'draw';
  private raw: Vector3[] = [];
  private lastScreen: ScreenPoint | null = null;
  private liveObj: Object3D | null = null;
  private frozen: Object3D[] = [];
  private tailStart = 0;
  private material;
  private radius: number;
  private color: string;
  private baseDepth: number;

  constructor(private engine: Engine, p: Sample) {
    const s = app.get();
    this.color = s.color;
    this.radius = sizeToRadius(s.size);
    this.baseDepth = s.depth;
    this.material = strokeMaterial(this.color);
    this.add(p, true);
  }

  private add(p: Sample, force = false) {
    if (!force && this.lastScreen) {
      const dx = p.x - this.lastScreen.x;
      const dy = p.y - this.lastScreen.y;
      if (dx * dx + dy * dy < 2.25 && !p.depth) return;
    }
    this.lastScreen = { x: p.x, y: p.y };
    this.raw.push(this.engine.drawingPoint(p, this.baseDepth + (p.depth ?? 0)));
    this.rebuild();
  }

  /** Only the tail is rebuilt per point; older chunks are frozen (O(1) per sample). */
  private rebuild() {
    const tail = this.raw.slice(this.tailStart);
    if (this.liveObj) {
      this.engine.live.remove(this.liveObj);
      this.liveObj.traverse((o) => (o as { geometry?: { dispose(): void } }).geometry?.dispose());
    }
    this.liveObj = buildTubeGroup(tail, this.radius, this.material);
    this.engine.live.add(this.liveObj);
    if (tail.length >= 40) {
      this.frozen.push(this.liveObj);
      this.liveObj = null;
      this.tailStart = this.raw.length - 2; // overlap keeps the joint continuous
    }
    this.engine.requestRender();
  }

  move(p: Sample) {
    this.add(p);
  }

  end() {
    for (const o of this.frozen.concat(this.liveObj ? [this.liveObj] : [])) {
      this.engine.live.remove(o);
      o.traverse((x) => (x as { geometry?: { dispose(): void } }).geometry?.dispose());
    }
    this.material.dispose();
    this.frozen = [];
    this.liveObj = null;
    if (!this.raw.length) return;
    let pts = this.raw;
    if (pts.length >= 2) {
      const curve = new CatmullRomCurve3(pts, false, 'centripetal');
      const len = curve.getLength();
      if (len < this.radius * 0.6) pts = [pts[0]];
      else {
        const spacing = Math.max(0.02, this.radius * 0.6);
        const n = Math.min(4000, Math.max(2, Math.ceil(len / spacing)));
        pts = curve.getSpacedPoints(n);
      }
    }
    const c = new Vector3();
    pts.forEach((v) => c.add(v));
    c.divideScalar(pts.length);
    const flat: number[] = [];
    for (const v of pts) flat.push(round(v.x - c.x), round(v.y - c.y), round(v.z - c.z));
    const item: StrokeItem = {
      id: uid(),
      kind: 'stroke',
      color: this.color,
      width: this.radius,
      points: flat,
      transform: { p: [round(c.x), round(c.y), round(c.z)], q: [0, 0, 0, 1], s: 1 },
    };
    doc.add(item);
  }
}

// ------------------------------------------------------------------ Erase
export function eraserRadiusPx(size: number) {
  return 10 + size * 1.4;
}

class EraseSession implements Session {
  readonly kind = 'erase';
  private last: ScreenPoint | null = null;
  private radius: number;

  constructor(private engine: Engine, p: Sample) {
    this.radius = eraserRadiusPx(app.get().size);
    doc.begin();
    this.move(p);
  }

  move(p: Sample) {
    const samples: ScreenPoint[] = [];
    if (this.last) {
      const dx = p.x - this.last.x;
      const dy = p.y - this.last.y;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (this.radius * 0.5)));
      for (let i = 1; i <= steps; i++) samples.push({ x: this.last.x + (dx * i) / steps, y: this.last.y + (dy * i) / steps });
    } else samples.push({ x: p.x, y: p.y });
    this.last = { x: p.x, y: p.y };
    const next = eraseItems(this.engine, doc.items, samples, this.radius);
    if (next !== doc.items) {
      doc.commit(next);
      const sel = app.get().selectedId;
      if (sel && !next.some((i) => i.id === sel)) app.set({ selectedId: null });
    }
  }

  end() {
    doc.end();
  }
}

const tmpBox = new Box3();
const tmpV = new Vector3();

/** Remove erased geometry; strokes are split where the eraser passes. */
export function eraseItems(engine: Engine, items: Item[], samples: ScreenPoint[], radius: number): Item[] {
  let changed = false;
  const out: Item[] = [];
  const wpp = engine.worldPerPixel();
  for (const item of items) {
    const obj = engine.getObject(item.id);
    if (!obj) {
      out.push(item);
      continue;
    }
    // Quick reject using projected bounds.
    tmpBox.copy(engine.worldBox(obj));
    const corners = boxCorners(tmpBox).map((c) => engine.toScreen(c));
    const minX = Math.min(...corners.map((c) => c.x)) - radius;
    const maxX = Math.max(...corners.map((c) => c.x)) + radius;
    const minY = Math.min(...corners.map((c) => c.y)) - radius;
    const maxY = Math.max(...corners.map((c) => c.y)) + radius;
    if (!samples.some((s) => s.x >= minX && s.x <= maxX && s.y >= minY && s.y <= maxY)) {
      out.push(item);
      continue;
    }
    if (item.kind === 'shape') {
      if (samples.some((s) => engine.hitsObject(s, obj))) {
        changed = true;
        continue;
      }
      out.push(item);
      continue;
    }
    const r = radius + (item.width * item.transform.s) / wpp;
    const r2 = r * r;
    const pts = item.points;
    const n = pts.length / 3;
    const keep = new Array<boolean>(n);
    let removed = 0;
    for (let i = 0; i < n; i++) {
      tmpV.set(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]).applyMatrix4(obj.matrixWorld);
      const sp = engine.toScreen(tmpV);
      let hit = false;
      if (sp.z < 1) {
        for (const s of samples) {
          const dx = s.x - sp.x;
          const dy = s.y - sp.y;
          if (dx * dx + dy * dy <= r2) {
            hit = true;
            break;
          }
        }
      }
      keep[i] = !hit;
      if (hit) removed++;
    }
    if (!removed) {
      out.push(item);
      continue;
    }
    changed = true;
    if (removed === n) continue;
    // Split into runs of kept points.
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 6) out.push({ ...item, id: uid(), points: run });
      run = [];
    };
    for (let i = 0; i < n; i++) {
      if (keep[i]) run.push(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]);
      else flush();
    }
    flush();
  }
  return changed ? out : items;
}

function boxCorners(b: Box3) {
  const out: Vector3[] = [];
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) out.push(new Vector3(x, y, z));
  return out;
}

// ------------------------------------------------------------------ Shape
class ShapeSession implements Session {
  readonly kind = 'shape';
  private center: Vector3;
  private preview: Group;
  private sizeV = 1.5;
  private dragged = false;
  private depth: number;
  private start: ScreenPoint;

  constructor(private engine: Engine, p: Sample) {
    const s = app.get();
    this.depth = s.depth;
    this.start = { x: p.x, y: p.y };
    this.center = engine.drawingPoint(p, this.depth + (p.depth ?? 0));
    this.preview = buildShapeObject(s.shape, s.color);
    this.preview.position.copy(this.center);
    this.preview.scale.setScalar(this.sizeV);
    engine.live.add(this.preview);
    engine.requestRender();
  }

  move(p: Sample) {
    if (!this.dragged && Math.hypot(p.x - this.start.x, p.y - this.start.y) < 6) return;
    this.dragged = true;
    const q = this.engine.pointOnPlane(p, this.center);
    this.sizeV = Math.max(0.2, q.distanceTo(this.center) * 2);
    this.preview.scale.setScalar(this.sizeV);
    this.engine.requestRender();
  }

  end() {
    this.engine.live.remove(this.preview);
    disposeObject(this.preview);
    const s = app.get();
    const c = this.center;
    const size = round(this.sizeV);
    const item: ShapeItem = {
      id: uid(),
      kind: 'shape',
      shape: s.shape,
      color: s.color,
      size: [size, size, size],
      transform: { p: [round(c.x), round(c.y), round(c.z)], q: [0, 0, 0, 1], s: 1 },
    };
    doc.add(item);
    this.engine.requestRender();
  }
}

// ------------------------------------------------------------------ Select / move
class MoveSession implements Session {
  readonly kind = 'select';
  private obj: Object3D | undefined;
  private startPos = new Vector3();
  private startHit = new Vector3();
  private changed = false;

  constructor(private engine: Engine, p: Sample, private id: string | null) {
    app.set({ selectedId: id });
    engine.setSelected(id);
    if (!id) return;
    this.obj = engine.getObject(id);
    if (!this.obj) return;
    this.startPos.copy(this.obj.position);
    this.startHit.copy(engine.pointOnPlane(p, this.obj.position));
  }

  move(p: Sample) {
    if (!this.obj) return;
    const hit = this.engine.pointOnPlane(p, this.startPos);
    this.obj.position.copy(this.startPos).add(hit.sub(this.startHit));
    this.obj.updateMatrixWorld(true);
    this.changed = true;
    this.engine.requestRender();
  }

  rotate(dYaw: number, dPitch: number) {
    if (!this.obj) return;
    const cam = this.engine.rig.camera;
    const up = new Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const right = new Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const q = new Quaternion().setFromAxisAngle(up, dYaw).multiply(new Quaternion().setFromAxisAngle(right, dPitch));
    this.obj.quaternion.premultiply(q);
    this.obj.updateMatrixWorld(true);
    this.changed = true;
    this.engine.requestRender();
  }

  scale(factor: number) {
    if (!this.obj) return;
    const s = Math.min(20, Math.max(0.05, this.obj.scale.x * factor));
    this.obj.scale.setScalar(s);
    this.obj.updateMatrixWorld(true);
    this.changed = true;
    this.engine.requestRender();
  }

  end() {
    if (!this.obj || !this.id || !this.changed) return;
    const o = this.obj;
    doc.update(this.id, (it) => ({
      ...it,
      transform: {
        p: [round(o.position.x), round(o.position.y), round(o.position.z)],
        q: [o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w],
        s: round(o.scale.x),
      },
    }));
  }
}

export type ActionKind = Session['kind'];

export function beginSession(engine: Engine, kind: ActionKind, p: Sample): Session {
  switch (kind) {
    case 'draw':
      return new StrokeSession(engine, p);
    case 'erase':
      return new EraseSession(engine, p);
    case 'shape':
      return new ShapeSession(engine, p);
    case 'select':
      return new MoveSession(engine, p, engine.pick(p));
  }
}

export function toolToAction(): ActionKind {
  return app.get().tool;
}
