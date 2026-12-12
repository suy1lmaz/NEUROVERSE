import { HHPoint } from '../hh/point';
import { RNG } from '../util/rng';
import { ReceptorParams, TransmitterParams, getTransmitter } from './transmitters';

/**
 * Chemical synapse simulator.
 *
 * Pipeline (each stage is an explicit model, see MODEL STATUS notes):
 *  1. Presynaptic action potential — HH point membrane (squid kinetics, 18.5 °C) used
 *     as a spike-shape generator. [mathematical model]
 *  2. Voltage-gated Ca²⁺ channels (P/Q-type-like), activation m², GHK-like linear
 *     driving force scaled by [Ca²⁺]o. [simplified]
 *  3. Nanodomain [Ca²⁺] (fast collapse, τ≈0.4 ms) + residual [Ca²⁺] (τ≈100 ms). [simplified]
 *  4. Release: per-vesicle rate k·Ca⁴/(Ca⁴+K⁴) — 4th-power Ca cooperativity
 *     (Dodge & Rahamimoff 1967). Stochastic, from a finite readily-releasable pool that
 *     refills with τ_rec (Tsodyks–Markram-style depression). [simplified, established principle]
 *  5. Cleft & extrasynaptic transmitter kinetics with diffusion, transporters, enzymes.
 *  6. Receptor kinetics (Destexhe et al. 1994 schemes).
 *  7. Postsynaptic lumped compartment: leaky integrate-and-fire (30 pF, τm = 20 ms).
 */

export interface SynapseConfig {
  transmitterId: string;
  receptorIds: string[];
  caOut: number; // mM
  rrpSize: number; // docked vesicles
  recoveryTauMs: number;
  transporterBlock: number; // 0..1
  enzymeBlock: number; // 0..1
  receptorScale: number; // multiplies gmax
  mgOut: number; // mM
  postHoldingPA: number; // pA
  seed: number;
}

export const DEFAULT_SYNAPSE_CONFIG: SynapseConfig = {
  transmitterId: 'glutamate',
  receptorIds: ['ampa', 'nmda'],
  caOut: 2,
  rrpSize: 8,
  recoveryTauMs: 500,
  transporterBlock: 0,
  enzymeBlock: 0,
  receptorScale: 1,
  mgOut: 1,
  postHoldingPA: 0,
  seed: 7,
};

export interface ReceptorState {
  p: ReceptorParams;
  R: number; // bound / open fraction
  G: number; // G-protein (GPCR only)
  out: number; // effective activation 0..1
  I: number; // current, pA (positive = outward)
}

export interface ReleaseEvent {
  t: number;
  slot: number;
  spontaneous: boolean;
}

const C_POST = 30; // pF
const GL_POST = 1.5; // nS → τm = 20 ms
const EL_POST = -70; // mV
const VTH_POST = -50;
const VRESET_POST = -65;
const TREF_POST = 2;

const CA_REST = 0.05; // µM
const CA_K = 25; // µM, half-activation of release sensor
const RELEASE_KMAX = 3; // 1/ms
const CA_INFLUX_K = 260; // µM/ms scale
const CA_TAU_LOCAL = 0.4; // ms
const CA_TAU_RES = 100; // ms
const CA_RES_FRACTION = 0.004;
const SPONT_RATE = 2e-4; // 1/ms per docked vesicle (~1–2 Hz minis per bouton)

/** Per-vesicle release rate (1/ms) at a given [Ca²⁺] (µM) — the model's 4th-power sensor. */
export function releaseRatePerMs(caUM: number): number {
  const c4 = caUM ** 4;
  return (RELEASE_KMAX * c4) / (c4 + CA_K ** 4) + SPONT_RATE;
}

/** Fraction of NMDA receptors NOT blocked by Mg²⁺ (Jahr & Stevens 1990 form used in step()). */
export function nmdaUnblocked(Vmv: number, mgMM: number): number {
  return 1 / (1 + Math.exp(-0.062 * Vmv) * (mgMM / 3.57));
}

