import {
  BoxGeometry, BufferGeometry, Float32BufferAttribute, CatmullRomCurve3, Color, CylinderGeometry, EdgesGeometry, Group,
  LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, Object3D, SphereGeometry, TubeGeometry, Vector3,
  type Material,
} from 'three';
import type { Item, ShapeItem, StrokeItem } from './types';

let RADIAL = 10;
/** Fewer tube sides on weak devices. */
export function setGeometryQuality(low: boolean) {
  RADIAL = low ? 6 : 10;
}

export function strokeMaterial(color: string) {
  const c = new Color(color);
  return new MeshStandardMaterial({
    color: c,
    emissive: c,
    emissiveIntensity: 0.55,
    roughness: 0.35,
    metalness: 0.05,
  });
}

/** Tube geometry along points (with rounded caps). Handles 1-point "dots". */
export function buildTubeGroup(points: Vector3[], radius: number, material: Material): Group {
  const g = new Group();
  const capGeo = new SphereGeometry(radius, RADIAL, RADIAL < 8 ? 5 : 8);
  if (points.length < 2 || points[0].distanceToSquared(points[points.length - 1]) < 1e-10 && points.length < 3) {
    const dot = new Mesh(capGeo, material);
    dot.position.copy(points[0] ?? new Vector3());
    g.add(dot);
    return g;
  }
  const curve = new CatmullRomCurve3(points, false, 'centripetal');
  const segments = Math.min(RADIAL < 8 ? 1200 : 2400, Math.max(4, points.length * (RADIAL < 8 ? 1 : 2)));
  const tube = new Mesh(new TubeGeometry(curve, segments, radius, RADIAL, false), material);
  g.add(tube);
  const a = new Mesh(capGeo, material);
  a.position.copy(points[0]);
  const b = new Mesh(capGeo, material);
  b.position.copy(points[points.length - 1]);
  g.add(a, b);
  return g;
}

export function flatToVectors(flat: number[]): Vector3[] {
  const out: Vector3[] = [];
  for (let i = 0; i + 2 < flat.length; i += 3) out.push(new Vector3(flat[i], flat[i + 1], flat[i + 2]));
  return out;
}

function buildStroke(item: StrokeItem): Object3D {
  return buildTubeGroup(flatToVectors(item.points), item.width, strokeMaterial(item.color));
}

const UNIT_GEOS = {
  cube: () => new BoxGeometry(1, 1, 1),
  sphere: () => new SphereGeometry(0.5, 40, 24),
  cylinder: () => new CylinderGeometry(0.5, 0.5, 1, 48, 1),
};
const EDGE_GEOS = {
  cube: () => new EdgesGeometry(new BoxGeometry(1, 1, 1)),
  sphere: () => sphereWire(),
  cylinder: () => cylinderWire(),
};

function sphereWire(): BufferGeometry {
  // A few latitude/longitude rings — reads as a clean "globe" wireframe.
  const pts: number[] = [];
  const seg = 64;
  const ring = (fn: (t: number) => [number, number, number]) => {
    for (let i = 0; i < seg; i++) {
      pts.push(...fn((i / seg) * Math.PI * 2), ...fn(((i + 1) / seg) * Math.PI * 2));
    }
  };
  for (const lat of [-0.6, 0, 0.6]) {
    const r = 0.5 * Math.cos(lat);
    const y = 0.5 * Math.sin(lat);
    ring((t) => [Math.cos(t) * r, y, Math.sin(t) * r]);
  }
  for (const lon of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
    ring((t) => [Math.cos(t) * 0.5 * Math.cos(lon), Math.sin(t) * 0.5, Math.cos(t) * 0.5 * Math.sin(lon)]);
  }
  return finalizeLines(new BufferGeometry(), pts);
}

function cylinderWire(): BufferGeometry {
  const pts: number[] = [];
  const seg = 64;
  for (const y of [-0.5, 0.5]) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const b = ((i + 1) / seg) * Math.PI * 2;
      pts.push(Math.cos(a) * 0.5, y, Math.sin(a) * 0.5, Math.cos(b) * 0.5, y, Math.sin(b) * 0.5);
    }
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pts.push(Math.cos(a) * 0.5, -0.5, Math.sin(a) * 0.5, Math.cos(a) * 0.5, 0.5, Math.sin(a) * 0.5);
  }
  return finalizeLines(new BufferGeometry(), pts);
}

function finalizeLines(g: BufferGeometry, pts: number[]) {
  g.setAttribute('position', new Float32BufferAttribute(pts, 3));
  return g;
}

export function buildShapeObject(shape: ShapeItem['shape'], color: string): Group {
  const c = new Color(color);
  const g = new Group();
  const fill = new Mesh(
    UNIT_GEOS[shape](),
    new MeshStandardMaterial({
      color: c,
      emissive: c,
      emissiveIntensity: 0.12,
      roughness: 0.5,
      metalness: 0.1,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  );
  const edges = new LineSegments(EDGE_GEOS[shape](), new LineBasicMaterial({ color: c.clone().multiplyScalar(1.6) }));
  g.add(fill, edges);
  return g;
}

function buildShape(item: ShapeItem): Object3D {
  const g = buildShapeObject(item.shape, item.color);
  for (const child of g.children) child.scale.set(item.size[0], item.size[1], item.size[2]);
  return g;
}

/** Build the renderable object for an item (wrapped in a transform group). */
export function buildItem(item: Item): Object3D {
  const inner = item.kind === 'stroke' ? buildStroke(item) : buildShape(item);
  const root = new Group();
  root.add(inner);
  applyTransform(root, item);
  root.userData.itemId = item.id;
  root.traverse((o) => (o.userData.itemId = item.id));
  return root;
}

export function applyTransform(obj: Object3D, item: Item) {
  const t = item.transform;
  obj.position.set(t.p[0], t.p[1], t.p[2]);
  obj.quaternion.set(t.q[0], t.q[1], t.q[2], t.q[3]);
  obj.scale.setScalar(t.s);
  obj.updateMatrixWorld(true);
}

export function disposeObject(obj: Object3D) {
  const geos = new Set<BufferGeometry>();
  const mats = new Set<Material>();
  obj.traverse((o) => {
    const m = o as Mesh;
    if (m.geometry) geos.add(m.geometry);
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => mats.add(x));
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
}
