import {
  ACESFilmicToneMapping, Box3, Box3Helper, Color, DirectionalLight, Group, HalfFloatType, HemisphereLight,
  Object3D, Plane, Raycaster, Scene, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CameraRig } from './CameraRig';
import { applyTransform, buildItem, disposeObject, setGeometryQuality } from './builders';
import { createGrid } from './grid';
import type { Item, ViewMode } from './types';

interface Entry {
  item: Item;
  obj: Object3D;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * Owns the Three.js scene. 2D and 3D are the same scene and the same artwork;
 * only the camera perspective changes.
 */
export class Engine {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly rig: CameraRig;
  readonly art = new Group();
  readonly live = new Group();
  private helpers = new Group();
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private glow = true;
  private entries = new Map<string, Entry>();
  private floor = createGrid('xz');
  private back = createGrid('xy');
  private showGrid = true;
  private selBox = new Box3Helper(new Box3(), new Color('#ececee'));
  private selectedId: string | null = null;
  private dirty = true;
  private raf = 0;
  private last = performance.now();
  private raycaster = new Raycaster();
  width = 1;
  height = 1;
  private lowPower = false;
  private maxRatio = Math.min(window.devicePixelRatio, 2);
  private ratio = this.maxRatio;
  private slowFrames = 0;
  private fastFrames = 0;
  private lastRender = 0;
  /** Called every animation frame before rendering. */
  onFrame: ((dt: number) => void) | null = null;

  constructor(readonly container: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.className = 'gl-canvas';
    container.appendChild(this.renderer.domElement);

    this.scene.background = new Color('#0b0b0c');
    this.rig = new CameraRig(1);
    this.scene.add(new HemisphereLight('#c9c3ff', '#120f1f', 1.4));
    const sun = new DirectionalLight('#ffffff', 1.6);
    sun.position.set(4, 8, 6);
    this.scene.add(sun);
    this.rig.camera.add(new DirectionalLight('#b6a6ff', 0.6)); // headlight
    this.scene.add(this.rig.camera);

    this.floor.mesh.position.y = -3.5;
    this.back.mesh.position.z = -0.02;
    this.selBox.visible = false;
    (this.selBox.material as { depthTest?: boolean }).depthTest = false;
    this.selBox.renderOrder = 10;
    this.helpers.add(this.floor.mesh, this.back.mesh, this.selBox);
    this.scene.add(this.helpers, this.art, this.live);

    const rt = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 2 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.rig.camera));
    this.bloom = new UnrealBloomPass(new Vector2(1, 1), 0.32, 0.35, 0.3);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.raycaster.params.Line = { threshold: 0.06 };
    this.resize();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  // ---------------------------------------------------------------- lifecycle
  resize() {
    const r = this.container.getBoundingClientRect();
    this.width = Math.max(1, r.width);
    this.height = Math.max(1, r.height);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(this.width, this.height);
    this.bloom.resolution.set(this.width / 3, this.height / 3);
    this.rig.camera.aspect = this.width / this.height;
    this.rig.camera.updateProjectionMatrix();
    this.requestRender();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    for (const e of this.entries.values()) disposeObject(e.obj);
    this.entries.clear();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  requestRender() {
    this.dirty = true;
  }

  private loop(now: number) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.onFrame?.(dt);
    if (this.rig.update(dt)) this.dirty = true;
    if (this.updateGrids(dt)) this.dirty = true;
    if (!this.dirty) return;
    this.dirty = false;
    this.updateSelectionBox();
    this.render();
    this.adaptResolution(now);
  }

  /** Drop render resolution while frames are slow; recover when there's headroom. */
  private adaptResolution(now: number) {
    const gap = now - this.lastRender;
    this.lastRender = now;
    if (gap > 100) return; // idle period, not a continuous animation
    if (gap > 26) {
      this.slowFrames++;
      this.fastFrames = 0;
    } else if (gap < 18) {
      this.fastFrames++;
      this.slowFrames = Math.max(0, this.slowFrames - 1);
    }
    const floor = this.lowPower ? 0.6 : 0.75;
    if (this.slowFrames > 40 && this.ratio > floor) {
      this.ratio = Math.max(floor, this.ratio - 0.25);
      this.slowFrames = 0;
      this.resize();
    } else if (this.fastFrames > 240 && this.ratio < this.maxRatio) {
      this.ratio = Math.min(this.maxRatio, this.ratio + 0.25);
      this.fastFrames = 0;
      this.resize();
    }
  }

  setLowPower(on: boolean) {
    this.lowPower = on;
    this.maxRatio = on ? 1 : Math.min(window.devicePixelRatio, 2);
    this.ratio = this.maxRatio;
    setGeometryQuality(on);
    this.renderer.shadowMap.enabled = false;
    this.resize();
  }

  private render() {
    if (this.glow && !this.lowPower) this.composer.render();
    else this.renderer.render(this.scene, this.rig.camera);
  }

  private updateGrids(dt: number) {
    const is3d = this.rig.mode === '3d';
    const k = 1 - Math.exp(-dt * 8);
    let changed = false;
    const t = this.rig.target;
    for (const [grid, goal] of [
      [this.floor, this.showGrid && is3d ? 0.4 : 0],
      [this.back, this.showGrid && !is3d ? 0.16 : 0],
    ] as const) {
      const u = grid.mat.uniforms.uOpacity;
      if (Math.abs(u.value - goal) > 0.002) {
        u.value += (goal - u.value) * k;
        changed = true;
      } else u.value = goal;
      grid.mesh.visible = u.value > 0.003;
    }
    this.floor.mat.uniforms.uCenter.value = [t.x, t.z];
    this.back.mat.uniforms.uCenter.value = [t.x, t.y];
    this.back.mesh.position.x = t.x;
    this.back.mesh.position.y = t.y;
    this.floor.mesh.position.x = t.x;
    this.floor.mesh.position.z = t.z;
    return changed;
  }

