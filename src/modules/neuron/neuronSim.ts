import type { Morphology } from '../../geometry/neuron/morphology';
import { Conditions, MorphoCable, Synapse } from '../../sim/neuron/compartmental';
import { TraceBuffer } from '../../sim/util/buffers';
import { RNG } from '../../sim/util/rng';
import { click } from '../../ui/bus';

export const SITE_COLORS = { soma: '#f4f7fb', ais: '#ffb347', dendrite: '#5fe6f5', terminal: '#ff6b9d', synapse: '#7dff9a' } as const;
export type SiteId = keyof typeof SITE_COLORS;

/** Runs the compartmental model of the displayed cell and records traces. */
export class NeuronSimController {
  cable: MorphoCable;
  trace = new TraceBuffer(1600, 5); // soma, ais, dendrite, terminal, last synapse site
  threshold: number;
  sampleDt = 0.05;
  private next = 0;
  barrage: Synapse[] = [];
  barrageRate = 0;
  synSite = -1;
  hasDendrites: boolean;
  spikesAtSoma: number[] = [];
  private lastSomaSpike = -1e9;
  private acc = 0;

  constructor(morph: Morphology) {
    this.cable = new MorphoCable(morph);
    const c = this.cable;
    this.threshold = c.threshold(c.sites.input);
    this.thresholdNow = this.threshold;
    // background synapses on the dendrites (80 % excitatory, 20 % inhibitory), weighted by length
    const rng = new RNG(5);
    const dend: number[] = [];
    let total = 0;
    for (let i = 1; i < c.N; i++) {
      const k = c.kindOf(i);
      if (k === 'dendrite' || k === 'spiny') {
        dend.push(i);
        total += c.lengthUm[i];
      }
    }
    this.hasDendrites = dend.length > 0;
    for (let s = 0; s < (dend.length ? 100 : 0); s++) {
      let r = rng.uniform() * total;
      let comp = dend[0];
      for (const i of dend) {
        r -= c.lengthUm[i];
        if (r <= 0) {
          comp = i;
          break;
        }
      }
      const inh = s % 5 === 4;
      this.barrage.push(c.addSynapse(inh ? (rng.uniform() < 0.5 ? 0 : comp) : comp, inh ? 1.2 : 0.7, inh ? -75 : 0, 0, false));
    }
  }

  setBarrage(rateHz: number) {
    this.barrageRate = rateHz;
    for (const s of this.barrage) s.rateHz = rateHz;
  }

  /** threshold under the current "what if" conditions (threshold stays the healthy baseline) */
  thresholdNow = 0;
  setConditions(c: Partial<Conditions>) {
    this.cable.setConditions(c);
    this.thresholdNow = this.cable.threshold(this.cable.sites.input);
  }

  fire(mult: number) {
    const c = this.cable;
    c.pulse(c.sites.input, this.threshold * mult, 1);
  }

  addSynapse(comp: number, weightNS: number, inhibitory: boolean) {
    const s = this.cable.addSynapse(comp, weightNS, inhibitory ? -75 : 0, 0, true);
    this.synSite = comp;
    this.cable.activate(s);
    return s;
  }
  fireManual() {
    for (const s of this.cable.synapses) if (s.manual) this.cable.activate(s);
  }
  clearManual() {
    this.cable.synapses = this.cable.synapses.filter((s) => !s.manual);
    this.synSite = -1;
  }

  advance(ms: number) {
    const c = this.cable;
    this.acc += ms;
    const n = Math.min(4000, Math.floor(this.acc / c.dt));
    this.acc -= n * c.dt;
    if (this.acc > 1) this.acc = 0;
    c.holdComp = c.sites.input;
    for (let k = 0; k < n; k++) {
      c.step();
      if (c.lastSpike[0] !== this.lastSomaSpike && c.lastSpike[0] > 0) {
        this.lastSomaSpike = c.lastSpike[0];
        this.spikesAtSoma.push(c.lastSpike[0]);
        click('soma');
        if (this.spikesAtSoma.length > 200) this.spikesAtSoma.shift();
      }
      if (c.t >= this.next) {
        this.next = c.t + this.sampleDt;
        const s = c.sites;
        this.trace.push(c.t, c.V[s.soma], c.V[s.ais], c.V[s.dendrite], c.V[s.terminal], this.synSite >= 0 ? c.V[this.synSite] : NaN);
      }
    }
  }

  /** Firing rate at the soma over the last `win` ms. */
  rate(win = 500) {
    const t = this.cable.t;
    return (this.spikesAtSoma.filter((x) => x > t - win).length / Math.min(win, Math.max(1, t))) * 1000;
  }
}
