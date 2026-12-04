import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import type { ViewMode } from './types';

const DEFAULT_3D = { yaw: 0.55, pitch: 0.32 };
const MIN_DIST = 2.5;
const MAX_DIST = 60;
const PITCH_LIMIT = 1.45;
const FOV_3D = 45;
const FOV_2D = 10; // near-orthographic look for 2D, same scene
const REF_TAN = Math.tan(MathUtils.degToRad(FOV_3D / 2));

/**
 * Orbit-style camera with damped motion. The same camera serves both the 2D
 * view (looking straight down -Z, rotation locked) and the free 3D view, so
 * switching modes only animates the perspective — the artwork never changes.
 */
export class CameraRig {
  readonly camera: PerspectiveCamera;
  mode: ViewMode = '3d';

  // `dist` is the framing distance at the 3D field of view; the real camera
  // distance is scaled with the FOV (dolly zoom) so framing stays constant.
  private cur = { yaw: DEFAULT_3D.yaw, pitch: DEFAULT_3D.pitch, dist: 12, fov: FOV_3D, target: new Vector3() };
  private goal = { yaw: DEFAULT_3D.yaw, pitch: DEFAULT_3D.pitch, dist: 12, fov: FOV_3D, target: new Vector3() };
  private saved3d = { ...DEFAULT_3D };

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(FOV_3D, aspect, 0.1, 1000);
    this.apply();
  }

  setMode(mode: ViewMode, instant = false) {
    if (mode === this.mode && !instant) return;
    if (mode === '2d') {
      if (this.mode === '3d') this.saved3d = { yaw: this.goal.yaw, pitch: this.goal.pitch };
      this.goal.yaw = 0;
      this.goal.pitch = 0;
      this.goal.fov = FOV_2D;
    } else {
      this.goal.yaw = this.saved3d.yaw;
      this.goal.pitch = this.saved3d.pitch;
      this.goal.fov = FOV_3D;
    }
    this.mode = mode;
    if (instant) this.snap();
  }

  /** Rotate by radians. Ignored in 2D (rotation is locked). */
  rotate(dYaw: number, dPitch: number) {
    if (this.mode === '2d') return false;
    this.goal.yaw -= dYaw;
    this.goal.pitch = MathUtils.clamp(this.goal.pitch + dPitch, -PITCH_LIMIT, PITCH_LIMIT);
    return true;
  }

  /** Grab-style pan: remember where the drag began… */
  beginGrab() {
    this.grabStart = this.goal.target.clone();
  }
  /** …then place the target relative to it (smoothed like zoom). Content follows the hand. */
  grabTo(totalDxPx: number, totalDyPx: number, viewportH: number) {
    if (!this.grabStart) this.beginGrab();
    const worldPerPx = (2 * this.cur.dist * REF_TAN) / viewportH;
    const right = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.goal.target
      .copy(this.grabStart!)
      .addScaledVector(right, -totalDxPx * worldPerPx)
      .addScaledVector(up, totalDyPx * worldPerPx);
  }
  endGrab() {
    this.grabStart = null;
  }
  private grabStart: Vector3 | null = null;

  /** Smoothed pan by screen pixels (keyboard). */
  panSmooth(dxPx: number, dyPx: number, viewportH: number) {
    const worldPerPx = (2 * this.cur.dist * REF_TAN) / viewportH;
    const right = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.goal.target.addScaledVector(right, -dxPx * worldPerPx).addScaledVector(up, dyPx * worldPerPx);
  }

  /** Pan by screen pixels. */
  pan(dxPx: number, dyPx: number, viewportH: number) {
    const worldPerPx = (2 * this.cur.dist * REF_TAN) / viewportH;
    const right = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const delta = right.multiplyScalar(-dxPx * worldPerPx).add(up.multiplyScalar(dyPx * worldPerPx));
    this.goal.target.add(delta);
    this.cur.target.add(delta); // pan is applied immediately for a direct feel
  }

  /** factor > 1 zooms in. With `at`, zooms toward that world point. */
  zoom(factor: number, at?: Vector3) {
    const next = MathUtils.clamp(this.goal.dist / factor, MIN_DIST, MAX_DIST);
    const applied = this.goal.dist / next;
    if (at && applied !== 1) this.goal.target.lerp(at, 1 - 1 / applied);
    this.goal.dist = next;
  }

  /** 100 = default framing. */
  get zoomPercent() {
    return Math.round((12 / this.goal.dist) * 100);
  }

  reset() {
    this.goal.target.set(0, 0, 0);
    this.goal.dist = 12;
    this.saved3d = { ...DEFAULT_3D };
    if (this.mode === '3d') {
      this.goal.yaw = DEFAULT_3D.yaw;
      this.goal.pitch = DEFAULT_3D.pitch;
    }
  }

  get target() {
    return this.cur.target;
  }
  /** Actual camera-to-target distance. */
  get distance() {
    return this.cur.dist * (REF_TAN / Math.tan(MathUtils.degToRad(this.cur.fov / 2)));
  }

  snap() {
    this.cur.yaw = this.goal.yaw;
    this.cur.pitch = this.goal.pitch;
    this.cur.dist = this.goal.dist;
    this.cur.fov = this.goal.fov;
    this.cur.target.copy(this.goal.target);
    this.apply();
  }

  /** Advance damping; returns true while the camera is still moving. */
  update(dt: number): boolean {
    const k = 1 - Math.exp(-dt * 26); // quick but still smooths 30 Hz hand input
    const c = this.cur;
    const g = this.goal;
    const moving =
      Math.abs(c.yaw - g.yaw) > 1e-4 ||
      Math.abs(c.pitch - g.pitch) > 1e-4 ||
      Math.abs(c.dist - g.dist) > 1e-4 ||
      Math.abs(c.fov - g.fov) > 1e-3 ||
      c.target.distanceToSquared(g.target) > 1e-8;
    if (!moving) return false;
    c.yaw += (g.yaw - c.yaw) * k;
    c.pitch += (g.pitch - c.pitch) * k;
    c.dist += (g.dist - c.dist) * k;
    c.fov += (g.fov - c.fov) * k;
    c.target.lerp(g.target, k);
    this.apply();
    return true;
  }

  private apply() {
    const { yaw, pitch, target } = this.cur;
    const dist = this.distance;
    if (this.camera.fov !== this.cur.fov) {
      this.camera.fov = this.cur.fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(
      target.x + dist * Math.sin(yaw) * Math.cos(pitch),
      target.y + dist * Math.sin(pitch),
      target.z + dist * Math.cos(yaw) * Math.cos(pitch),
    );
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld();
  }
}
