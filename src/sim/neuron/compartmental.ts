import * as THREE from 'three';
import type { Morphology } from '../../geometry/neuron/morphology';
import { gateStep, phi, rates } from '../hh/channels';
import { RNG } from '../util/rng';

/**
 * Multi-compartment cable model built directly on a generated neuron morphology.
 *
 * MODEL STATUS: mathematical model (cable theory + Hodgkin–Huxley kinetics) on a simplified,
 * generated geometry.
 *  - Each branch is cut into compartments (~15 µm in dendrites, ~7 µm in the axon initial
 *    segment, 3 per myelinated internode, plus a 1 µm node of Ranvier after each internode).
 *  - C dV/dt = −I_ion + Σ g_axial (V_neighbour − V) + I_inj + I_syn, solved implicitly
 *    (backward Euler) with the Hines O(N) tree algorithm; HH gates by exponential Euler.
 *  - Active (HH, 18.5 °C) membrane in soma, hillock, AIS (3× Na⁺), nodes (10× Na⁺),
 *    unmyelinated axon and terminals. Dendrites are passive (spine area folded in ×1.8 on
 *    spiny dendrites). Internodes: C_m 0.03 µF/cm², almost no leak (compact myelin).
 *  - Geometry: lengths are as generated (1 scene unit = 10 µm); process radii are drawn
 *    exaggerated, so the model uses 0.4× the drawn radius (realistic µm diameters).
 * Squid HH kinetics (not mammalian channels); no dendritic active conductances.
 */

export type CompKind = 'soma' | 'dendrite' | 'spiny' | 'hillock' | 'ais' | 'axon' | 'internode' | 'node' | 'terminal' | 'ending';
export const KIND_INDEX: CompKind[] = ['soma', 'dendrite', 'spiny', 'hillock', 'ais', 'axon', 'internode', 'node', 'terminal', 'ending'];

interface Membrane {
  gNa: number; // mS/cm²
  gK: number;
  gL: number;
  EL: number; // mV
  cm: number; // µF/cm²
}
const HH_EL = -54.387;
const MEMBRANE: Record<CompKind, Membrane> = {
  soma: { gNa: 120, gK: 36, gL: 0.3, EL: HH_EL, cm: 1 },
  hillock: { gNa: 120, gK: 36, gL: 0.3, EL: HH_EL, cm: 1 },
  ais: { gNa: 360, gK: 54, gL: 0.3, EL: HH_EL, cm: 1 },
  axon: { gNa: 120, gK: 36, gL: 0.3, EL: HH_EL, cm: 1 },
  terminal: { gNa: 120, gK: 36, gL: 0.3, EL: HH_EL, cm: 1 },
  ending: { gNa: 120, gK: 36, gL: 0.3, EL: HH_EL, cm: 1 },
  node: { gNa: 1200, gK: 120, gL: 0.3, EL: HH_EL, cm: 1 },
  internode: { gNa: 0, gK: 0, gL: 0.001, EL: -65, cm: 0.03 },
  dendrite: { gNa: 0, gK: 0, gL: 0.05, EL: -65, cm: 1 },
  spiny: { gNa: 0, gK: 0, gL: 0.05, EL: -65, cm: 1 },
};
const SPINE_FACTOR = 1.8;
const RA = 150; // Ω·cm
const RSCALE = 0.4; // model radius / drawn radius
const UM = 10; // µm per scene unit
const ENA = 50;
const EK = -77;
const AXONAL: CompKind[] = ['hillock', 'ais', 'axon', 'internode', 'node', 'terminal'];

export interface Conditions {
  naBlock: number;
  demyelinated: boolean;
  temperature: number;
}

export interface Synapse {
  comp: number;
  weight: number; // nS peak-ish
  E: number; // mV
  A: number;
  B: number;
  lastT: number;
  rateHz: number; // Poisson background rate (0 = only manual)
  manual: boolean;
}
const TAU1 = 0.3; // ms (rise)
const TAU2 = 3; // ms (decay)
const SYN_NORM = (() => {
  const tp = ((TAU1 * TAU2) / (TAU2 - TAU1)) * Math.log(TAU2 / TAU1);
  return 1 / (-Math.exp(-tp / TAU1) + Math.exp(-tp / TAU2));
})();