  // ---------------------------------------------------------------- settings
  setMode(mode: ViewMode) {
    this.rig.setMode(mode);
    this.requestRender();
  }
  setGlow(on: boolean) {
    this.glow = on;
    this.requestRender();
  }
  setGrid(on: boolean) {
    this.showGrid = on;
    this.requestRender();
  }

  // ---------------------------------------------------------------- document sync
  sync(items: Item[]) {
    const seen = new Set<string>();
    for (const item of items) {
      seen.add(item.id);
      const e = this.entries.get(item.id);
      if (e && e.item === item) continue;
      if (e) {
        // Transform-only change → just move the object.
        if (sameGeometry(e.item, item)) {
          applyTransform(e.obj, item);
          e.item = item;
          continue;
        }
        this.art.remove(e.obj);
        disposeObject(e.obj);
      }
      const obj = buildItem(item);
      this.art.add(obj);
      this.entries.set(item.id, { item, obj });
    }
    for (const [id, e] of this.entries) {
      if (!seen.has(id)) {
        this.art.remove(e.obj);
        disposeObject(e.obj);
        this.entries.delete(id);
      }
    }
    this.requestRender();
  }

  private boxes = new WeakMap<Object3D, { m: number[]; box: Box3 }>();
  /** World bounds, cached until the object's matrix changes. */
  worldBox(obj: Object3D): Box3 {
    const m = obj.matrixWorld.elements;
    const c = this.boxes.get(obj);
    if (c && c.m.every((v, i) => v === m[i])) return c.box;
    const box = new Box3().setFromObject(obj);
    this.boxes.set(obj, { m: Array.from(m), box });
    return box;
  }

  getObject(id: string) {
    return this.entries.get(id)?.obj;
  }
  getEntries() {
    return this.entries;
  }

  setSelected(id: string | null) {
    this.selectedId = id;
    this.requestRender();
  }

  private updateSelectionBox() {
    const obj = this.selectedId ? this.getObject(this.selectedId) : undefined;
    this.selBox.visible = !!obj;
    if (obj) {
      obj.updateMatrixWorld(true);
      this.selBox.box.setFromObject(obj).expandByScalar(0.06);
    }
  }

  // ---------------------------------------------------------------- geometry helpers
  ndc(p: ScreenPoint) {
    return new Vector2((p.x / this.width) * 2 - 1, -(p.y / this.height) * 2 + 1);
  }

  forward() {
    return this.rig.camera.getWorldDirection(new Vector3());
  }

  /** Intersect the screen ray with a plane facing the camera through `through`. */
  pointOnPlane(p: ScreenPoint, through: Vector3): Vector3 {
    this.raycaster.setFromCamera(this.ndc(p), this.rig.camera);
    const n = this.forward();
    const plane = new Plane().setFromNormalAndCoplanarPoint(n, through);
    const out = new Vector3();
    if (!this.raycaster.ray.intersectPlane(plane, out)) {
      out.copy(this.raycaster.ray.origin).addScaledVector(this.raycaster.ray.direction, this.rig.distance);
    }
    return out;
  }

  /**
   * World point under the cursor on the drawing plane. The plane faces the
   * camera and sits at the orbit target, shifted toward the viewer by `depth`.
   */
  drawingPoint(p: ScreenPoint, depth: number): Vector3 {
    const through = this.rig.target.clone().addScaledVector(this.forward(), -depth);
    return this.pointOnPlane(p, through);
  }

  toScreen(v: Vector3): ScreenPoint & { z: number } {
    const n = v.clone().project(this.rig.camera);
    return { x: (n.x + 1) * 0.5 * this.width, y: (1 - n.y) * 0.5 * this.height, z: n.z };
  }

  /** World units per screen pixel at the orbit target. */
  worldPerPixel() {
    return (2 * this.rig.distance * Math.tan((this.rig.camera.fov * Math.PI) / 360)) / this.height;
  }

  pick(p: ScreenPoint): string | null {
    this.raycaster.setFromCamera(this.ndc(p), this.rig.camera);
    this.raycaster.params.Line = { threshold: this.worldPerPixel() * 6 };
    const hits = this.raycaster.intersectObjects(this.art.children, true);
    for (const h of hits) {
      const id = h.object.userData.itemId as string | undefined;
      if (id) return id;
    }
    return null;
  }

  hitsObject(p: ScreenPoint, obj: Object3D) {
    this.raycaster.setFromCamera(this.ndc(p), this.rig.camera);
    return this.raycaster.intersectObject(obj, true).length > 0;
  }

  // ---------------------------------------------------------------- export
  exportPNG(): string {
    const prev = this.helpers.visible;
    this.helpers.visible = false;
    this.render();
    const url = this.renderer.domElement.toDataURL('image/png');
    this.helpers.visible = prev;
    this.requestRender();
    return url;
  }
}

function sameGeometry(a: Item, b: Item) {
  if (a.kind !== b.kind || a.color !== b.color) return false;
  if (a.kind === 'stroke' && b.kind === 'stroke') return a.points === b.points && a.width === b.width;
  if (a.kind === 'shape' && b.kind === 'shape') return a.shape === b.shape && a.size === b.size;
  return false;
}
