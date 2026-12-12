import { HH_DEFAULTS, gateStep, phi, rates, steadyState } from './channels';

/**
 * Multicompartment axon cable with Hodgkin–Huxley membrane.
 *
 * MODEL STATUS
 *  - Unmyelinated presets: established mathematical model (HH kinetics + cable equation).
 *    Reproduces HH's computed propagation (~18.8 m/s for squid giant axon at 18.5 °C).
 *  - Myelinated preset: SIMPLIFIED model. Nodes of Ranvier use HH squid kinetics with
 *    10× channel density; internodes are passive with reduced capacitance/leak to represent
 *    myelin. Real mammalian nodes use Nav1.6 / Kv7 / K2P channels — not modelled here.
 *
 * Numerics: gating by exponential Euler; voltage by backward Euler on the coupled
 * (tridiagonal) system — unconditionally stable for the stiff axial coupling.
 *
 * Units: µm for geometry inputs, cm² areas, µF capacitance, mS conductance,
 * nA for electrode current, mV, ms.
 */

export const COMP_ACTIVE = 0; // unmyelinated HH membrane
export const COMP_NODE = 1; // node of Ranvier
export const COMP_INTERNODE = 2; // myelinated, passive

export interface CablePreset {
  id: string;
  label: string;
  description: string;
  myelinated: boolean;
  diameterUm: number;
  RiOhmCm: number;
  temperature: number;
  dt: number;
  /** unmyelinated geometry */
  compartmentUm?: number;
  nCompartments?: number;
  /** myelinated geometry */
  nNodes?: number;
  nodeLengthUm?: number;
  internodeUm?: number;
  internodeSegments?: number;
  nodeDensityScale?: number;
  myelinCm?: number; // µF/cm²
  myelinGL?: number; // mS/cm²
  /** electrode stimulus ceiling for UI and threshold probing, nA */
  maxStimNA: number;
  /** suggested real-time playback: simulated ms per wall-clock second */
  playbackMsPerSec: number;
  status: 'mathematical' | 'simplified';
}

export const CABLE_PRESETS: CablePreset[] = [
  {
    id: 'squid',
    label: 'Squid giant axon (HH 1952)',
    description:
      'Unmyelinated, 476 µm diameter, Ri = 35.4 Ω·cm, 18.5 °C — the configuration Hodgkin & Huxley used to compute a propagated action potential.',
    myelinated: false,
    diameterUm: 476,
    RiOhmCm: 35.4,
    temperature: 18.5,
    dt: 0.01,
    compartmentUm: 500,
    nCompartments: 100,
    playbackMsPerSec: 2.5,
    maxStimNA: 20000,
    status: 'mathematical',
  },
  {
    id: 'thin',
    label: 'Thin unmyelinated fibre (C-fibre scale)',
    description:
      '1 µm diameter, Ri = 100 Ω·cm. Uses squid HH kinetics on mammalian-scale geometry: geometry-driven slowing (v ∝ √d) is real, channel kinetics are not mammalian.',
    myelinated: false,
    diameterUm: 1,
    RiOhmCm: 100,
    temperature: 18.5,
    dt: 0.01,
    compartmentUm: 20,
    nCompartments: 100,
    playbackMsPerSec: 2,
    maxStimNA: 5,
    status: 'simplified',
  },
  {
    id: 'myelinated',
    label: 'Myelinated fibre (saltatory, simplified)',
    description:
      '10 µm diameter, 1 mm internodes, 1 µm nodes. HH kinetics at nodes (10× density), passive low-capacitance internodes. Shows saltatory conduction qualitatively.',
    myelinated: true,
    diameterUm: 10,
    RiOhmCm: 70,
    temperature: 18.5,
    dt: 0.002,
    nNodes: 21,
    nodeLengthUm: 1,
    internodeUm: 1000,
    internodeSegments: 5,
    nodeDensityScale: 10,
    myelinCm: 0.005,
    myelinGL: 0.001,
    playbackMsPerSec: 0.5,
    maxStimNA: 10,
    status: 'simplified',
  },
];

