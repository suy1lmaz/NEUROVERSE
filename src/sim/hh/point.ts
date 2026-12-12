import { HH_DEFAULTS, HHParams, gateStep, phi, rates, steadyState } from './channels';

/**
 * Single-compartment ("space-clamped") Hodgkin–Huxley membrane patch.
 * Gating: exponential Euler. Voltage: conductance-implicit (unconditionally stable) update.
 */
export class HHPoint {
  V: number;
  m: number;
  h: number;
  n: number;
  p: HHParams;
  t = 0;

  constructor(params: Partial<HHParams> = {}) {
    this.p = { ...HH_DEFAULTS, ...params };
    this.V = -65;
    const ss = steadyState(this.V);
    this.m = ss.m;
    this.h = ss.h;
    this.n = ss.n;
  }

  /** @param I injected current density, µA/cm² (positive = depolarizing) */
  step(dt: number, I: number): void {
    const { V, p } = this;
    const ph = phi(p.temperature);
    this.m = gateStep(this.m, rates.am(V), rates.bm(V), dt, ph);
    this.h = gateStep(this.h, rates.ah(V), rates.bh(V), dt, ph);
    this.n = gateStep(this.n, rates.an(V), rates.bn(V), dt, ph);
    const gNa = p.gNa * this.m ** 3 * this.h;
    const gK = p.gK * this.n ** 4;
    const G = gNa + gK + p.gL;
    const E = gNa * p.ENa + gK * p.EK + p.gL * p.EL;
    this.V = ((p.Cm / dt) * V + E + I) / (p.Cm / dt + G);
    this.t += dt;
  }

  currents() {
    const { V, p } = this;
    return {
      INa: p.gNa * this.m ** 3 * this.h * (V - p.ENa),
      IK: p.gK * this.n ** 4 * (V - p.EK),
      IL: p.gL * (V - p.EL),
    };
  }
}
