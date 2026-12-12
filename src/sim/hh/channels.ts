/**
 * Hodgkin–Huxley (1952) squid giant-axon channel kinetics.
 *
 * MODEL STATUS: Established mathematical model (Hodgkin & Huxley, J Physiol 117:500, 1952),
 * written in the modern sign convention (inside negative, resting ≈ −65 mV).
 *
 * Units: V in mV, rates in 1/ms, conductances in mS/cm², current density in µA/cm²,
 * capacitance in µF/cm².
 *
 * Temperature dependence uses the Q10 = 3 factor from the original paper:
 *   φ = 3^((T − 6.3 °C)/10)
 */

export interface HHParams {
  gNa: number; // mS/cm²
  gK: number; // mS/cm²
  gL: number; // mS/cm²
  ENa: number; // mV
  EK: number; // mV
  EL: number; // mV
  Cm: number; // µF/cm²
  temperature: number; // °C
}

export const HH_DEFAULTS: HHParams = {
  gNa: 120,
  gK: 36,
  gL: 0.3,
  ENa: 50,
  EK: -77,
  EL: -54.387,
  Cm: 1,
  temperature: 6.3,
};

export const phi = (T: number) => Math.pow(3, (T - 6.3) / 10);

/** x / (1 − exp(−x/k)) with the removable singularity at x = 0 handled. */
function vtrap(x: number, k: number): number {
  const r = x / k;
  if (Math.abs(r) < 1e-6) return k * (1 + r / 2);
  return x / (1 - Math.exp(-r));
}

export const rates = {
  am: (V: number) => 0.1 * vtrap(V + 40, 10),
  bm: (V: number) => 4 * Math.exp(-(V + 65) / 18),
  ah: (V: number) => 0.07 * Math.exp(-(V + 65) / 20),
  bh: (V: number) => 1 / (1 + Math.exp(-(V + 35) / 10)),
  an: (V: number) => 0.01 * vtrap(V + 55, 10),
  bn: (V: number) => 0.125 * Math.exp(-(V + 65) / 80),
};

export function steadyState(V: number) {
  const m = rates.am(V) / (rates.am(V) + rates.bm(V));
  const h = rates.ah(V) / (rates.ah(V) + rates.bh(V));
  const n = rates.an(V) / (rates.an(V) + rates.bn(V));
  return { m, h, n };
}

/**
 * Exponential-Euler update of a gating variable (exact for fixed V over dt).
 * x∞ = α/(α+β), τ = 1/(φ(α+β)).
 */
export function gateStep(x: number, a: number, b: number, dt: number, ph: number): number {
  const s = (a + b) * ph;
  const xinf = a / (a + b);
  return xinf + (x - xinf) * Math.exp(-dt * s);
}
