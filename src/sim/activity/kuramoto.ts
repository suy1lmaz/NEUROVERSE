import { RNG } from '../util/rng';

/**
 * Kuramoto model of coupled phase oscillators.
 *
 * MODEL STATUS: established mathematical model (Kuramoto 1975/1984) — a canonical, abstract
 * model of synchronisation. Each oscillator is a phase only: it stands for any rhythmic
 * unit (a neuron or local population), not for a specific biological circuit.
 *
 *   dθ_i/dt = ω_i + (K/N) Σ_j sin(θ_j − θ_i) = ω_i + K R sin(ψ − θ_i)
 *   R e^{iψ} = (1/N) Σ_j e^{iθ_j}   (order parameter, 0 = incoherent, 1 = fully locked)
 *
 * For Gaussian frequency spread σ (rad/s), the infinite-N critical coupling is
 *   K_c = 2 / (π g(0)) = σ · 2√(2π)/π ≈ 1.596 σ.
 */

export interface KuramotoParams {
  N: number;
  f0: number; // Hz, mean natural frequency
  sigmaHz: number; // Hz, std of natural frequencies
  K: number; // coupling, rad/s
  noise: number; // phase noise, rad/√s
  seed: number;
}

export const KURAMOTO_DEFAULTS: KuramotoParams = {
  N: 120,
  f0: 10,
  sigmaHz: 0.5,
  K: 2,
  noise: 0,
  seed: 11,
};

export class Kuramoto {
  p: KuramotoParams;
  theta: Float64Array;
  omega: Float64Array;
  t = 0; // s
  dt = 1e-3;
  R = 0;
  psi = 0;
  private rng: RNG;

  constructor(params: Partial<KuramotoParams> = {}) {
    this.p = { ...KURAMOTO_DEFAULTS, ...params };
    this.rng = new RNG(this.p.seed);
    this.theta = new Float64Array(this.p.N);
    this.omega = new Float64Array(this.p.N);
    for (let i = 0; i < this.p.N; i++) {
      this.theta[i] = this.rng.uniform() * 2 * Math.PI;
    }
    this.resampleFrequencies();
    this.order();
  }

  resampleFrequencies() {
    const r = new RNG(this.p.seed + 1);
    for (let i = 0; i < this.p.N; i++) this.omega[i] = 2 * Math.PI * (this.p.f0 + this.p.sigmaHz * r.gauss());
  }

  get Kc(): number {
    return 2 * Math.PI * this.p.sigmaHz * ((2 * Math.sqrt(2 * Math.PI)) / Math.PI);
  }

  order() {
    let c = 0;
    let s = 0;
    for (const th of this.theta) {
      c += Math.cos(th);
      s += Math.sin(th);
    }
    c /= this.theta.length;
    s /= this.theta.length;
    this.R = Math.hypot(c, s);
    this.psi = Math.atan2(s, c);
  }

  /** Desynchronise by randomising phases (e.g. to watch re-synchronisation). */
  scramble() {
    for (let i = 0; i < this.theta.length; i++) this.theta[i] = this.rng.uniform() * 2 * Math.PI;
    this.order();
  }

  step() {
    const { K, noise } = this.p;
    const dt = this.dt;
    const sq = Math.sqrt(dt);
    for (let i = 0; i < this.theta.length; i++) {
      let th = this.theta[i] + dt * (this.omega[i] + K * this.R * Math.sin(this.psi - this.theta[i]));
      if (noise > 0) th += noise * sq * this.rng.gauss();
      this.theta[i] = th % (2 * Math.PI);
    }
    this.t += dt;
    this.order();
  }

  /** Summed "field" signal Σ cos θ_i / N — what an electrode would see from these oscillators. */
  get field(): number {
    return this.R * Math.cos(this.psi);
  }
}