export class SynapseSim {
  cfg: SynapseConfig;
  tx: TransmitterParams;
  pre: HHPoint;
  rng: RNG;
  t = 0;
  dt = 0.01;
  mCa = 0;
  caLocal = CA_REST;
  caRes = 0;
  ICa = 0; // normalised influx µM/ms
  docked: Uint8Array;
  Tc = 0; // cleft, mM
  Te = 0; // extrasynaptic, mM
  receptors: ReceptorState[] = [];
  Vpost = EL_POST;
  postRefUntil = -1;
  messenger = 0;
  /** cumulative fluxes (mM) — consumed by the visualisation for particle accounting */
  flux = { released: 0, diffusion: 0, uptake: 0, enzyme: 0, caIn: 0 };
  events: ReleaseEvent[] = [];
  preSpikes: number[] = [];
  postSpikes: number[] = [];
  stimQueue: number[] = []; // presynaptic pulse start times
  private prevPreV = -65;

  constructor(cfg: Partial<SynapseConfig> = {}) {
    this.cfg = { ...DEFAULT_SYNAPSE_CONFIG, ...cfg };
    this.tx = getTransmitter(this.cfg.transmitterId);
    this.pre = new HHPoint({ temperature: 18.5 });
    this.rng = new RNG(this.cfg.seed);
    this.docked = new Uint8Array(this.cfg.rrpSize).fill(1);
    this.buildReceptors();
    // settle presynaptic membrane
    for (let i = 0; i < 2000; i++) this.pre.step(this.dt, 0);
    this.pre.t = 0;
  }

  buildReceptors() {
    this.receptors = this.tx.receptors
      .filter((r) => this.cfg.receptorIds.includes(r.id))
      .map((p) => ({ p, R: 0, G: 0, out: 0, I: 0 }));
  }

  /** Update parameters that can change live without resetting state. */
  setLive(partial: Partial<SynapseConfig>) {
    const prevTx = this.cfg.transmitterId;
    this.cfg = { ...this.cfg, ...partial };
    if (partial.transmitterId && partial.transmitterId !== prevTx) {
      this.tx = getTransmitter(this.cfg.transmitterId);
      this.Tc = 0;
      this.Te = 0;
      this.messenger = 0;
    }
    if (partial.receptorIds || partial.transmitterId) this.buildReceptors();
    if (partial.rrpSize !== undefined && partial.rrpSize !== this.docked.length) {
      const d = new Uint8Array(this.cfg.rrpSize);
      for (let i = 0; i < d.length; i++) d[i] = i < this.docked.length ? this.docked[i] : 1;
      this.docked = d;
    }
  }

  /** Queue presynaptic spikes: n pulses at freqHz starting now. */
  stimulate(n = 1, freqHz = 20) {
    const isi = 1000 / freqHz;
    for (let k = 0; k < n; k++) this.stimQueue.push(this.t + 0.2 + k * isi);
  }

  private preCurrent(): number {
    // 0.5 ms, 40 µA/cm² pulses (well above threshold at 18.5 °C)
    for (const s of this.stimQueue) if (this.t >= s && this.t < s + 0.5) return 40;
    return 0;
  }

