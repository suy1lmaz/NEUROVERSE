import { RNG } from '../util/rng';
import { JR_DEFAULTS, JRParams } from './jansenRit';

/**
 * A sheet of Jansen–Rit columns with nearest-neighbour excitatory coupling.
 *
 * MODEL STATUS: SIMPLIFIED. Each node is the published Jansen–Rit (1995) column, with
 * independent noisy input. Columns are coupled through their pyramidal output, as in
 * Jansen & Rit's two-column model and David & Friston (2003), but here:
 *  - coupling is local (4 nearest neighbours, reflecting edges) and has no conduction delay;
 *  - neighbours contribute K · (S_j − e0), i.e. fluctuations around the sigmoid midpoint,
 *    so the coupling does not shift each column's operating point.
 * It illustrates how local coupling turns independent noisy rhythms into spatially coherent
 * patches and spreading responses. It is not fitted to cortical data.
 */

export class JRSheet {
  readonly nx: number;
  readonly ny: number;
  readonly n: number;
  p: JRParams;
  K: number; // coupling, pulses/s per (spikes/s)
  y: Float64Array; // 6 per column
  rate: Float64Array; // pyramidal output S(y1 − y2), spikes/s
  t = 0;
  dt = 1e-4;
  private pHold: Float64Array;
  private holdUntil = -1;
  private rng: RNG;
  private stim: { until: number; cx: number; cy: number; amp: number } | null = null;

  constructor(nx: number, ny: number, p: Partial<JRParams> = {}, K = 20, seed = 21) {
    this.nx = nx;
    this.ny = ny;
    this.n = nx * ny;
    this.p = { ...JR_DEFAULTS, ...p };
    this.K = K;
    this.y = new Float64Array(this.n * 6);
    this.rate = new Float64Array(this.n);
    this.pHold = new Float64Array(this.n);
    this.rng = new RNG(seed);
    // desynchronised start: give each column a different initial state
    for (let i = 0; i < this.n; i++) {
      this.y[i * 6] = this.rng.uniform() * 0.1;
      this.y[i * 6 + 1] = 10 + this.rng.uniform() * 15;
      this.y[i * 6 + 2] = 10 + this.rng.uniform() * 10;
    }
  }

  S(v: number) {
    const { e0, r, v0 } = this.p;
    return (2 * e0) / (1 + Math.exp(r * (v0 - v)));
  }

  /** brief strong input (pulses/s) to a Gaussian patch centred on column (cx, cy) */
  stimulate(cx: number, cy: number, amp = 2500, durS = 0.015) {
    this.stim = { until: this.t + durS, cx, cy, amp };
  }

  step() {
    const { A, B, a, b, C, pMean, pStd, e0 } = this.p;
    const { nx, ny, n, y, rate, dt } = this;
    if (this.t >= this.holdUntil) {
      for (let i = 0; i < n; i++) this.pHold[i] = pMean + pStd * this.rng.gauss();
      this.holdUntil = this.t + 1e-3;
    }
    for (let i = 0; i < n; i++) rate[i] = this.S(y[i * 6 + 1] - y[i * 6 + 2]);
    const C2 = 0.8 * C;
    const C3 = 0.25 * C;
    const C4 = 0.25 * C;
    const st = this.stim && this.t < this.stim.until ? this.stim : null;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const l = rate[j * nx + Math.max(0, i - 1)];
        const r = rate[j * nx + Math.min(nx - 1, i + 1)];
        const u = rate[Math.max(0, j - 1) * nx + i];
        const d = rate[Math.min(ny - 1, j + 1) * nx + i];
        let input = this.pHold[k] + this.K * ((l + r + u + d) / 4 - e0);
        if (st) {
          const dd = (i - st.cx) ** 2 + (j - st.cy) ** 2;
          input += st.amp * Math.exp(-dd / 2.5);
        }
        const o = k * 6;
        const y0 = y[o];
        const y1 = y[o + 1];
        const y2 = y[o + 2];
        const y3 = y[o + 3];
        const y4 = y[o + 4];
        const y5 = y[o + 5];
        const dy3 = A * a * rate[k] - 2 * a * y3 - a * a * y0;
        const dy4 = A * a * (input + C2 * this.S(C * y0)) - 2 * a * y4 - a * a * y1;
        const dy5 = B * b * C4 * this.S(C3 * y0) - 2 * b * y5 - b * b * y2;
        y[o] = y0 + dt * y3;
        y[o + 1] = y1 + dt * y4;
        y[o + 2] = y2 + dt * y5;
        y[o + 3] = y3 + dt * dy3;
        y[o + 4] = y4 + dt * dy4;
        y[o + 5] = y5 + dt * dy5;
      }
    this.t += dt;
  }

  /** EEG proxy of column k: y1 − y2 (mV) */
  eeg(k: number) {
    return this.y[k * 6 + 1] - this.y[k * 6 + 2];
  }

  /** sheet average of y1 − y2 — a crude stand-in for a distant electrode summing all columns */
  meanEEG() {
    let s = 0;
    for (let k = 0; k < this.n; k++) s += this.y[k * 6 + 1] - this.y[k * 6 + 2];
    return s / this.n;
  }
}
