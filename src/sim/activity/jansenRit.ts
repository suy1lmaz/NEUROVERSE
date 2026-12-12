import { RNG } from '../util/rng';

/**
 * Jansen–Rit neural mass model of a cortical column.
 *
 * MODEL STATUS: established mathematical model — Jansen & Rit (1995), Biol Cybern 73:357,
 * building on Lopes da Silva (1974). It describes the MEAN membrane potentials of three
 * interacting populations (pyramidal cells, excitatory and inhibitory interneurons).
 *
 * The output y1 − y2 (mean pyramidal-cell PSP, mV) is the quantity usually related to
 * EEG/LFP. It is an EEG-INSPIRED PROXY: no volume conduction, skull filtering or electrode
 * forward model is included, and a single column cannot represent a whole-scalp recording.
 *
 *   ÿ0 = A a S(y1 − y2) − 2a ẏ0 − a² y0
 *   ÿ1 = A a [p(t) + C2 S(C1 y0)] − 2a ẏ1 − a² y1
 *   ÿ2 = B b C4 S(C3 y0) − 2b ẏ2 − b² y2
 *   S(v) = 2e0 / (1 + exp(r (v0 − v)))
 */

export interface JRParams {
  A: number; // mV, excitatory synaptic gain
  B: number; // mV, inhibitory synaptic gain
  a: number; // 1/s, excitatory inverse time constant
  b: number; // 1/s, inhibitory inverse time constant
  C: number; // connectivity constant
  pMean: number; // pulses/s, external input
  pStd: number; // pulses/s
  e0: number;
  v0: number;
  r: number;
}

export const JR_DEFAULTS: JRParams = {
  A: 3.25,
  B: 22,
  a: 100,
  b: 50,
  C: 135,
  pMean: 220,
  pStd: 22,
  e0: 2.5,
  v0: 6,
  r: 0.56,
};

export interface JRPreset {
  id: string;
  label: string;
  params: Partial<JRParams>;
  note: string;
}

export const JR_PRESETS: JRPreset[] = [
  {
    id: 'alpha',
    label: 'Standard (alpha ≈ 10 Hz)',
    params: {},
    note: 'Original Jansen & Rit (1995) parameters: noise-driven ~10 Hz rhythm.',
  },
  {
    id: 'spikes',
    label: 'High excitatory gain (spike-like)',
    params: { A: 3.7, pMean: 90 },
    note: 'Raising A produces large rhythmic spike-like discharges, used in models of epileptiform activity (Wendling et al. 2000). Illustrative.',
  },
  {
    id: 'slow',
    label: 'Slow synaptic kinetics (theta range)',
    params: { a: 50, b: 25, A: 1.625, B: 11 },
    note: 'All synaptic time constants doubled, with A and B scaled so the static gains A/a and B/b stay fixed (David & Friston 2003): the whole dynamics is slowed ≈2×. Shows dependence on synaptic kinetics — not a model of how hippocampal theta is generated in vivo.',
  },
  {
    id: 'fast',
    label: 'Fast synaptic kinetics (beta range)',
    params: { a: 200, b: 100, A: 6.5, B: 44 },
    note: 'All synaptic time constants halved (gains A/a, B/b preserved): the rhythm speeds up ≈2× into the beta band. Illustrates time-scale dependence, not the mechanism of cortical beta.',
  },
  {
    id: 'quiet',
    label: 'Low input (damped)',
    params: { pMean: 60, pStd: 15 },
    note: 'Low external drive: the column sits near a stable fixed point; noise produces weak broadband fluctuations.',
  },
];

export class JansenRit {
  p: JRParams;
  y = new Float64Array(6);
  t = 0; // s
  dt = 1e-4; // s
  private rng: RNG;
  private pHold = 0;
  private pHoldUntil = -1;

  constructor(params: Partial<JRParams> = {}, seed = 3) {
    this.p = { ...JR_DEFAULTS, ...params };
    this.rng = new RNG(seed);
  }

  S(v: number): number {
    const { e0, r, v0 } = this.p;
    return (2 * e0) / (1 + Math.exp(r * (v0 - v)));
  }

  /** advance by one step (Euler–Maruyama; input noise held for 1 ms, as in JR's uniform-noise input) */
  step() {
    const { A, B, a, b, C } = this.p;
    if (this.t >= this.pHoldUntil) {
      this.pHold = this.p.pMean + this.p.pStd * this.rng.gauss();
      this.pHoldUntil = this.t + 1e-3;
    }
    const y = this.y;
    const C1 = C;
    const C2 = 0.8 * C;
    const C3 = 0.25 * C;
    const C4 = 0.25 * C;
    const dy3 = A * a * this.S(y[1] - y[2]) - 2 * a * y[3] - a * a * y[0];
    const dy4 = A * a * (this.pHold + C2 * this.S(C1 * y[0])) - 2 * a * y[4] - a * a * y[1];
    const dy5 = B * b * C4 * this.S(C3 * y[0]) - 2 * b * y[5] - b * b * y[2];
    const dt = this.dt;
    y[0] += dt * y[3];
    y[1] += dt * y[4];
    y[2] += dt * y[5];
    y[3] += dt * dy3;
    y[4] += dt * dy4;
    y[5] += dt * dy5;
    this.t += dt;
  }

  /** current external (thalamic) input p(t), pulses/s */
  get input(): number {
    return this.pHold;
  }

  /** population firing rates (spikes/s): pyramidal, excitatory interneurons, inhibitory interneurons */
  rates(): [number, number, number] {
    const y = this.y;
    const C = this.p.C;
    return [this.S(y[1] - y[2]), this.S(C * y[0]), this.S(0.25 * C * y[0])];
  }

  /** EEG-like output: mean pyramidal PSP (mV) */
  get eeg(): number {
    return this.y[1] - this.y[2];
  }

  /** Pyramidal population firing rate (spikes/s) */
  get pyramidalRate(): number {
    return this.S(this.y[1] - this.y[2]);
  }
}
