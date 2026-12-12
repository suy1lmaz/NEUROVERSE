import { RNG } from '../util/rng';

/**
 * Calcium-based synaptic plasticity — Graupner & Brunel (2012), PNAS 109:3991.
 *
 * MODEL STATUS: published mathematical model. Captures the "calcium control hypothesis":
 * moderate, prolonged postsynaptic Ca²⁺ → LTD; high Ca²⁺ → LTP.
 *
 *   c(t)   = Σ_pre C_pre e^{−(t−t_pre−D)/τ_Ca} + Σ_post C_post e^{−(t−t_post)/τ_Ca}
 *   τ dρ/dt = −ρ(1−ρ)(ρ*−ρ) + γ_p (1−ρ) Θ[c−θ_p] − γ_d ρ Θ[c−θ_d] + noise
 *   noise  = σ √τ √(Θ[c−θ_d] + Θ[c−θ_p]) η(t)
 *
 * ρ is a bistable "efficacy" variable (DOWN ≈ 0, UP ≈ 1). Synaptic weight
 * w = w0 + ρ (w1 − w0), with b = w1/w0. A population starts with fraction β in UP.
 *
 * The parameter set below is the paper's canonical set (hippocampal-culture-like STDP);
 * the paper also gives fits to other data (e.g. cortical slices) with different values.
 * Calcium transients are a phenomenological sum of exponentials (no NMDA/VGCC biophysics).
 */

export interface GBParams {
  tauCa: number; // ms
  Cpre: number;
  Cpost: number;
  D: number; // ms, presynaptic Ca delay
  thetaD: number;
  thetaP: number;
  gammaD: number;
  gammaP: number;
  tau: number; // ms (time constant of ρ)
  rhoStar: number;
  sigma: number;
  beta: number;
  b: number;
}

export const GB_DEFAULTS: GBParams = {
  tauCa: 20,
  Cpre: 1,
  Cpost: 2,
  D: 13.7,
  thetaD: 1,
  thetaP: 1.3,
  gammaD: 200,
  gammaP: 321.808,
  tau: 150000,
  rhoStar: 0.5,
  sigma: 2.8248,
  beta: 0.5,
  b: 5,
};

export interface PairingProtocol {
  deltaT: number; // ms, t_post − t_pre
  pairs: number;
  freqHz: number;
  /** 'pairing' = pre+post; 'pre-only' = presynaptic stimulation alone */
  mode: 'pairing' | 'pre-only' | 'post-only';
}

/**
 * Simulates M independent synapses (shared Ca²⁺ trace, independent noise) through a protocol.
 * Advances in chunks so it can be animated.
 */
export class GBSimulation {
  p: GBParams;
  proto: PairingProtocol;
  M: number;
  rho: Float64Array;
  initialUp: Uint8Array;
  c = 0;
  t = 0; // ms
  dt = 0.5; // ms
  readonly tEnd: number;
  preTimes: number[] = [];
  postTimes: number[] = [];
  /** time spent above each threshold, ms */
  timeAboveD = 0;
  timeAboveP = 0;
  private rng: RNG;
  private nextPre = 0;
  private nextPost = 0;
  private cPre = 0;
  private cPost = 0;
  private preArrivals: number[] = [];

  constructor(proto: PairingProtocol, params: Partial<GBParams> = {}, M = 100, seed = 5) {
    this.p = { ...GB_DEFAULTS, ...params };
    this.proto = proto;
    this.M = M;
    this.rng = new RNG(seed);
    this.rho = new Float64Array(M);
    this.initialUp = new Uint8Array(M);
    const nUp = Math.round(this.p.beta * M);
    for (let i = 0; i < M; i++) {
      this.initialUp[i] = i < nUp ? 1 : 0;
      this.rho[i] = this.initialUp[i];
    }
    const period = 1000 / proto.freqHz;
    const offset = Math.max(0, -proto.deltaT) + 20;
    for (let k = 0; k < proto.pairs; k++) {
      const tp = offset + k * period;
      if (proto.mode !== 'post-only') this.preTimes.push(tp);
      if (proto.mode !== 'pre-only') this.postTimes.push(tp + (proto.mode === 'pairing' ? proto.deltaT : 0));
    }
    this.preTimes.sort((a, b) => a - b);
    this.postTimes.sort((a, b) => a - b);
    const last = Math.max(this.preTimes.at(-1) ?? 0, this.postTimes.at(-1) ?? 0);
    this.tEnd = last + 200;
  }

  get done(): boolean {
    return this.t >= this.tEnd;
  }

  /** advance by up to `ms`; calls onSample every `sampleEvery` ms with (t, c) */
  advance(ms: number, onSample?: (t: number, c: number) => void, sampleEvery = 1) {
    const { p, dt } = this;
    const decay = Math.exp(-dt / p.tauCa);
    const tStop = Math.min(this.tEnd, this.t + ms);
    const sqrtDtTau = Math.sqrt(dt / p.tau);
    let nextSample = Math.ceil(this.t / sampleEvery) * sampleEvery;
    while (this.t < tStop) {
      // spikes
      while (this.nextPre < this.preTimes.length && this.preTimes[this.nextPre] <= this.t) {
        this.preArrivals.push(this.preTimes[this.nextPre] + p.D);
        this.nextPre++;
      }
      while (this.preArrivals.length && this.preArrivals[0] <= this.t) {
        this.cPre += p.Cpre;
        this.preArrivals.shift();
      }
      while (this.nextPost < this.postTimes.length && this.postTimes[this.nextPost] <= this.t) {
        this.cPost += p.Cpost;
        this.nextPost++;
      }
      const c = this.cPre + this.cPost;
      this.c = c;
      const aboveD = c > p.thetaD ? 1 : 0;
      const aboveP = c > p.thetaP ? 1 : 0;
      this.timeAboveD += aboveD * dt;
      this.timeAboveP += aboveP * dt;
      const noiseAmp = p.sigma * Math.sqrt(aboveD + aboveP) * sqrtDtTau;
      for (let i = 0; i < this.M; i++) {
        const r = this.rho[i];
        const drift = -r * (1 - r) * (p.rhoStar - r) + p.gammaP * (1 - r) * aboveP - p.gammaD * r * aboveD;
        let rn = r + (dt / p.tau) * drift;
        if (noiseAmp > 0) rn += noiseAmp * this.rng.gauss();
        this.rho[i] = rn;
      }
      this.cPre *= decay;
      this.cPost *= decay;
      this.t += dt;
      if (onSample && this.t >= nextSample) {
        onSample(this.t, c);
        nextSample += sampleEvery;
      }
    }
  }

  /** Synaptic strength after/before ratio, classifying each synapse by ρ ≷ ρ*. */
  strengthRatio(): number {
    const { b, rhoStar } = this.p;
    let before = 0;
    let after = 0;
    for (let i = 0; i < this.M; i++) {
      before += this.initialUp[i] ? b : 1;
      after += this.rho[i] > rhoStar ? b : 1;
    }
    return after / before;
  }

  upFraction(): number {
    let n = 0;
    for (const r of this.rho) if (r > this.p.rhoStar) n++;
    return n / this.M;
  }
}
