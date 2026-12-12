import { describe, expect, it } from 'vitest';
import { TissueNet } from './tissueNet';

function grid(n: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < n; i++) out.push([(i % 5) * 14, Math.floor(i / 5) * 12, (i % 3) * 10]);
  return out;
}

describe('TissueNet', () => {
  it('fires sparsely and irregularly without running away', () => {
    const n = 26;
    const inh = Array.from({ length: n }, (_, i) => i % 7 === 0);
    const net = new TissueNet(grid(n), inh, { seed: 11 });
    let maxBurst = 0;
    for (let k = 0; k < 600; k++) maxBurst = Math.max(maxBurst, net.step(0.1).length);
    const r = net.meanRate();
    expect(r).toBeGreaterThan(0.15);
    expect(r).toBeLessThan(3);
    // never the whole population at once
    expect(maxBurst).toBeLessThan(n / 2);
  });

  it('delivers a spike to neighbours after the conduction delay', () => {
    const net = new TissueNet(
      [
        [0, 0, 0],
        [30, 0, 0],
      ],
      [false, false],
      { fanOut: 1, speed: 30, driveHz: 0 },
    );
    net.v[1] = 0;
    net.v[0] = 1.05; // above threshold even after one leak step
    net.step(0.01);
    expect(net.spikeCount[0]).toBe(1);
    const before = net.v[1];
    net.step(0.5); // delay = 0.05 + 30/30 = 1.05 s: not yet arrived
    expect(net.v[1]).toBeCloseTo(before * Math.exp(-0.5 / 0.45), 2);
    net.step(0.7);
    expect(net.v[1]).toBeGreaterThan(0.1);
  });
});
