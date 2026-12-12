/**
 * The small spiking network that drives the tissue fly-in view: leaky integrate-and-fire
 * cells, each connected to its nearest neighbours, with conduction delays proportional to
 * the distance between them. It runs in *display* time (slowed ~200× from real tissue) so
 * the travelling pulses can be followed by eye. Simplified model, not fitted to data.
 */
export interface TissueNetOptions {
  /** neighbours each cell projects to */
  fanOut?: number;
  /** pulse speed in scene units per display second */
  speed?: number;
  /** external Poisson input per cell (Hz, display time) */
  driveHz?: number;
  seed?: number;
}

interface Edge {
  to: number;
  delay: number;
  w: number;
}

export class TissueNet {
  readonly n: number;
  readonly v: Float32Array;
  readonly lastSpike: Float64Array;
  readonly inhibitory: boolean[];
  readonly edges: Edge[][];
  readonly spikeCount: Uint32Array;
  t = 0;
  private queue: { t: number; to: number; w: number }[] = [];
  private rngState: number;
  private readonly tau = 0.45;
  private readonly refractory = 0.35;
  private readonly kick = 0.32;
  private readonly driveHz: number;

  constructor(positions: [number, number, number][], inhibitory: boolean[], opts: TissueNetOptions = {}) {
    const { fanOut = 4, speed = 30, driveHz = 2.4, seed = 7 } = opts;
    this.n = positions.length;
    this.v = new Float32Array(this.n);
    this.lastSpike = new Float64Array(this.n).fill(-1e9);
    this.spikeCount = new Uint32Array(this.n);
    this.inhibitory = inhibitory;
    this.driveHz = driveHz;
    this.rngState = Math.max(1, Math.floor(seed)) % 2147483647;
    for (let i = 0; i < this.n; i++) this.v[i] = this.rand() * 0.6;
    this.edges = positions.map((p, i) => {
      const near = positions
        .map((q, j) => ({ j, d: Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) }))
        .filter((e) => e.j !== i)
        .sort((a, b) => a.d - b.d)
        .slice(0, fanOut);
      return near.map((e) => ({ to: e.j, delay: 0.05 + e.d / speed, w: inhibitory[i] ? -0.6 : 0.34 }));
    });
  }

  private rand() {
    this.rngState = (this.rngState * 16807) % 2147483647;
    return this.rngState / 2147483647;
  }

  /** advance by dt display-seconds; returns the cells that fired */
  step(dt: number): number[] {
    const fired: number[] = [];
    const h = 0.005;
    const steps = Math.max(1, Math.min(200, Math.round(dt / h)));
    const sub = dt / steps;
    for (let s = 0; s < steps; s++) {
      this.t += sub;
      // deliver arrived synaptic input
      if (this.queue.length) {
        const keep: typeof this.queue = [];
        for (const e of this.queue) {
          if (e.t <= this.t) {
            if (this.t - this.lastSpike[e.to] > this.refractory) this.v[e.to] = Math.max(-0.6, this.v[e.to] + e.w);
          } else keep.push(e);
        }
        this.queue = keep;
      }
      const pKick = this.driveHz * sub;
      for (let i = 0; i < this.n; i++) {
        if (this.t - this.lastSpike[i] < this.refractory) continue;
        this.v[i] -= (this.v[i] / this.tau) * sub;
        if (this.rand() < pKick) this.v[i] += this.kick;
        if (this.v[i] >= 1) {
          this.v[i] = 0;
          this.lastSpike[i] = this.t;
          this.spikeCount[i]++;
          fired.push(i);
          for (const e of this.edges[i]) this.queue.push({ t: this.t + e.delay, to: e.to, w: e.w });
        }
      }
    }
    return fired;
  }

  /** mean firing rate (Hz, display time) since start */
  meanRate() {
    let s = 0;
    for (let i = 0; i < this.n; i++) s += this.spikeCount[i];
    return this.t > 0 ? s / this.n / this.t : 0;
  }
}