export interface Pulse {
  start: number; // ms
  dur: number; // ms
  amp: number; // nA
}

export interface CableOptions {
  diameterUm?: number;
  temperature?: number;
  /** 0..1, fraction of Na channels available (models TTX-like block, illustrative) */
  naBlock?: number;
  /** fraction of K channels blocked (TEA-like), 0..1 */
  kBlock?: number;
}

export class Cable {
  readonly preset: CablePreset;
  readonly n: number;
  readonly kind: Uint8Array;
  readonly x: Float64Array; // compartment centre, µm
  readonly len: Float64Array; // µm
  readonly area: Float64Array; // cm²
  readonly cap: Float64Array; // µF
  readonly gNa: Float64Array; // mS (absolute)
  readonly gK: Float64Array;
  readonly gL: Float64Array;
  readonly EL: Float64Array;
  readonly Gax: Float64Array; // mS between i and i+1
  V: Float64Array;
  m: Float64Array;
  h: Float64Array;
  nn: Float64Array;
  lastSpike: Float64Array;
  spikeCount: Uint32Array;
  t = 0;
  dt: number;
  temperature: number;
  diameterUm: number;
  readonly totalLengthUm: number;
  ENa = HH_DEFAULTS.ENa;
  EK = HH_DEFAULTS.EK;
  /** uniform bias current density on active membrane, µA/cm² */
  bias = 0;
  stimIndex = 0;
  pulses: Pulse[] = [];
  private aa: Float64Array;
  private bb: Float64Array;
  private cc: Float64Array;
  private dd: Float64Array;
  private naAvail: number;
  private kAvail: number;

  constructor(preset: CablePreset, opts: CableOptions = {}) {
    this.preset = preset;
    this.dt = preset.dt;
    this.temperature = opts.temperature ?? preset.temperature;
    this.diameterUm = opts.diameterUm ?? preset.diameterUm;
    this.naAvail = 1 - (opts.naBlock ?? 0);
    this.kAvail = 1 - (opts.kBlock ?? 0);

    const kinds: number[] = [];
    const lens: number[] = [];
    if (preset.myelinated) {
      const nN = preset.nNodes!;
      for (let k = 0; k < nN; k++) {
        kinds.push(COMP_NODE);
        lens.push(preset.nodeLengthUm!);
        if (k < nN - 1) {
          for (let s = 0; s < preset.internodeSegments!; s++) {
            kinds.push(COMP_INTERNODE);
            lens.push(preset.internodeUm! / preset.internodeSegments!);
          }
        }
      }
    } else {
      for (let k = 0; k < preset.nCompartments!; k++) {
        kinds.push(COMP_ACTIVE);
        lens.push(preset.compartmentUm!);
      }
    }
    const n = kinds.length;
    this.n = n;
    this.kind = Uint8Array.from(kinds);
    this.len = Float64Array.from(lens);
    this.x = new Float64Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) {
      this.x[i] = acc + lens[i] / 2;
      acc += lens[i];
    }
    this.totalLengthUm = acc;

