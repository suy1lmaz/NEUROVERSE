import { describe, expect, it } from 'vitest';
import { BrunelNetwork, NETWORK_PRESETS, nuThreshold, NET_DEFAULTS, meanFieldInput, stationaryDensity } from './brunel';

function run(presetId: string, ms = 600) {
  const pr = NETWORK_PRESETS.find((p) => p.id === presetId)!;
  const nuExtHz = pr.eta * nuThreshold(NET_DEFAULTS);
  const net = new BrunelNetwork({ g: pr.g, nuExtHz });
  const t0 = performance.now();
  while (net.t < ms) net.step();
  const wall = performance.now() - t0;
  const r = net.meanRate(400);
  return { chi: net.synchrony(), cv: net.meanCV(), rE: r.E, rI: r.I, msPerSimMs: wall / ms };
}

describe('Brunel network regimes', () => {
  it('distinguishes synchronous and asynchronous states', () => {
    const out: Record<string, ReturnType<typeof run>> = {};
    for (const id of ['SR', 'AI', 'SIfast', 'SIslow']) {
      out[id] = run(id);
      const o = out[id];
      console.log(
        id.padEnd(7),
        `χ=${o.chi.toFixed(3)} CV=${o.cv.toFixed(2)} νE=${o.rE.toFixed(1)}Hz νI=${o.rI.toFixed(1)}Hz cost=${o.msPerSimMs.toFixed(2)}ms/ms`,
      );
    }
    expect(out.SR.chi).toBeGreaterThan(out.AI.chi * 1.5);
    expect(out.SR.cv).toBeLessThan(0.2); // regular
    expect(out.AI.cv).toBeGreaterThan(0.6); // irregular
    expect(out.AI.rE).toBeGreaterThan(1);
  }, 60000);
});

describe('Membrane-potential distribution vs diffusion theory', () => {
  it('matches the stationary Fokker–Planck density in the AI state', () => {
    const pr = NETWORK_PRESETS.find((p) => p.id === 'AI')!;
    const nuExtHz = pr.eta * nuThreshold(NET_DEFAULTS);
    const net = new BrunelNetwork({ g: pr.g, nuExtHz });
    while (net.t < 300) net.step();
    const lo = -10;
    const hi = net.p.theta;
    const B = 30;
    const hist = new Float64Array(B);
    let snaps = 0;
    while (net.t < 700) {
      for (let k = 0; k < 20; k++) net.step();
      snaps++;
      for (let i = 0; i < net.N; i++) {
        if (net.t < net.refUntil[i]) continue;
        const b = Math.floor(((net.V[i] - lo) / (hi - lo)) * B);
        if (b >= 0 && b < B) hist[b]++;
      }
    }
    const r = net.meanRate(400);
    const { mu, sigma } = meanFieldInput(net.p, net.CE, net.CI, r.E, r.I);
    const Vc = Array.from({ length: B }, (_, b) => lo + ((b + 0.5) * (hi - lo)) / B);
    const P = stationaryDensity({ mu, sigma, theta: net.p.theta, Vr: net.p.Vr, nu0Hz: (r.E * 4 + r.I) / 5, tauM: net.p.tauM }, Vc);
    const norm = (a: ArrayLike<number>) => {
      const s = Array.from(a).reduce((x, y) => x + y, 0);
      return Array.from(a, (v) => v / s);
    };
    const h = norm(hist);
    const p = norm(P);
    const mh = h.reduce((a, b) => a + b) / B;
    const mp = p.reduce((a, b) => a + b) / B;
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    for (let b = 0; b < B; b++) {
      sxy += (h[b] - mh) * (p[b] - mp);
      sxx += (h[b] - mh) ** 2;
      syy += (p[b] - mp) ** 2;
    }
    const corr = sxy / Math.sqrt(sxx * syy);
    console.log(`AI: μ=${mu.toFixed(1)} mV σ=${sigma.toFixed(1)} mV, ${snaps} snapshots, shape corr=${corr.toFixed(3)}`);
    expect(corr).toBeGreaterThan(0.9);
  }, 60000);
});
