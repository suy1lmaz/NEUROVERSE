import { describe, expect, it } from 'vitest';
import { SynapseSim } from './synapse';

function singleAP(cfg: ConstructorParameters<typeof SynapseSim>[0], trials = 40) {
  let released = 0;
  let caPeak = 0;
  let vPeak = -100;
  let vMin = 0;
  let tcHalf = 0;
  for (let k = 0; k < trials; k++) {
    const s = new SynapseSim({ ...cfg, seed: 100 + k });
    s.stimulate(1);
    let above = 0;
    while (s.t < 60) {
      s.step();
      caPeak = Math.max(caPeak, s.caLocal);
      vPeak = Math.max(vPeak, s.Vpost);
      vMin = Math.min(vMin, s.Vpost);
      if (s.Tc > 0.05) above += s.dt;
    }
    tcHalf += above;
    released += s.events.filter((e) => !e.spontaneous).length;
  }
  return { pv: released / trials / 8, caPeak, vPeak, vMin, tcTime: tcHalf / trials };
}

describe('synapse model', () => {
  it('has physiological release probability and Ca²⁺ dependence', () => {
    const normal = singleAP({ caOut: 2 });
    const low = singleAP({ caOut: 1 });
    console.log('p_v(2mM)', normal.pv.toFixed(3), 'p_v(1mM)', low.pv.toFixed(3), 'Ca peak µM', normal.caPeak.toFixed(1));
    console.log('EPSP peak mV', normal.vPeak.toFixed(2));
    expect(normal.pv).toBeGreaterThan(0.1);
    expect(normal.pv).toBeLessThan(0.6);
    expect(low.pv).toBeLessThan(normal.pv / 3);
    expect(normal.vPeak).toBeGreaterThan(-68);
  });

  it('GABA-A hyperpolarises from a depolarised holding potential', () => {
    const r = singleAP({ transmitterId: 'gaba', receptorIds: ['gabaa'], postHoldingPA: 20 }, 10);
    console.log('IPSP min', r.vMin.toFixed(2));
    expect(r.vMin).toBeLessThan(-58);
  });

  it('AChE block prolongs cleft ACh', () => {
    const a = singleAP({ transmitterId: 'acetylcholine', receptorIds: ['nachr'] }, 10);
    const b = singleAP({ transmitterId: 'acetylcholine', receptorIds: ['nachr'], enzymeBlock: 0.95 }, 10);
    console.log('ACh time >0.05mM', a.tcTime.toFixed(3), 'blocked', b.tcTime.toFixed(3));
    expect(b.tcTime).toBeGreaterThan(a.tcTime * 2);
  });

  it('dopamine train activates D2 GIRK current slowly', () => {
    const s = new SynapseSim({ transmitterId: 'dopamine', receptorIds: ['d1', 'd2'] });
    s.stimulate(10, 20);
    let maxOut = 0;
    let maxMsg = 0;
    let peakTe = 0;
    while (s.t < 1500) {
      s.step();
      maxOut = Math.max(maxOut, s.receptors[1].out);
      maxMsg = Math.max(maxMsg, s.messenger);
      peakTe = Math.max(peakTe, s.Te);
    }
    console.log('DA Te peak µM', (peakTe * 1000).toFixed(2), 'D2 out', maxOut.toFixed(3), 'D1 msg', maxMsg.toFixed(3));
    expect(maxOut).toBeGreaterThan(0.05);
  });
});