    const dCm = this.diameterUm * 1e-4;
    this.area = new Float64Array(n);
    this.cap = new Float64Array(n);
    this.gNa = new Float64Array(n);
    this.gK = new Float64Array(n);
    this.gL = new Float64Array(n);
    this.EL = new Float64Array(n);
    const P = HH_DEFAULTS;
    for (let i = 0; i < n; i++) {
      const A = Math.PI * dCm * lens[i] * 1e-4;
      this.area[i] = A;
      if (kinds[i] === COMP_INTERNODE) {
        this.cap[i] = preset.myelinCm! * A;
        this.gL[i] = preset.myelinGL! * A;
        this.EL[i] = -65;
      } else {
        const s = kinds[i] === COMP_NODE ? preset.nodeDensityScale! : 1;
        this.cap[i] = P.Cm * A;
        this.gNa[i] = P.gNa * s * A;
        this.gK[i] = P.gK * s * A;
        this.gL[i] = P.gL * s * A;
        this.EL[i] = P.EL;
      }
    }
    // axial conductance between neighbours: G = π d² / (4 Ri Δx), Δx = centre distance
    this.Gax = new Float64Array(Math.max(0, n - 1));
    const xs = (Math.PI * dCm * dCm) / 4;
    for (let i = 0; i < n - 1; i++) {
      const dx = ((lens[i] + lens[i + 1]) / 2) * 1e-4;
      this.Gax[i] = (xs / (preset.RiOhmCm * dx)) * 1000; // S → mS
    }

    this.V = new Float64Array(n).fill(-65);
    const ss = steadyState(-65);
    this.m = new Float64Array(n).fill(ss.m);
    this.h = new Float64Array(n).fill(ss.h);
    this.nn = new Float64Array(n).fill(ss.n);
    this.lastSpike = new Float64Array(n).fill(-Infinity);
    this.spikeCount = new Uint32Array(n);
    this.aa = new Float64Array(n);
    this.bb = new Float64Array(n);
    this.cc = new Float64Array(n);
    this.dd = new Float64Array(n);
  }

  setChannelBlock(naBlock: number, kBlock: number) {
    this.naAvail = 1 - naBlock;
    this.kAvail = 1 - kBlock;
  }

  stimCurrent(t: number): number {
    let I = 0;
    for (const p of this.pulses) if (t >= p.start && t < p.start + p.dur) I += p.amp;
    return I;
  }

  step(): void {
    const { n, dt, V, m, h, nn, kind } = this;
    const ph = phi(this.temperature);
    const Istim = this.stimCurrent(this.t) * 1e-3; // nA → µA
    const { aa, bb, cc, dd } = this;
    for (let i = 0; i < n; i++) {
      const v = V[i];
      let G = this.gL[i];
      let E = this.gL[i] * this.EL[i];
      if (kind[i] !== COMP_INTERNODE) {
        m[i] = gateStep(m[i], rates.am(v), rates.bm(v), dt, ph);
        h[i] = gateStep(h[i], rates.ah(v), rates.bh(v), dt, ph);
        nn[i] = gateStep(nn[i], rates.an(v), rates.bn(v), dt, ph);
        const gna = this.gNa[i] * this.naAvail * m[i] ** 3 * h[i];
        const gk = this.gK[i] * this.kAvail * nn[i] ** 4;
        G += gna + gk;
        E += gna * this.ENa + gk * this.EK;
        E += this.bias * this.area[i];
      }
      const cdt = this.cap[i] / dt;
      const gl = i > 0 ? this.Gax[i - 1] : 0;
      const gr = i < n - 1 ? this.Gax[i] : 0;
      aa[i] = -gl;
      cc[i] = -gr;
      bb[i] = cdt + G + gl + gr;
      dd[i] = cdt * v + E + (i === this.stimIndex ? Istim : 0);
    }
    // Thomas algorithm
    for (let i = 1; i < n; i++) {
      const w = aa[i] / bb[i - 1];
      bb[i] -= w * cc[i - 1];
      dd[i] -= w * dd[i - 1];
    }
    const t1 = this.t + dt;
    let vNew = dd[n - 1] / bb[n - 1];
    this.updateV(n - 1, vNew, t1);
    for (let i = n - 2; i >= 0; i--) {
      vNew = (dd[i] - cc[i] * V[i + 1]) / bb[i];
      this.updateV(i, vNew, t1);
    }
    this.t = t1;
  }

  private updateV(i: number, vNew: number, t: number) {
    if (this.V[i] < 0 && vNew >= 0) {
      this.lastSpike[i] = t;
      this.spikeCount[i]++;
    }
    this.V[i] = vNew;
  }

  /** Ionic current densities at compartment i (µA/cm²), positive = outward. */
  currents(i: number) {
    if (this.kind[i] === COMP_INTERNODE) return { INa: 0, IK: 0, IL: (this.gL[i] / this.area[i]) * (this.V[i] - this.EL[i]) };
    const A = this.area[i];
    const v = this.V[i];
    return {
      INa: ((this.gNa[i] * this.naAvail) / A) * this.m[i] ** 3 * this.h[i] * (v - this.ENa),
      IK: ((this.gK[i] * this.kAvail) / A) * this.nn[i] ** 4 * (v - this.EK),
      IL: (this.gL[i] / A) * (v - this.EL[i]),
    };
  }

  /** Nearest compartment index that carries active membrane, for a fraction 0..1 of the length. */
  indexAt(frac: number): number {
    const target = frac * this.totalLengthUm;
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < this.n; i++) {
      if (this.kind[i] === COMP_INTERNODE) continue;
      const d = Math.abs(this.x[i] - target);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  /** Deep copy truncated to the first `upTo` compartments (sealed end) — used for threshold probing. */
  cloneTruncated(upTo = this.n): Cable {
    const c = Object.create(Cable.prototype) as Cable;
    const k = Math.min(upTo, this.n);
    const sl = <T extends Float64Array | Uint8Array | Uint32Array>(a: T, len = k) => a.slice(0, len) as T;
    Object.assign(c, {
      preset: this.preset,
      n: k,
      kind: sl(this.kind),
      x: sl(this.x),
      len: sl(this.len),
      area: sl(this.area),
      cap: sl(this.cap),
      gNa: sl(this.gNa),
      gK: sl(this.gK),
      gL: sl(this.gL),
      EL: sl(this.EL),
      Gax: sl(this.Gax, Math.max(0, k - 1)),
      V: sl(this.V),
      m: sl(this.m),
      h: sl(this.h),
      nn: sl(this.nn),
      lastSpike: sl(this.lastSpike),
      spikeCount: new Uint32Array(k),
      t: this.t,
      dt: this.dt,
      temperature: this.temperature,
      diameterUm: this.diameterUm,
      totalLengthUm: this.totalLengthUm,
      ENa: this.ENa,
      EK: this.EK,
      bias: this.bias,
      stimIndex: this.stimIndex,
      pulses: [],
      aa: new Float64Array(k),
      bb: new Float64Array(k),
      cc: new Float64Array(k),
      dd: new Float64Array(k),
      naAvail: this.naAvail,
      kAvail: this.kAvail,
    });
    return c;
  }
}

