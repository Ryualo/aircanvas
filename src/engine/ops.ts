import { Quaternion, Vector3 } from 'three';
import type { Engine } from './Engine';
import { doc } from '../state/doc';
import { app, toast } from '../state/store';
import { uid, type Item } from './types';

/** Operations on the selected object, used by the selection bar and keyboard. */
function selected(): Item | undefined {
  const id = app.get().selectedId;
  return id ? doc.find(id) : undefined;
}

export function rotateSelected(engine: Engine, axis: 'yaw' | 'pitch', angle: number) {
  const it = selected();
  if (!it) return;
  const cam = engine.rig.camera;
  const a = new Vector3().setFromMatrixColumn(cam.matrixWorld, axis === 'yaw' ? 1 : 0);
  const q = new Quaternion(...it.transform.q);
  q.premultiply(new Quaternion().setFromAxisAngle(a, angle));
  doc.update(it.id, (i) => ({ ...i, transform: { ...i.transform, q: [q.x, q.y, q.z, q.w] } }));
}

export function scaleSelected(factor: number) {
  const it = selected();
  if (!it) return;
  const s = Math.min(20, Math.max(0.05, it.transform.s * factor));
  doc.update(it.id, (i) => ({ ...i, transform: { ...i.transform, s } }));
}

export function duplicateSelected(engine: Engine) {
  const it = selected();
  if (!it) return;
  const off = new Vector3().setFromMatrixColumn(engine.rig.camera.matrixWorld, 0).multiplyScalar(0.5);
  off.add(new Vector3().setFromMatrixColumn(engine.rig.camera.matrixWorld, 1).multiplyScalar(-0.5));
  const p = it.transform.p;
  const copy: Item = { ...it, id: uid(), transform: { ...it.transform, p: [p[0] + off.x, p[1] + off.y, p[2] + off.z] } };
  doc.add(copy);
  app.set({ selectedId: copy.id });
}

export function deleteSelected() {
  const it = selected();
  if (!it) return;
  doc.remove([it.id]);
  app.set({ selectedId: null });
}

export function recolorSelected() {
  const it = selected();
  if (!it) return;
  const color = app.get().color;
  if (it.color === color) return toast('Pick a different colour first');
  doc.update(it.id, (i) => ({ ...i, color }));
}
