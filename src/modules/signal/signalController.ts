import { CABLE_PRESETS, Cable, CablePreset, probeThreshold } from '../../sim/hh/cable';
import { TraceBuffer } from '../../sim/util/buffers';

export interface SignalSettings {
  presetId: string;
  diameterUm: number;
  temperature: number;
  stimAmp: number; // nA
  stimDur: number; // ms
  bias: number; // µA/cm²
  naBlock: number;
  kBlock: number;
  protocol: 'single' | 'pair' | 'train';
  interval: number; // ms between pulses (pair / train)
  trainN: number;
}

export type Phase = 'rest' | 'depolarizing' | 'repolarizing' | 'hyperpolarized' | 'subthreshold';

/**
 * Wraps the HH cable with recording electrodes, stimulus protocols and measurements.
 * All quantities shown in the UI are computed here from the model state.
 */
export class SignalController {
  cable: Cable;
  preset: CablePreset;
  electrodes: number[];
  trace: TraceBuffer; // V e1,e2,e3, m,h,n, INa, IK, Istim
  stride: number;
  private k = 0;
  windowMs: number;
  restV = -65;
  baselineThreshold = NaN; // nA
  currentThreshold = NaN; // nA
  lastProbeT = -1;
  onsetV = NaN; // V at dV/dt > 10 mV/ms on the last spike (e1)
  lastPeak = NaN;
  velocity = NaN; // m/s
  spikeCount = 0;
  stimMarks: number[] = [];
  private prevV1 = -65;
  private armed = true;
  private peakTrack = -Infinity;
  private lastSpikeE = [NaN, NaN, NaN];

  constructor(public s: SignalSettings) {
    this.preset = CABLE_PRESETS.find((p) => p.id === s.presetId) ?? CABLE_PRESETS[0];
    this.cable = new Cable(this.preset, { diameterUm: s.diameterUm, temperature: s.temperature, naBlock: s.naBlock, kBlock: s.kBlock });
    this.cable.bias = s.bias;
    this.electrodes = [0.2, 0.5, 0.8].map((f) => this.cable.indexAt(f));
    this.windowMs = this.preset.myelinated ? 8 : 25;
    this.stride = Math.max(1, Math.round(0.01 / this.cable.dt));
    const cap = Math.ceil(this.windowMs / (this.cable.dt * this.stride)) + 10;
    this.trace = new TraceBuffer(cap, 9);
    this.settle();
  }

  /** run to steady state with the current bias, then reset the clock */
  settle() {
    const c = this.cable;
    const tEnd = c.t + 60;
    while (c.t < tEnd) c.step();
    c.t = 0;
    c.lastSpike.fill(-Infinity);
    c.spikeCount.fill(0);
    this.restV = c.V[this.electrodes[0]];
    this.prevV1 = this.restV;
    this.trace.clear();
    this.baselineThreshold = probeThreshold(c, this.s.stimDur, this.preset.maxStimNA, this.electrodes[0]);
    this.currentThreshold = this.baselineThreshold;
  }

  setLive(s: SignalSettings) {
    const biasChanged = s.bias !== this.s.bias;
    this.s = s;
    this.cable.bias = s.bias;
    this.cable.setChannelBlock(s.naBlock, s.kBlock);
    if (biasChanged) this.restV = NaN; // recomputed lazily
  }

  stimulate() {
    const c = this.cable;
    const t0 = c.t + 0.5;
    const n = this.s.protocol === 'single' ? 1 : this.s.protocol === 'pair' ? 2 : this.s.trainN;
    for (let k = 0; k < n; k++) {
      const start = t0 + k * this.s.interval;
      c.pulses.push({ start, dur: this.s.stimDur, amp: this.s.stimAmp });
      this.stimMarks.push(start);
    }
  }

  step() {
    const c = this.cable;
    c.step();
    c.pulses = c.pulses.filter((p) => p.start + p.dur > c.t - 1);
    const e = this.electrodes;
    const v1 = c.V[e[0]];
    const dv = (v1 - this.prevV1) / c.dt;
    if (this.armed && dv > 10 && v1 > -75) {
      this.onsetV = v1;
      this.armed = false;
      this.peakTrack = v1;
    }
    if (!this.armed) {
      this.peakTrack = Math.max(this.peakTrack, v1);
      if (dv < 0 && v1 < this.peakTrack - 5) {
        this.lastPeak = this.peakTrack;
        this.armed = v1 < -50;
      }
      if (v1 < -55) this.armed = true;
    }
    this.prevV1 = v1;
    // spike timing at electrodes → conduction velocity
    for (let k = 0; k < 3; k++) {
      const ls = c.lastSpike[e[k]];
      if (ls !== this.lastSpikeE[k] && isFinite(ls)) {
        this.lastSpikeE[k] = ls;
        if (k === 0) this.spikeCount++;
        if (k === 2 && isFinite(this.lastSpikeE[0]) && ls > this.lastSpikeE[0]) {
          const dx = (c.x[e[2]] - c.x[e[0]]) * 1e-6;
          this.velocity = dx / ((ls - this.lastSpikeE[0]) * 1e-3);
        }
      }
    }
    if (this.k++ % this.stride === 0) {
      const cur = c.currents(e[0]);
      this.trace.push(c.t, c.V[e[0]], c.V[e[1]], c.V[e[2]], c.m[e[0]], c.h[e[0]], c.nn[e[0]], cur.INa, cur.IK, c.stimCurrent(c.t));
    }
    const tMin = c.t - this.windowMs;
    while (this.stimMarks.length && this.stimMarks[0] < tMin) this.stimMarks.shift();
  }

  advance(ms: number) {
    const n = Math.round(ms / this.cable.dt);
    for (let i = 0; i < n; i++) this.step();
  }

  /** Re-measure the current threshold from the live state (numerical experiment). */
  probe() {
    this.currentThreshold = probeThreshold(this.cable, this.s.stimDur, this.preset.maxStimNA, this.electrodes[0]);
    this.lastProbeT = this.cable.t;
  }

  phase(): Phase {
    const v = this.cable.V[this.electrodes[0]];
    const n = this.trace.length;
    if (n < 3) return 'rest';
    const vPrev = this.trace.valueAt(0, n - 3);
    const dv = v - vPrev;
    const rest = isFinite(this.restV) ? this.restV : -65;
    if (v > -50 && dv > 0.05) return 'depolarizing';
    if (v > rest + 3 && dv < -0.05 && this.lastPeak > 0) return 'repolarizing';
    if (v < rest - 1.5) return 'hyperpolarized';
    if (Math.abs(v - rest) > 1.5) return 'subthreshold';
    return 'rest';
  }

  refractoryState(): { label: string; tone: 'exc' | 'warn' | 'inh' } {
    const b = this.baselineThreshold;
    const c = this.currentThreshold;
    if (!isFinite(c)) return { label: 'Absolute refractory — no spike even at max stimulus', tone: 'inh' };
    if (c > b * 1.08) return { label: `Relative refractory — threshold ×${(c / b).toFixed(2)}`, tone: 'warn' };
    if (c < b * 0.92) return { label: `Hyperexcitable — threshold ×${(c / b).toFixed(2)}`, tone: 'exc' };
    return { label: 'Excitable — at baseline threshold', tone: 'exc' };
  }
}