export class MorphoCable {
  readonly N: number;
  readonly kind: Uint8Array;
  readonly parent: Int32Array;
  readonly a: Float32Array; // segment start (scene units, xyz)
  readonly b: Float32Array; // segment end
  readonly radiusUm: Float32Array;
  readonly lengthUm: Float32Array;
  readonly pathUm: Float32Array; // path distance from the soma
  readonly axonal: Uint8Array;
  private readonly cap: Float64Array; // µF
  private readonly gNa: Float64Array; // mS
  private readonly gK: Float64Array;
  private readonly gL: Float64Array;
  private readonly EL: Float64Array;
  private readonly gAx: Float64Array; // mS to parent
  private readonly d: Float64Array;
  private readonly rhs: Float64Array;
  V: Float64Array;
  m: Float64Array;
  h: Float64Array;
  n: Float64Array;
  Iinj: Float64Array; // nA
  /** sustained holding current (nA) into holdComp */
  holdNA = 0;
  holdComp = 0;
  synapses: Synapse[] = [];
  t = 0;
  dt = 0.025;
  temperature = 18.5;
  /** time of the last upward crossing of −20 mV per compartment */
  lastSpike: Float64Array;
  /** key recording sites */
  sites: { soma: number; ais: number; dendrite: number; terminal: number; input: number };
  private ph: number;
  private base!: { cap: Float64Array; gNa: Float64Array; gK: Float64Array; gL: Float64Array; EL: Float64Array };
  /** conditions currently applied on top of the baseline membrane */
  conditions: Conditions = { naBlock: 0, demyelinated: false, temperature: 18.5 };
  private rng = new RNG(11);
  private pulses: { comp: number; nA: number; from: number; to: number }[] = [];

