import type { GestureName } from './gestures';

export interface OverlayHand {
  side: 'left' | 'right';
  points: { x: number; y: number }[];
  cursor: { x: number; y: number };
  gesture: GestureName;
  label: string;
  eraseRadius: number;
  dwell?: number | null;
}

const CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];
const TIPS = [4, 8, 12, 16, 20];
const COLORS = { right: [236, 236, 238], left: [165, 148, 249] } as const;

/**
 * 2D canvas drawn over the 3D view: hand skeletons, fingertip indicators,
 * gesture labels and the mouse eraser ring. Never shows camera pixels.
 */
export class Overlay {
  private ctx: CanvasRenderingContext2D;
  private hands: OverlayHand[] = [];
  private mouse: { x: number; y: number; r: number } | null = null;
  private dirty = true;
  private raf = 0;
  private w = 1;
  private h = 1;
  /** Skip canvas shadow blur (expensive on weak GPUs). */
  lowPower = false;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (this.dirty) this.draw();
    };
    this.raf = requestAnimationFrame(loop);
  }

  resize(w: number, h: number) {
    const dpr = Math.min(window.devicePixelRatio, 2);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dirty = true;
  }

  setHands(hands: OverlayHand[]) {
    this.hands = hands;
    this.dirty = true;
  }

  setMouse(m: { x: number; y: number; r: number } | null) {
    this.mouse = m;
    this.dirty = true;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
  }

  private draw() {
    this.dirty = false;
    const c = this.ctx;
    c.clearRect(0, 0, this.w, this.h);
    for (const hand of this.hands) this.drawHand(hand);
    if (this.mouse) {
      c.beginPath();
      c.arc(this.mouse.x, this.mouse.y, this.mouse.r, 0, Math.PI * 2);
      c.strokeStyle = 'rgba(255,255,255,0.7)';
      c.lineWidth = 1.25;
      c.stroke();
      c.strokeStyle = 'rgba(167,139,250,0.5)';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(this.mouse.x, this.mouse.y, this.mouse.r + 2, 0, Math.PI * 2);
      c.stroke();
    }
  }

  private drawHand(hand: OverlayHand) {
    const c = this.ctx;
    const [r, g, b] = COLORS[hand.side];
    const rgba = (a: number) => `rgba(${r},${g},${b},${a})`;
    const p = hand.points;
    const dim = hand.gesture === 'open' && hand.side === 'right';

    // Bones
    c.lineCap = 'round';
    c.lineWidth = 2;
    c.strokeStyle = rgba(dim ? 0.25 : 0.45);
    c.beginPath();
    for (const [a, z] of CONNECTIONS) {
      c.moveTo(p[a].x, p[a].y);
      c.lineTo(p[z].x, p[z].y);
    }
    c.stroke();

    // Joints
    c.fillStyle = rgba(dim ? 0.35 : 0.7);
    for (let i = 0; i < p.length; i++) {
      if (TIPS.includes(i)) continue;
      c.beginPath();
      c.arc(p[i].x, p[i].y, 2.6, 0, Math.PI * 2);
      c.fill();
    }
    // Fingertips with glow
    c.save();
    c.shadowColor = rgba(0.9);
    c.shadowBlur = this.lowPower ? 0 : 8;
    c.fillStyle = rgba(dim ? 0.5 : 0.95);
    for (const i of TIPS) {
      c.beginPath();
      c.arc(p[i].x, p[i].y, 4.2, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();

    // Active cursor indicator
    const { x, y } = hand.cursor;
    c.save();
    c.shadowColor = rgba(1);
    c.shadowBlur = this.lowPower ? 0 : 10;
    switch (hand.gesture) {
      case 'pinch':
        c.fillStyle = '#fff';
        c.beginPath();
        c.arc(x, y, 5, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = rgba(0.9);
        c.lineWidth = 2;
        c.beginPath();
        c.arc(x, y, 11, 0, Math.PI * 2);
        c.stroke();
        break;
      case 'erase':
        c.strokeStyle = 'rgba(255,255,255,0.85)';
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(x, y, hand.eraseRadius, 0, Math.PI * 2);
        c.stroke();
        break;
      case 'fist':
        c.strokeStyle = rgba(0.9);
        c.lineWidth = 2;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          c.beginPath();
          c.moveTo(x + dx * 8, y + dy * 8);
          c.lineTo(x + dx * 16, y + dy * 16);
          c.stroke();
        }
        break;
      case 'open':
        c.strokeStyle = rgba(hand.side === 'left' ? 0.8 : 0.35);
        c.lineWidth = 1.5;
        c.setLineDash([3, 4]);
        c.beginPath();
        c.arc(x, y, 14, 0, Math.PI * 2);
        c.stroke();
        break;
      default:
        c.strokeStyle = rgba(0.85);
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(x, y, 7, 0, Math.PI * 2);
        c.stroke();
        if (hand.dwell != null) {
          // Dwell-to-click progress ring
          c.strokeStyle = 'rgba(255,255,255,0.18)';
          c.lineWidth = 3;
          c.beginPath();
          c.arc(x, y, 15, 0, Math.PI * 2);
          c.stroke();
          c.strokeStyle = '#a594f9';
          c.beginPath();
          c.arc(x, y, 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, hand.dwell));
          c.stroke();
        }
    }
    c.restore();

    // Gesture label chip near the wrist
    const wx = p[0].x;
    const wy = p[0].y + 26;
    c.font = '500 11.5px ui-monospace, Menlo, Consolas, monospace';
    const text = hand.label;
    const tw = c.measureText(text).width;
    const bw = tw + 22;
    const bx = Math.min(this.w - bw - 8, Math.max(8, wx - bw / 2));
    const by = Math.min(this.h - 30, Math.max(8, wy));
    c.fillStyle = 'rgba(20,20,22,0.92)';
    roundRect(c, bx, by, bw, 24, 6);
    c.fill();
    c.strokeStyle = rgba(0.35);
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = rgba(1);
    c.beginPath();
    c.arc(bx + 10, by + 12, 3, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.fillText(text, bx + 17, by + 16);
  }
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
