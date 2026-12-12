import { SynapseConfig, SynapseSim, DEFAULT_SYNAPSE_CONFIG } from '../../sim/synapse/synapse';
import { getTransmitter } from '../../sim/synapse/transmitters';
import { TraceBuffer } from '../../sim/util/buffers';
import { click } from '../../ui/bus';

export const isSlowSystem = (txId: string) => ['dopamine', 'serotonin', 'norepinephrine'].includes(txId);

/** Records traces from the synapse model and derives summary measurements. */
export class SynapseController {
  sim: SynapseSim;
  trace: TraceBuffer; // preV, postV, caLocal, Tc, Te, Isyn, messenger, R0, R1, R2
  windowMs: number;
  sampleDt: number;
  private nextSample = 0;
  /** per presynaptic spike: number of vesicles released within 5 ms */
  releasedPerSpike: number[] = [];
  private spikeWindowEnd = -1;
  private countInWindow = 0;
  private eventsSeen = 0;
  postPeakSinceSpike = -Infinity;
  lastPSP = NaN; // mV, peak deviation from baseline after the last presynaptic spike
  private baseline = -70;

  constructor(cfg: Partial<SynapseConfig>) {
    this.sim = new SynapseSim({ ...DEFAULT_SYNAPSE_CONFIG, ...cfg });
    this.windowMs = isSlowSystem(this.sim.cfg.transmitterId) ? 2500 : 120;
    this.sampleDt = this.windowMs / 2400;
    this.trace = new TraceBuffer(2500, 10);
    // settle postsynaptic holding potential
    for (let i = 0; i < 4000; i++) this.sim.step();
    this.sim.t = 0;
    this.sim.events = [];
    this.sim.preSpikes = [];
    this.sim.postSpikes = [];
    this.baseline = this.sim.Vpost;
  }

  get tx() {
    return getTransmitter(this.sim.cfg.transmitterId);
  }

  step() {
    const s = this.sim;
    const nPre = s.preSpikes.length;
    s.step();
    if (s.preSpikes.length > nPre) {
      click('pre');
      this.spikeWindowEnd = s.t + 5;
      this.countInWindow = 0;
      this.baseline = s.Vpost;
      this.postPeakSinceSpike = s.Vpost;
    }
    while (this.eventsSeen < s.events.length) {
      const e = s.events[this.eventsSeen++];
      if (!e.spontaneous && e.t <= this.spikeWindowEnd) this.countInWindow++;
      click('release');
    }
    if (this.spikeWindowEnd > 0 && s.t > this.spikeWindowEnd) {
      this.releasedPerSpike.push(this.countInWindow);
      if (this.releasedPerSpike.length > 50) this.releasedPerSpike.shift();
      this.spikeWindowEnd = -1;
    }
    if (isFinite(this.postPeakSinceSpike)) {
      const dev = s.Vpost - this.baseline;
      if (Math.abs(dev) > Math.abs(this.postPeakSinceSpike - this.baseline)) this.postPeakSinceSpike = s.Vpost;
      this.lastPSP = this.postPeakSinceSpike - this.baseline;
    }
    if (s.t >= this.nextSample) {
      this.nextSample = s.t + this.sampleDt;
      const r = s.receptors;
      this.trace.push(
        s.t,
        s.pre.V,
        s.postSpikingAt(s.t) ? 20 : s.Vpost,
        s.caLocal + s.caRes,
        Math.max(1e-7, s.Tc),
        Math.max(1e-7, s.Te),
        s.Isyn,
        s.messenger,
        r[0]?.out ?? 0,
        r[1]?.out ?? 0,
        r[2]?.out ?? 0,
      );
    }
    // keep event history bounded
    if (s.events.length > 4000) {
      const d = s.events.length - 3000;
      s.events.splice(0, d);
      this.eventsSeen -= d;
    }
  }

  advance(ms: number) {
    const n = Math.round(ms / this.sim.dt);
    for (let i = 0; i < n; i++) this.step();
  }

  meanRelease(): number {
    const a = this.releasedPerSpike;
    return a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
  }
}