  constructor(morph: Morphology) {
    const kind: number[] = [];
    const parent: number[] = [];
    const A: number[] = [];
    const Bv: number[] = [];
    const rad: number[] = [];
    const len: number[] = [];
    const sc = morph.soma.center;
    const somaR = Math.max(...morph.soma.radii);
    const rMean = (morph.soma.radii[0] + morph.soma.radii[1] + morph.soma.radii[2]) / 3;
    // compartment 0: soma (an equivalent sphere)
    kind.push(0);
    parent.push(-1);
    A.push(sc.x, sc.y, sc.z);
    Bv.push(sc.x, sc.y, sc.z);
    rad.push(rMean * UM);
    len.push(0);

    const segDist = (px: number, py: number, pz: number, i: number) => {
      const ax = A[i * 3];
      const ay = A[i * 3 + 1];
      const az = A[i * 3 + 2];
      const dx = Bv[i * 3] - ax;
      const dy = Bv[i * 3 + 1] - ay;
      const dz = Bv[i * 3 + 2] - az;
      const l2 = dx * dx + dy * dy + dz * dz;
      let u = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / l2 : 0;
      u = Math.max(0, Math.min(1, u));
      const qx = ax + dx * u - px;
      const qy = ay + dy * u - py;
      const qz = az + dz * u - pz;
      return Math.sqrt(qx * qx + qy * qy + qz * qz);
    };
    const attach = (p: THREE.Vector3) => {
      if (p.distanceTo(sc) < somaR * 1.35) return 0;
      let best = 0;
      let bd = Infinity;
      for (let i = 1; i < kind.length; i++) {
        const dd = segDist(p.x, p.y, p.z, i) - (kind[i] === 7 ? 1e-3 : 0);
        if (dd < bd) {
          bd = dd;
          best = i;
        }
      }
      return best;
    };
    const kOf = (part: string, spiny?: boolean, my?: boolean): CompKind =>
      part === 'dendrites' ? (spiny ? 'spiny' : 'dendrite') : part === 'axon' ? (my ? 'internode' : 'axon') : part === 'terminals' ? 'terminal' : part === 'receptorEndings' ? 'ending' : (part as CompKind);

    for (const br of morph.branches) {
      if (br.pts.length < 2) continue;
      const k = kOf(br.part, br.spiny, br.myelinated);
      const cum = [0];
      for (let i = 1; i < br.pts.length; i++) cum.push(cum[i - 1] + br.pts[i].distanceTo(br.pts[i - 1]));
      const total = cum[cum.length - 1];
      if (total <= 1e-6) continue;
      const segLen = k === 'internode' ? total / 3 : k === 'ais' ? 0.7 : k === 'hillock' ? 0.5 : 1.5;
      const nseg = Math.max(1, Math.round(total / segLen));
      const at = (s: number) => {
        let j = 1;
        while (j < cum.length - 1 && cum[j] < s) j++;
        const u = (s - cum[j - 1]) / Math.max(1e-9, cum[j] - cum[j - 1]);
        return br.pts[j - 1].clone().lerp(br.pts[j], Math.max(0, Math.min(1, u)));
      };
      let prev = attach(br.pts[0]);
      for (let s = 0; s < nseg; s++) {
        const p0 = at((s / nseg) * total);
        const p1 = at(((s + 1) / nseg) * total);
        const f = (s + 0.5) / nseg;
        kind.push(KIND_INDEX.indexOf(k));
        parent.push(prev);
        A.push(p0.x, p0.y, p0.z);
        Bv.push(p1.x, p1.y, p1.z);
        rad.push((br.r0 + (br.r1 - br.r0) * f) * RSCALE * UM);
        len.push((total / nseg) * UM);
        prev = kind.length - 1;
      }
      if (k === 'internode') {
        // node of Ranvier: 1 µm, same axon radius
        const end = br.pts[br.pts.length - 1];
        const dir = end.clone().sub(br.pts[br.pts.length - 2]).normalize();
        const e2 = end.clone().addScaledVector(dir, 0.1);
        kind.push(KIND_INDEX.indexOf('node'));
        parent.push(prev);
        A.push(end.x, end.y, end.z);
        Bv.push(e2.x, e2.y, e2.z);
        rad.push(br.r1 * RSCALE * UM);
        len.push(1);
      }
    }

    const N = kind.length;
    this.N = N;
    this.kind = Uint8Array.from(kind);
    this.parent = Int32Array.from(parent);
    this.a = Float32Array.from(A);
    this.b = Float32Array.from(Bv);
    this.radiusUm = Float32Array.from(rad);
    this.lengthUm = Float32Array.from(len);
    this.pathUm = new Float32Array(N);
    this.axonal = new Uint8Array(N);
    this.cap = new Float64Array(N);
    this.gNa = new Float64Array(N);
    this.gK = new Float64Array(N);
    this.gL = new Float64Array(N);
    this.EL = new Float64Array(N);
    this.gAx = new Float64Array(N);
    this.d = new Float64Array(N);
    this.rhs = new Float64Array(N);
    this.V = new Float64Array(N).fill(-65);
    this.m = new Float64Array(N);
    this.h = new Float64Array(N);
    this.n = new Float64Array(N);
    this.Iinj = new Float64Array(N);
    this.lastSpike = new Float64Array(N).fill(-1e9);

    const cm = 1e-4; // cm per µm
    for (let i = 0; i < N; i++) {
      const k = KIND_INDEX[this.kind[i]];
      const mem = MEMBRANE[k];
      const r = this.radiusUm[i] * cm;
      const L = this.lengthUm[i] * cm;
      let area = i === 0 ? 4 * Math.PI * r * r : 2 * Math.PI * r * L;
      if (k === 'spiny') area *= SPINE_FACTOR;
      this.cap[i] = mem.cm * area;
      this.gNa[i] = mem.gNa * area;
      this.gK[i] = mem.gK * area;
      this.gL[i] = mem.gL * area;
      this.EL[i] = mem.EL;
      this.axonal[i] = AXONAL.includes(k) ? 1 : 0;
      const p = this.parent[i];
      if (p >= 0) {
        const half = (j: number) => (j === 0 ? 0 : (RA * (this.lengthUm[j] * cm) * 0.5) / (Math.PI * (this.radiusUm[j] * cm) ** 2));
        this.gAx[i] = 1000 / (half(i) + half(p)); // mS
        this.pathUm[i] = this.pathUm[p] + (this.lengthUm[p] + this.lengthUm[i]) / 2;
      }
    }
    this.base = { cap: this.cap.slice(), gNa: this.gNa.slice(), gK: this.gK.slice(), gL: this.gL.slice(), EL: this.EL.slice() };
    this.ph = phi(this.temperature);
    const ss = (V: number) => ({
      m: rates.am(V) / (rates.am(V) + rates.bm(V)),
      h: rates.ah(V) / (rates.ah(V) + rates.bh(V)),
      n: rates.an(V) / (rates.an(V) + rates.bn(V)),
    });
    const s0 = ss(-65);
    this.m.fill(s0.m);
    this.h.fill(s0.h);
    this.n.fill(s0.n);

    // recording sites
    const farthest = (pred: (k: CompKind) => boolean) => {
      let best = -1;
      for (let i = 1; i < N; i++) if (pred(KIND_INDEX[this.kind[i]]) && (best < 0 || this.pathUm[i] > this.pathUm[best])) best = i;
      return best;
    };
    const ais = farthest((k) => k === 'ais');
    const dend = farthest((k) => k === 'dendrite' || k === 'spiny');
    const ending = farthest((k) => k === 'ending');
    const term = farthest((k) => k === 'terminal');
    this.sites = {
      soma: 0,
      ais: ais >= 0 ? ais : 0,
      dendrite: dend >= 0 ? dend : ending >= 0 ? ending : 0,
      terminal: term >= 0 ? term : farthest((k) => k === 'axon' || k === 'node'),
      input: ending >= 0 ? ending : 0,
    };
    // settle
    for (let i = 0; i < 2000; i++) this.step();
    this.t = 0;
    this.lastSpike.fill(-1e9);
  }

