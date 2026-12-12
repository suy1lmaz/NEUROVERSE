import { describe, expect, it } from 'vitest';
import { buildMorphology } from '../../geometry/neuron/morphology';
import { MorphoCable } from './compartmental';

const TYPES = ['pyramidal', 'purkinje', 'interneuron', 'motor', 'sensory'] as const;

describe('Compartmental model on generated morphologies', () => {
  for (const type of TYPES) {
    it(`${type}: a suprathreshold pulse evokes a spike that reaches the axon terminal`, () => {
      const c = new MorphoCable(buildMorphology(type, 3));
      const input = c.sites.input;
      const t0 = performance.now();
      const thr = c.threshold(input);
      c.pulse(input, thr * 1.5, 1);
      const peak = new Float64Array(c.N).fill(-200);
      while (c.t < 25) {
        c.step();
        for (let i = 0; i < c.N; i++) if (c.V[i] > peak[i]) peak[i] = c.V[i];
      }
      const s = c.sites;
      const tAis = c.lastSpike[s.ais];
      const tSoma = c.lastSpike[0];
      const tTerm = c.lastSpike[s.terminal];
      const vel = (c.pathUm[s.terminal] - c.pathUm[s.ais]) / Math.max(1e-6, tTerm - tAis) / 1000; // m/s
      console.log(
        `${type.padEnd(11)} N=${c.N} thr=${thr.toFixed(2)} nA  AIS ${tAis.toFixed(2)} soma ${tSoma.toFixed(2)} terminal ${tTerm.toFixed(2)} ms (${c.pathUm[s.terminal].toFixed(0)} µm, ${vel.toFixed(2)} m/s)  dend peak ${peak[s.dendrite].toFixed(1)} mV  build+run ${(performance.now() - t0).toFixed(0)} ms`,
      );
      expect(tTerm).toBeGreaterThan(0); // spike reached the terminal
      expect(peak[s.terminal]).toBeGreaterThan(0);
      if (type !== 'sensory') expect(tAis).toBeLessThanOrEqual(tSoma + 0.05); // initiation at the AIS
    }, 60000);
  }

  it('pyramidal: a distal dendritic EPSP attenuates on its way to the soma', () => {
    const c = new MorphoCable(buildMorphology('pyramidal', 3));
    const site = c.sites.dendrite;
    const syn = c.addSynapse(site, 1.5, 0);
    c.activate(syn);
    let pSite = -200;
    let pSoma = -200;
    const v0s = c.V[site];
    const v0 = c.V[0];
    while (c.t < 30) {
      c.step();
      pSite = Math.max(pSite, c.V[site]);
      pSoma = Math.max(pSoma, c.V[0]);
    }
    const aSite = pSite - v0s;
    const aSoma = pSoma - v0;
    console.log(`distal EPSP: ${aSite.toFixed(2)} mV at ${c.pathUm[site].toFixed(0)} µm → ${aSoma.toFixed(3)} mV at soma`);
    expect(aSite).toBeGreaterThan(aSoma * 5);
    expect(aSoma).toBeGreaterThan(0);
  });

  /** time from the pulse to the spike at the terminal (Infinity if it never arrives) */
  const terminalDelay = (c: MorphoCable, nA: number) => {
    c.pulse(c.sites.input, nA, 1);
    const t0 = c.t;
    while (c.t < t0 + 25) c.step();
    return c.lastSpike[c.sites.terminal] > t0 ? c.lastSpike[c.sites.terminal] - t0 : Infinity;
  };

  it('what if: a local anaesthetic (Na⁺ block) raises threshold, and enough block stops firing', () => {
    const c = new MorphoCable(buildMorphology('pyramidal', 3));
    const thr0 = c.threshold(c.sites.input);
    c.setConditions({ naBlock: 0.6 });
    const thr60 = c.threshold(c.sites.input);
    c.setConditions({ naBlock: 0.95 });
    const d95 = terminalDelay(c, thr0 * 1.5);
    console.log(`Na⁺ block: threshold ${thr0.toFixed(2)} → ${thr60.toFixed(2)} nA at 60 %; terminal at 95 %: ${d95}`);
    expect(thr60).toBeGreaterThan(thr0 * 1.2);
    expect(d95).toBe(Infinity);
    c.setConditions({ naBlock: 0 });
    expect(c.threshold(c.sites.input)).toBeCloseTo(thr0, 1); // fully reversible
  }, 60000);

  it('what if: demyelination slows or blocks conduction; cooling slows it', () => {
    const base = new MorphoCable(buildMorphology('motor', 3));
    const thr = base.threshold(base.sites.input);
    const d0 = terminalDelay(base, thr * 1.5);
    const demy = new MorphoCable(buildMorphology('motor', 3));
    demy.setConditions({ demyelinated: true });
    const dD = terminalDelay(demy, thr * 1.5);
    const cold = new MorphoCable(buildMorphology('motor', 3));
    cold.setConditions({ temperature: 8 });
    const dC = terminalDelay(cold, thr * 1.5);
    console.log(`motor terminal delay: normal ${d0.toFixed(2)} ms, demyelinated ${dD}, cooled to 8 °C ${dC.toFixed(2)} ms`);
    expect(Number.isFinite(d0)).toBe(true);
    expect(dD).toBeGreaterThan(d0 * 1.3); // slower, or failed (Infinity)
    expect(dC).toBeGreaterThan(d0 * 1.3);
  }, 60000);
});