/**
 * Current threshold (nA) for a rectangular pulse applied *from the given state*:
 * minimal amplitude that drives the probe compartment above 0 mV within dur + window ms.
 * Returns Infinity if no spike up to maxNA (absolute refractory within the probe range).
 */
export function probeThreshold(
  cable: Cable,
  durMs: number,
  maxNA: number,
  probeIdx: number,
  windowMs = 4,
  iterations = 13,
): number {
  const truncate = Math.min(cable.n, probeIdx + Math.max(6, Math.ceil(probeIdx * 0.5)));
  const fires = (amp: number) => {
    const c = cable.cloneTruncated(truncate);
    c.pulses = [{ start: c.t, dur: durMs, amp }];
    const tEnd = c.t + durMs + windowMs;
    const before = c.spikeCount[probeIdx];
    while (c.t < tEnd) {
      c.step();
      if (c.spikeCount[probeIdx] > before) return true;
    }
    return false;
  };
  if (!fires(maxNA)) return Infinity;
  // geometric bisection: thresholds span orders of magnitude between fibre types
  let lo = maxNA * 1e-4;
  let hi = maxNA;
  if (fires(lo)) return lo;
  for (let k = 0; k < iterations; k++) {
    const mid = Math.sqrt(lo * hi);
    if (fires(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}