  /**
   * "What if" experiments, applied on top of the baseline membrane (and fully reversible):
   *  - naBlock: fraction of voltage-gated Na⁺ conductance blocked everywhere, as by a local
   *    anaesthetic such as lidocaine (or TTX at full block).
   *  - demyelinated: internodes lose their compact myelin and become bare passive membrane
   *    (C_m 1 µF/cm², leak 0.3 mS/cm²) with no Na⁺ channels, as in demyelinating disease.
   *  - temperature: HH kinetics scale with Q10 = 3 (cooling slows gating and conduction).
   */
  setConditions(c: Partial<Conditions>) {
    const next = { ...this.conditions, ...c };
    this.conditions = next;
    const b = this.base;
    const iInter = KIND_INDEX.indexOf('internode');
    for (let i = 0; i < this.N; i++) {
      const demy = next.demyelinated && this.kind[i] === iInter;
      this.cap[i] = demy ? (b.cap[i] / MEMBRANE.internode.cm) * 1 : b.cap[i];
      this.gL[i] = demy ? (b.gL[i] / MEMBRANE.internode.gL) * 0.3 : b.gL[i];
      this.EL[i] = demy ? HH_EL : b.EL[i];
      this.gNa[i] = b.gNa[i] * (1 - next.naBlock);
      this.gK[i] = b.gK[i];
    }
    this.temperature = next.temperature;
    this.ph = phi(next.temperature);
  }

  isActive(i: number) {
    return this.base.gNa[i] > 0;
  }
  kindOf(i: number): CompKind {
    return KIND_INDEX[this.kind[i]];
  }

  /** Midpoint of compartment i in scene units. */
  mid(i: number, out: THREE.Vector3) {
    return out.set((this.a[i * 3] + this.b[i * 3]) / 2, (this.a[i * 3 + 1] + this.b[i * 3 + 1]) / 2, (this.a[i * 3 + 2] + this.b[i * 3 + 2]) / 2);
  }

