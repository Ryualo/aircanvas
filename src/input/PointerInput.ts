import type { Engine } from '../engine/Engine';
import { beginSession, eraserRadiusPx, type Session } from '../engine/tools';
import { app } from '../state/store';
import { doc } from '../state/doc';
import type { Overlay } from '../tracking/overlay';

type Mode = 'none' | 'tool' | 'orbit' | 'pan' | 'multi';

/**
 * Mouse, pen and touch input — an alternative to hand gestures.
 *  • Left button / one finger: active tool
 *  • Right drag: rotate (3D) or pan (2D) · Middle drag or Space+drag: pan
 *  • Wheel / pinch: zoom · Two fingers: pan + zoom (2D) / rotate + zoom (3D)
 */
export class PointerInput {
  private session: Session | null = null;
  private mode: Mode = 'none';
  private pointers = new Map<number, { x: number; y: number }>();
  private last = { x: 0, y: 0 };
  private multi: { cx: number; cy: number; dist: number } | null = null;
  private space = false;
  private sessionStart = 0;

  constructor(private engine: Engine, private el: HTMLElement, private overlay: Overlay) {
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointermove', this.move);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.cancel);
    el.addEventListener('pointerleave', this.leave);
    el.addEventListener('wheel', this.wheel, { passive: false });
    el.addEventListener('contextmenu', this.prevent);
    window.addEventListener('keydown', this.key);
    window.addEventListener('keyup', this.key);
  }

  dispose() {
    this.el.removeEventListener('pointerdown', this.down);
    this.el.removeEventListener('pointermove', this.move);
    this.el.removeEventListener('pointerup', this.up);
    this.el.removeEventListener('pointercancel', this.cancel);
    this.el.removeEventListener('pointerleave', this.leave);
    this.el.removeEventListener('wheel', this.wheel);
    this.el.removeEventListener('contextmenu', this.prevent);
    window.removeEventListener('keydown', this.key);
    window.removeEventListener('keyup', this.key);
  }

  private prevent = (e: Event) => e.preventDefault();

  private key = (e: KeyboardEvent) => {
    if (e.code === 'Space' && !(e.target as HTMLElement)?.closest?.('input,textarea,button')) {
      this.space = e.type === 'keydown';
      this.el.classList.toggle('panning', this.space);
    }
  };

  private local(e: PointerEvent | WheelEvent) {
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private down = (e: PointerEvent) => {
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    this.el.setPointerCapture(e.pointerId);

    if (e.pointerType === 'touch' && this.pointers.size >= 2) {
      // Second finger: a brand-new stroke becomes a navigation gesture instead.
      if (this.session) {
        const accidental = this.session.kind === 'draw' && performance.now() - this.sessionStart < 220;
        this.session.end();
        this.session = null;
        if (accidental) doc.undo(); // the first finger was the start of a pinch, not a stroke
      }
      this.mode = 'multi';
      this.multi = this.multiState();
      return;
    }
    if (this.mode !== 'none') return;

    this.last = p;
    if (e.button === 1 || (e.button === 0 && this.space)) this.mode = 'pan';
    else if (e.button === 2) this.mode = this.engine.rig.mode === '3d' && !e.shiftKey ? 'orbit' : 'pan';
    else if (e.button === 0) {
      this.mode = 'tool';
      this.sessionStart = performance.now();
      this.session = beginSession(this.engine, app.get().tool, p);
    }
  };

  private multiState() {
    const pts = [...this.pointers.values()];
    const [a, b] = pts;
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  private move = (e: PointerEvent) => {
    const p = this.local(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
    this.updateCursor(p, e.pointerType);

    switch (this.mode) {
      case 'tool': {
        if (!this.session) return;
        const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
        if (events.length > 1) for (const ce of events) this.session.move(this.local(ce));
        else this.session.move(p);
        break;
      }
      case 'orbit':
        this.engine.rig.rotate((p.x - this.last.x) * 0.006, (p.y - this.last.y) * 0.006);
        break;
      case 'pan':
        this.engine.rig.pan(p.x - this.last.x, p.y - this.last.y, this.engine.height);
        break;
      case 'multi': {
        if (this.pointers.size < 2 || !this.multi) return;
        const m = this.multiState();
        const dx = m.cx - this.multi.cx;
        const dy = m.cy - this.multi.cy;
        if (this.engine.rig.mode === '3d') this.engine.rig.rotate(dx * 0.006, dy * 0.006);
        else this.engine.rig.pan(dx, dy, this.engine.height);
        if (this.multi.dist > 10) this.engine.rig.zoom(m.dist / this.multi.dist, this.engine.drawingPoint({ x: m.cx, y: m.cy }, 0));
        this.multi = m;
        break;
      }
    }
    this.last = p;
    this.engine.requestRender();
  };

  private up = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    if (this.mode === 'multi') {
      if (this.pointers.size === 0) this.mode = 'none';
      else if (this.pointers.size === 1) this.multi = null;
      return;
    }
    if (this.pointers.size === 0) {
      this.session?.end();
      this.session = null;
      this.mode = 'none';
    }
  };

  private cancel = (e: PointerEvent) => this.up(e);

  private leave = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') this.overlay.setMouse(null);
  };

  private updateCursor(p: { x: number; y: number }, type: string) {
    if (type === 'touch') return;
    const s = app.get();
    this.overlay.setMouse(s.tool === 'erase' ? { ...p, r: eraserRadiusPx(s.size) } : null);
  }

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    // ctrlKey = trackpad pinch on most browsers
    const k = e.ctrlKey ? 0.01 : 0.0015;
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const p = this.local(e);
    this.engine.rig.zoom(Math.exp(-dy * k), this.engine.drawingPoint(p, 0));
    this.engine.requestRender();
  };
}
