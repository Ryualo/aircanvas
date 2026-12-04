/** One Euro filter (Casiez et al.) — low jitter when slow, low lag when fast. */
class LowPass {
  private y: number | null = null;
  filter(x: number, a: number) {
    this.y = this.y === null ? x : a * x + (1 - a) * this.y;
    return this.y;
  }
  get value() {
    return this.y;
  }
  reset() {
    this.y = null;
  }
}

export class OneEuro {
  private x = new LowPass();
  private dx = new LowPass();
  private lastT: number | null = null;

  constructor(private minCutoff = 1.4, private beta = 0.008, private dCutoff = 1.0) {}

  private alpha(cutoff: number, dt: number) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  /** t in milliseconds. */
  filter(value: number, t: number) {
    const dt = this.lastT === null ? 1 / 30 : Math.max(1e-3, (t - this.lastT) / 1000);
    this.lastT = t;
    const prev = this.x.value;
    const d = prev === null ? 0 : (value - prev) / dt;
    const ed = this.dx.filter(d, this.alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(ed);
    return this.x.filter(value, this.alpha(cutoff, dt));
  }

  reset() {
    this.x.reset();
    this.dx.reset();
    this.lastT = null;
  }
}