  /** Nearest compartment to a point (scene units), optionally restricted to some kinds. */
  nearest(p: THREE.Vector3, filter?: (k: CompKind) => boolean): number {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < this.N; i++) {
      if (filter && !filter(this.kindOf(i))) continue;
      const ax = this.a[i * 3];
      const ay = this.a[i * 3 + 1];
      const az = this.a[i * 3 + 2];
      const dx = this.b[i * 3] - ax;
      const dy = this.b[i * 3 + 1] - ay;
      const dz = this.b[i * 3 + 2] - az;
      const l2 = dx * dx + dy * dy + dz * dz;
      let u = l2 > 0 ? ((p.x - ax) * dx + (p.y - ay) * dy + (p.z - az) * dz) / l2 : 0;
      u = Math.max(0, Math.min(1, u));
      const d = (ax + dx * u - p.x) ** 2 + (ay + dy * u - p.y) ** 2 + (az + dz * u - p.z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  /** Square current pulse (nA) into compartment `comp`, starting now. */
  pulse(comp: number, nA: number, durMs: number) {
    this.pulses.push({ comp, nA, from: this.t, to: this.t + durMs });
  }
  clearPulses() {
    this.pulses = [];
  }

  addSynapse(comp: number, weightNS: number, E = 0, rateHz = 0, manual = true): Synapse {
    const s: Synapse = { comp, weight: weightNS, E, A: 0, B: 0, lastT: -1e9, rateHz, manual };
    this.synapses.push(s);
    return s;
  }
  activate(s: Synapse) {
    s.A += s.weight * SYN_NORM;
    s.B += s.weight * SYN_NORM;
    s.lastT = this.t;
  }

  step() {
    const { N, dt, V, m, h, n, d, rhs, parent, gAx } = this;
    const ph = this.ph;
    const t = this.t;
    // injected current
    this.Iinj.fill(0);
    if (this.holdNA) this.Iinj[this.holdComp] += this.holdNA;
    for (const p of this.pulses) if (t >= p.from && t < p.to) this.Iinj[p.comp] += p.nA;
    if (this.pulses.length && this.pulses[0].to < t) this.pulses = this.pulses.filter((p) => p.to >= t);
    // gates (exponential Euler at V^n) and the linear system
    for (let i = 0; i < N; i++) {
      const v = V[i];
      let G = this.gL[i];
      let E = this.gL[i] * this.EL[i];
      if (this.gNa[i] > 0) {
        m[i] = gateStep(m[i], rates.am(v), rates.bm(v), dt, ph);
        h[i] = gateStep(h[i], rates.ah(v), rates.bh(v), dt, ph);
        n[i] = gateStep(n[i], rates.an(v), rates.bn(v), dt, ph);
        const gna = this.gNa[i] * m[i] * m[i] * m[i] * h[i];
        const gk = this.gK[i] * n[i] * n[i] * n[i] * n[i];
        G += gna + gk;
        E += gna * ENA + gk * EK;
      }
      d[i] = this.cap[i] / dt + G;
      rhs[i] = (this.cap[i] / dt) * v + E + this.Iinj[i] * 1e-3;
    }
    // synapses (dual exponential conductance, implicit in V)
    const e1 = Math.exp(-dt / TAU1);
    const e2 = Math.exp(-dt / TAU2);
    for (const s of this.synapses) {
      if (s.rateHz > 0 && this.rng.uniform() < s.rateHz * dt * 1e-3) this.activate(s);
      s.A *= e1;
      s.B *= e2;
      const g = Math.max(0, s.B - s.A) * 1e-6; // nS → mS
      if (g > 0) {
        d[s.comp] += g;
        rhs[s.comp] += g * s.E;
      }
    }
    // axial coupling
    for (let i = 1; i < N; i++) {
      const p = parent[i];
      d[i] += gAx[i];
      d[p] += gAx[i];
    }
    // Hines elimination (parent index < child index)
    for (let i = N - 1; i >= 1; i--) {
      const p = parent[i];
      const f = -gAx[i] / d[i];
      d[p] -= f * -gAx[i];
      rhs[p] -= f * rhs[i];
    }
    V[0] = rhs[0] / d[0];
    for (let i = 1; i < N; i++) V[i] = (rhs[i] + gAx[i] * V[parent[i]]) / d[i];
    this.t = t + dt;
    // spike times (upward crossing of −20 mV)
    for (let i = 0; i < N; i++) if (V[i] > -20 && this.t - this.lastSpike[i] > 2 && this.gNa[i] > 0) this.lastSpike[i] = this.t;
  }

  /**
   * Smallest 1-ms current pulse (nA) into `comp` that evokes a spike at the AIS, by bisection
   * on a copy of the present state. Restores the state afterwards.
   */
  threshold(comp: number, durMs = 1): number {
    const save = { V: this.V.slice(), m: this.m.slice(), h: this.h.slice(), n: this.n.slice(), t: this.t, ls: this.lastSpike.slice(), pulses: this.pulses, syn: this.synapses, hold: this.holdNA };
    this.synapses = [];
    this.holdNA = 0;
    const fires = (nA: number) => {
      this.V.set(save.V);
      this.m.set(save.m);
      this.h.set(save.h);
      this.n.set(save.n);
      this.t = 0;
      this.lastSpike.fill(-1e9);
      this.pulses = [{ comp, nA, from: 0.5, to: 0.5 + durMs }];
      while (this.t < 8) this.step();
      return this.lastSpike[this.sites.ais] > 0 || this.lastSpike[0] > 0;
    };
    let lo = 0;
    let hi = 0.5;
    while (!fires(hi) && hi < 400) hi *= 2;
    for (let k = 0; k < 9; k++) {
      const mid = (lo + hi) / 2;
      if (fires(mid)) hi = mid;
      else lo = mid;
    }
    this.V.set(save.V);
    this.m.set(save.m);
    this.h.set(save.h);
    this.n.set(save.n);
    this.t = save.t;
    this.lastSpike.set(save.ls);
    this.pulses = save.pulses;
    this.synapses = save.syn;
    this.holdNA = save.hold;
    return hi;
  }
}
