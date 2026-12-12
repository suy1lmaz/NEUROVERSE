import { describe, expect, it } from 'vitest';
import { HHPoint } from './point';
import { CABLE_PRESETS, Cable, probeThreshold } from './cable';

function velocity(preset = CABLE_PRESETS[0]) {
  const c = new Cable(preset);
  const i1 = c.indexAt(0.25);
  const i2 = c.indexAt(0.75);
  c.pulses = [{ start: 0.1, dur: 0.5, amp: 1e9 }];
  const thr = probeThreshold(c, 0.5, preset.maxStimNA, c.indexAt(0.2));
  c.pulses = [{ start: 0.1, dur: 0.5, amp: thr * 2 }];
  while (c.t < 30 && c.spikeCount[i2] === 0) c.step();
  const dx = (c.x[i2] - c.x[i1]) * 1e-6; // m
  const dtMs = c.lastSpike[i2] - c.lastSpike[i1];
  return { v: dx / (dtMs * 1e-3), thr };
}

describe('Hodgkin–Huxley point model', () => {
  it('rests near −65 mV', () => {
    const n = new HHPoint();
    for (let i = 0; i < 5000; i++) n.step(0.01, 0);
    expect(n.V).toBeCloseTo(-65, 0);
  });

  it('fires an overshooting spike for a suprathreshold pulse', () => {
    const n = new HHPoint();
    let peak = -100;
    let minAfter = 0;
    for (let i = 0; i < 3000; i++) {
      n.step(0.01, n.t < 1 ? 20 : 0);
      peak = Math.max(peak, n.V);
      if (n.t > 5) minAfter = Math.min(minAfter, n.V);
    }
    expect(peak).toBeGreaterThan(30);
    expect(peak).toBeLessThan(50);
    expect(minAfter).toBeLessThan(-70); // after-hyperpolarisation
  });

  it('does not fire for a weak pulse', () => {
    const n = new HHPoint();
    let peak = -100;
    for (let i = 0; i < 2000; i++) {
      n.step(0.01, n.t < 1 ? 2 : 0);
      peak = Math.max(peak, n.V);
    }
    expect(peak).toBeLessThan(-50);
  });
});

describe('HH cable propagation', () => {
  it('squid axon conducts near HH-computed 18.8 m/s at 18.5 °C', () => {
    const { v, thr } = velocity(CABLE_PRESETS[0]);
    console.log('squid velocity m/s', v.toFixed(2), 'threshold nA', thr.toFixed(1));
    expect(v).toBeGreaterThan(14);
    expect(v).toBeLessThan(24);
  });

  it('thin fibre and myelinated fibre conduct', () => {
    const thin = velocity(CABLE_PRESETS[1]);
    const my = velocity(CABLE_PRESETS[2]);
    console.log('thin', thin.v.toFixed(3), 'm/s thr', thin.thr.toFixed(3), 'nA');
    console.log('myelinated', my.v.toFixed(2), 'm/s thr', my.thr.toFixed(3), 'nA');
    expect(thin.v).toBeGreaterThan(0.1);
    expect(thin.v).toBeLessThan(2);
    expect(my.v).toBeGreaterThan(thin.v * 5);
  });

  it('is refractory right after a spike', () => {
    const c = new Cable(CABLE_PRESETS[0]);
    const pi = c.indexAt(0.2);
    const base = probeThreshold(c, 0.5, c.preset.maxStimNA, pi);
    c.pulses = [{ start: 0, dur: 0.5, amp: base * 2 }];
    while (c.t < 1.5) c.step();
    c.pulses = [];
    const during = probeThreshold(c, 0.5, base * 10, pi);
    expect(during).toBeGreaterThan(base * 1.5);
  });
});