  step() {
    const { dt, cfg, tx } = this;
    const t = this.t;

    // 1. presynaptic membrane
    this.pre.step(dt, this.preCurrent());
    const V = this.pre.V;
    if (this.prevPreV < 0 && V >= 0) this.preSpikes.push(t);
    this.prevPreV = V;
    if (this.stimQueue.length && this.stimQueue[0] + 1 < t) this.stimQueue.shift();

    // 2. Ca²⁺ channel activation (m², τ = 0.3 ms)
    const mInf = 1 / (1 + Math.exp(-(V + 20) / 5));
    this.mCa += (dt * (mInf - this.mCa)) / 0.3;
    const drive = Math.max(0, 120 - V) / 185;
    this.ICa = CA_INFLUX_K * (cfg.caOut / 2) * this.mCa * this.mCa * drive;

    // 3. Ca²⁺ pools
    this.caLocal += dt * (this.ICa - (this.caLocal - CA_REST) / CA_TAU_LOCAL);
    this.caRes += dt * (CA_RES_FRACTION * this.ICa - this.caRes / CA_TAU_RES);
    this.flux.caIn += this.ICa * dt;

    // 4. vesicle release & recovery
    const rate = releaseRatePerMs(this.caLocal + this.caRes);
    const pRel = 1 - Math.exp(-rate * dt);
    const pRec = 1 - Math.exp(-dt / cfg.recoveryTauMs);
    let released = 0;
    for (let i = 0; i < this.docked.length; i++) {
      if (this.docked[i]) {
        if (this.rng.uniform() < pRel) {
          this.docked[i] = 0;
          released++;
          this.events.push({ t, slot: i, spontaneous: this.ICa < 0.5 });
        }
      } else if (this.rng.uniform() < pRec) {
        this.docked[i] = 1;
      }
    }

    // 5. transmitter kinetics
    const dRel = released * tx.quantum;
    this.Tc += dRel;
    this.flux.released += dRel;
    const upMax = tx.uptakeVmax * (1 - cfg.transporterBlock);
    const kEnz = tx.kEnzyme * (1 - cfg.enzymeBlock);
    const exch = tx.kDiff * (this.Tc - this.Te);
    const upC = (upMax * this.Tc) / (tx.uptakeKm + this.Tc);
    const enzC = kEnz * this.Tc;
    const upE = (upMax * this.Te) / (tx.uptakeKm + this.Te);
    const enzE = kEnz * this.Te;
    this.Tc = Math.max(0, this.Tc - dt * (exch + upC + enzC));
    this.Te = Math.max(0, this.Te + dt * (exch * tx.volumeRatio - upE - enzE - tx.kLoss * this.Te));
    this.flux.diffusion += dt * exch;
    this.flux.uptake += dt * (upC + upE);
    this.flux.enzyme += dt * (enzC + enzE);

    // 6. receptors
    let Isyn = 0;
    let msg = 0;
    const Vp = this.Vpost;
    for (const r of this.receptors) {
      const p = r.p;
      const T = p.site === 'synaptic' ? this.Tc : this.Te;
      if (p.kind === 'ionotropic') {
        r.R += dt * (p.alpha! * T * (1 - r.R) - p.beta! * r.R);
        const block = p.mgBlock ? nmdaUnblocked(Vp, cfg.mgOut) : 1;
        r.out = r.R * block;
      } else {
        r.R += dt * (p.K1! * T * (1 - r.R) - p.K2! * r.R);
        r.G += dt * (p.K3! * r.R - p.K4! * r.G);
        const gn = r.G ** p.nHill!;
        r.out = gn / (gn + p.Kd!);
      }
      r.R = Math.min(1, Math.max(0, r.R));
      if (p.kind === 'gpcr-messenger') {
        r.I = 0;
        msg = Math.max(msg, r.out);
      } else {
        r.I = p.gmax * cfg.receptorScale * r.out * (Vp - p.Erev);
        Isyn += r.I;
      }
    }
    this.messenger = msg;

    // 7. postsynaptic LIF compartment
    if (t >= this.postRefUntil) {
      this.Vpost += (dt * (-GL_POST * (Vp - EL_POST) - Isyn + cfg.postHoldingPA)) / C_POST;
      if (this.Vpost >= VTH_POST) {
        this.postSpikes.push(t);
        this.Vpost = VRESET_POST;
        this.postRefUntil = t + TREF_POST;
      }
    }
    this.t = t + dt;
  }

  /** Total synaptic current (pA, positive = outward / inhibitory). */
  get Isyn(): number {
    return this.receptors.reduce((s, r) => s + r.I, 0);
  }

  get dockedCount(): number {
    let n = 0;
    for (const d of this.docked) n += d;
    return n;
  }

  /** True during the brief spike-render window of the postsynaptic LIF (for plotting). */
  postSpikingAt(t: number): boolean {
    const last = this.postSpikes[this.postSpikes.length - 1];
    return last !== undefined && t - last < 0.5;
  }
}
