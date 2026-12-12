import { describe, expect, it } from 'vitest';
import { JansenRit, JR_PRESETS } from './jansenRit';
import { JRSheet } from './jrSheet';
import { Kuramoto } from './kuramoto';
import { GBSimulation } from './plasticity';
import { peakFrequency, welch } from '../util/spectrum';

function jrPeak(params: object) {
  const jr = new JansenRit(params);
  const out: number[] = [];
  for (let i = 0; i < 80000; i++) {
    jr.step();
    if (i > 10000 && i % 10 === 0) out.push(jr.eeg); // 1 kHz
  }
  return peakFrequency(welch(out, 1000, 2048), 1, 60);
}

describe('Jansen–Rit', () => {
  it('produces an alpha-range rhythm with standard parameters', () => {
    const f = jrPeak({});
    console.log('JR peak', f.toFixed(2));
    expect(f).toBeGreaterThan(7);
    expect(f).toBeLessThan(13);
  });
  it('frequency scales with synaptic kinetics', () => {
    const slow = jrPeak(JR_PRESETS.find((p) => p.id === 'slow')!.params);
    const fast = jrPeak(JR_PRESETS.find((p) => p.id === 'fast')!.params);
    console.log('slow', slow.toFixed(2), 'fast', fast.toFixed(2));
    expect(fast).toBeGreaterThan(slow * 2);
  });
});

describe('Coupled Jansen–Rit sheet', () => {
  /** mean correlation between horizontally neighbouring columns' y1 − y2 */
  function neighbourCorr(K: number) {
    const sh = new JRSheet(8, 8, {}, K, 4);
    for (let i = 0; i < 20000; i++) sh.step();
    const T = 4000;
    const x = Array.from({ length: sh.n }, () => new Float64Array(T));
    for (let t = 0; t < T; t++) {
      for (let s = 0; s < 10; s++) sh.step();
      for (let k = 0; k < sh.n; k++) x[k][t] = sh.eeg(k);
    }
    const corr = (a: Float64Array, b: Float64Array) => {
      let ma = 0;
      let mb = 0;
      for (let i = 0; i < T; i++) {
        ma += a[i];
        mb += b[i];
      }
      ma /= T;
      mb /= T;
      let sab = 0;
      let saa = 0;
      let sbb = 0;
      for (let i = 0; i < T; i++) {
        sab += (a[i] - ma) * (b[i] - mb);
        saa += (a[i] - ma) ** 2;
        sbb += (b[i] - mb) ** 2;
      }
      return sab / Math.sqrt(saa * sbb);
    };
    let c = 0;
    let n = 0;
    for (let j = 0; j < 8; j++)
      for (let i = 0; i < 7; i++) {
        c += corr(x[j * 8 + i], x[j * 8 + i + 1]);
        n++;
      }
    return c / n;
  }
  it('lateral coupling (default K = 20) makes neighbouring columns more coherent', () => {
    const c0 = neighbourCorr(0);
    const c1 = neighbourCorr(20);
    console.log('neighbour corr K=0', c0.toFixed(2), 'K=20', c1.toFixed(2));
    expect(c0).toBeLessThan(0.15);
    expect(c1).toBeGreaterThan(c0 + 0.2);
  });
});

describe('Kuramoto', () => {
  it('synchronises above Kc and not below', () => {
    const lo = new Kuramoto({ N: 300, K: 0.3 * 1.596 * 2 * Math.PI * 0.5 });
    const hi = new Kuramoto({ N: 300, K: 3 * 1.596 * 2 * Math.PI * 0.5 });
    for (let i = 0; i < 5000; i++) {
      lo.step();
      hi.step();
    }
    console.log('R below', lo.R.toFixed(2), 'above', hi.R.toFixed(2));
    expect(hi.R).toBeGreaterThan(0.8);
    expect(lo.R).toBeLessThan(0.3);
  });
});

describe('Graupner–Brunel plasticity', () => {
  it('pre→post pairing potentiates, post→pre depresses', () => {
    const ltp = new GBSimulation({ deltaT: 10, pairs: 60, freqHz: 1, mode: 'pairing' });
    const ltd = new GBSimulation({ deltaT: -20, pairs: 60, freqHz: 1, mode: 'pairing' });
    ltp.advance(1e9);
    ltd.advance(1e9);
    console.log('LTP ratio', ltp.strengthRatio().toFixed(2), 'LTD ratio', ltd.strengthRatio().toFixed(2));
    expect(ltp.strengthRatio()).toBeGreaterThan(1.05);
    expect(ltd.strengthRatio()).toBeLessThan(0.95);
  });
});
