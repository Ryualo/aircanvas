/**
 * Lets the right index finger operate the interface, Vision Pro style:
 *  • hover a control with your index finger and hold still → it clicks (dwell)
 *  • or pinch while hovering → instant click; pinch-drag on a slider moves it
 *  • hover a slider until the ring fills → it follows your finger left/right
 *    until you move off it (no pinch needed)
 */
const CLICKABLE = 'button:not(:disabled), [role="tab"], [role="radio"], input[type="range"], label.toggle-row, summary';
export const DWELL_MS = 750;
const MOVE_TOLERANCE = 28; // px of drift allowed during a dwell

export interface UIPoint {
  x: number; // client coordinates
  y: number;
}

function findTarget(p: UIPoint): HTMLElement | null {
  const el = document.elementFromPoint(p.x, p.y) as HTMLElement | null;
  if (!el || el.closest('.gl-host')) return null;
  return el.closest(CLICKABLE) as HTMLElement | null;
}

function setRange(input: HTMLInputElement, x: number) {
  const r = input.getBoundingClientRect();
  const f = Math.min(1, Math.max(0, (x - r.left) / r.width));
  const min = +input.min || 0;
  const max = +input.max || 100;
  const step = +input.step || 1;
  const v = Math.round((min + f * (max - min)) / step) * step;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, String(+v.toFixed(4)));
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

export class HandUI {
  private hover: HTMLElement | null = null;
  private since = 0;
  private start: UIPoint = { x: 0, y: 0 };
  private fired = false;
  private dragging: HTMLInputElement | null = null;
  private engaged = false; // slider grabbed by hovering (no pinch needed)
  enabled = true;

  get adjusting() {
    return !!this.dragging;
  }

  /** True if the point is over an interface control (so it must not draw). */
  isOverUI(p: UIPoint) {
    const el = document.elementFromPoint(p.x, p.y) as HTMLElement | null;
    return !!el && !el.closest('.gl-host');
  }

  /** Call every frame while the right hand is pointing. Returns dwell progress 0..1 or null. */
  update(p: UIPoint, pointing: boolean, t: number): number | null {
    // A hover-grabbed slider follows the finger until it leaves the slider's band.
    if (this.engaged && this.dragging) {
      const r = this.dragging.getBoundingClientRect();
      const inside = pointing && p.x > r.left - 60 && p.x < r.right + 60 && p.y > r.top - 34 && p.y < r.bottom + 34;
      if (inside) {
        setRange(this.dragging, p.x);
        return 1;
      }
      this.engaged = false;
      this.dragging = null;
      this.fired = true; // must leave and come back to grab again
    }
    const target = pointing && this.enabled ? findTarget(p) : null;
    if (target !== this.hover || (target && Math.hypot(p.x - this.start.x, p.y - this.start.y) > MOVE_TOLERANCE && !this.fired)) {
      this.setHover(target);
      this.since = t;
      this.start = { ...p };
      this.fired = false;
    }
    if (!target || this.fired) return null;
    const progress = (t - this.since) / DWELL_MS;
    if (progress >= 1) {
      this.fired = true; // no repeat until the finger leaves the control
      if (target instanceof HTMLInputElement && target.type === 'range') {
        // Hover-grab: the slider now follows your fingertip left/right.
        this.dragging = target;
        this.engaged = true;
        setRange(target, p.x);
        return 1;
      }
      this.click(target);
      return null;
    }
    return progress;
  }

  /** Pinch began: returns true if it was consumed by the interface. */
  pinchStart(p: UIPoint): boolean {
    if (!this.isOverUI(p)) return false;
    const target = findTarget(p);
    if (!target) return true; // over a panel background: swallow, don't draw underneath
    if (target instanceof HTMLInputElement && target.type === 'range') {
      this.dragging = target;
      setRange(target, p.x);
    } else {
      this.click(target);
    }
    this.fired = true;
    return true;
  }

  pinchMove(p: UIPoint) {
    if (this.dragging) setRange(this.dragging, p.x);
  }

  pinchEnd() {
    this.dragging = null;
    this.engaged = false;
  }

  clear() {
    this.setHover(null);
    this.dragging = null;
    this.engaged = false;
  }

  private click(el: HTMLElement) {
    el.classList.add('hand-press');
    setTimeout(() => el.classList.remove('hand-press'), 180);
    el.click();
  }

  private setHover(el: HTMLElement | null) {
    if (this.hover === el) return;
    this.hover?.classList.remove('hand-hover');
    this.hover = el;
    el?.classList.add('hand-hover');
  }
}
