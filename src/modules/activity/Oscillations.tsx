import { Canvas } from '@react-three/fiber';
import { Snap } from '../../ui/Snap';
import { useEffect, useMemo, useState } from 'react';
import { JR_DEFAULTS, JR_PRESETS, JRParams, JansenRit } from '../../sim/activity/jansenRit';
import { JRSheet } from '../../sim/activity/jrSheet';
import { TraceBuffer } from '../../sim/util/buffers';
import { EEG_BANDS, bandPower, peakFrequency, welch } from '../../sim/util/spectrum';
import { Bars } from '../../ui/charts/Bars';
import { Plot, PlotFrame } from '../../ui/charts/Plot';
import { Btn, ExpandBtn, FireIcon, Panel, Segmented, SimControls, Slider, Stat, StatusBadge, Toggle } from '../../ui/controls';
import { SERIES } from '../../ui/theme';
import { useSimLoop, useSpaceToggle } from '../../ui/useSimLoop';
import { ColumnView, OscCtl, SheetView, oscHover } from './OscillationScene';
import { HoverTip } from './sceneKit';

const BAND_COLORS = [SERIES[4], SERIES[1], SERIES[0], SERIES[2], SERIES[3]];

type View = 'column' | 'sheet';

class JRController implements OscCtl {
  jr: JansenRit;
  sheet: JRSheet | null = null;
  mode: View = 'column';
  trace = new TraceBuffer(8192, 3); // eeg, pyramidal rate, input
  private k = 0;
  constructor(p: Partial<JRParams>) {
    this.jr = new JansenRit(p);
    // discard the initial transient
    for (let i = 0; i < 20000; i++) this.jr.step();
    this.jr.t = 0;
  }
  setMode(m: View, K: number) {
    if (m === this.mode) return;
    this.mode = m;
    this.trace.clear();
    this.k = 0;
    if (m === 'sheet' && !this.sheet) {
      this.sheet = new JRSheet(12, 12, this.jr.p, K);
      for (let i = 0; i < 5000; i++) this.sheet.step(); // discard transient
      this.sheet.t = 0;
    }
  }
  advance(sec: number) {
    if (this.mode === 'sheet' && this.sheet) {
      const sh = this.sheet;
      const n = Math.round(sec / sh.dt);
      for (let i = 0; i < n; i++) {
        sh.step();
        if (this.k++ % 10 === 0) {
          let r = 0;
          for (let j = 0; j < sh.n; j++) r += sh.rate[j];
          this.trace.push(sh.t, sh.meanEEG(), r / sh.n, 0);
        }
      }
      return;
    }
    const n = Math.round(sec / this.jr.dt);
    for (let i = 0; i < n; i++) {
      this.jr.step();
      if (this.k++ % 10 === 0) this.trace.push(this.jr.t, this.jr.eeg, this.jr.pyramidalRate, 0); // 1 kHz
    }
  }
  get t() {
    return this.mode === 'sheet' && this.sheet ? this.sheet.t : this.jr.t;
  }
}

export function Oscillations() {
  const [p, setP] = useState<JRParams>(JR_DEFAULTS);
  const [preset, setPreset] = useState('alpha');
  const [resetN, setResetN] = useState(0);
  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [view, setView] = useState<View>('column');
  const [K, setK] = useState(20);
  const [labels, setLabels] = useState(true);
  const [tall, setTall] = useState(false);
  const ctl = useMemo(() => new JRController(p), [resetN]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    ctl.jr.p = { ...p };
    if (ctl.sheet) ctl.sheet.p = { ...p };
  }, [ctl, p]);
  useEffect(() => {
    ctl.setMode(view, K);
    if (ctl.sheet) ctl.sheet.K = K;
  }, [ctl, view, K]);
  const ref = useMemo(() => ({ get current() { return ctl; } }), [ctl]);
  useSimLoop((s) => ctl.advance(s), running, speed, 0.25);
  useSpaceToggle(() => setRunning((r) => !r));

  const [spec, setSpec] = useState<{ f: number[]; p: number[]; bands: number[]; peak: number }>({ f: [], p: [], bands: [0, 0, 0, 0, 0], peak: 0 });
  useEffect(() => {
    const id = setInterval(() => {
      const tr = ctl.trace;
      if (tr.length < 1024) return;
      const sig = tr.channel(0).slice(-4096);
      const w = welch(sig, 1000, 1024);
      const bands = EEG_BANDS.map((b) => bandPower(w, b.lo, b.hi));
      setSpec({ f: Array.from(w.freqs), p: Array.from(w.power).map((v) => Math.max(v, 1e-8)), bands, peak: peakFrequency(w, 1, 80) });
    }, 300);
    return () => clearInterval(id);
  }, [ctl]);

  const set = (patch: Partial<JRParams>) => {
    setPreset('');
    setP((x) => ({ ...x, ...patch }));
  };
  const tr = ctl.trace;
  const win = 4;
  const tAxis = () => Array.from({ length: tr.length }, (_, i) => tr.timeAt(i));
  const eegFrame = (): PlotFrame => ({
    series: [{ id: 'eeg', label: 'y₁ − y₂', color: SERIES[0], x: tAxis(), y: tr.channel(0), width: 1.5 }],
    xRange: [Math.max(0, ctl.t - win), Math.max(win, ctl.t)],
  });
  const rateFrame = (): PlotFrame => ({
    series: [{ id: 'r', label: 'Pyramidal rate', color: SERIES[2], x: tAxis(), y: tr.channel(1), width: 1.5, area: true }],
    xRange: [Math.max(0, ctl.t - win), Math.max(win, ctl.t)],
    yRange: [0, 2 * p.e0],
  });
  const specFrame = (): PlotFrame => ({
    series: [{ id: 'psd', label: 'PSD', color: SERIES[0], x: spec.f, y: spec.p }],
    xRange: [0, 60],
    bands: EEG_BANDS.map((b, i) => ({ from: b.lo, to: Math.min(60, b.hi), label: b.label.split(' ')[0], color: `${BAND_COLORS[i]}1c` })),
    vLines: spec.peak ? [{ value: spec.peak, label: `${spec.peak.toFixed(1)} Hz`, color: 'rgba(240,86,107,0.6)' }] : [],
  });
  const total = spec.bands.reduce((a, b) => a + b, 0) || 1;

  return (
    <div className="module">
      <aside className="sidebar left">
        <Panel title="Cortical column (Jansen–Rit)" right={<StatusBadge status="mathematical" />}>
          <div className="btn-grid" style={{ gridTemplateColumns: '1fr' }}>
            {JR_PRESETS.map((pr) => (
              <Btn
                key={pr.id}
                className={preset === pr.id ? 'primary' : ''}
                onClick={() => {
                  setPreset(pr.id);
                  setP({ ...JR_DEFAULTS, ...pr.params });
                }}
              >
                {pr.label}
              </Btn>
            ))}
          </div>
          {preset && <p className="note">{JR_PRESETS.find((x) => x.id === preset)!.note}</p>}
        </Panel>
        <Panel title="Parameters">
          <Slider label="A — excitatory gain" value={p.A} min={1} max={8} step={0.05} unit="mV" onChange={(v) => set({ A: v })} />
          <Slider label="B — inhibitory gain" value={p.B} min={5} max={50} step={0.5} unit="mV" onChange={(v) => set({ B: v })} />
          <Slider label="a — excitatory rate (1/τ_e)" value={p.a} min={30} max={250} step={1} unit="s⁻¹" onChange={(v) => set({ a: v })} />
          <Slider label="b — inhibitory rate (1/τ_i)" value={p.b} min={15} max={125} step={1} unit="s⁻¹" onChange={(v) => set({ b: v })} />
          <Slider label="C — connectivity" value={p.C} min={60} max={250} step={1} onChange={(v) => set({ C: v })} />
          <Slider label="Input p — mean" value={p.pMean} min={0} max={400} step={1} unit="pulses/s" onChange={(v) => set({ pMean: v })} />
          <Slider label="Input p — noise SD" value={p.pStd} min={0} max={100} step={1} unit="pulses/s" onChange={(v) => set({ pStd: v })} />
        </Panel>
        <Panel title="Simulation">
          <SimControls
            running={running}
            onToggle={() => setRunning(!running)}
            onReset={() => setResetN((n) => n + 1)}
            onStep={() => ctl.advance(0.05)}
            speed={speed}
            onSpeed={setSpeed}
            speedRange={[0.05, 4]}
            speedUnit="s/s"
            time={ctl.t}
            timeUnit="s"
          />
        </Panel>
        <Panel title="3D view">
          <Segmented<View>
            small
            options={[
              { id: 'column', label: 'Cortical column' },
              { id: 'sheet', label: 'Coupled sheet' },
            ]}
            value={view}
            onChange={setView}
          />
          {view === 'sheet' && (
            <>
              <Slider
                label="Lateral coupling K"
                value={K}
                min={0}
                max={80}
                step={1}
                unit="pulses/s per s⁻¹"
                onChange={setK}
                hint="0 = independent columns (neighbour correlation ≈ 0.1). K ≈ 20 makes neighbours coherent (≈ 0.4). Very strong coupling (≳ 60) pushes the columns out of their alpha regime and coherence drops again."
              />
              <Btn onClick={() => ctl.sheet?.stimulate(5.5, 5.5)}>
                <FireIcon />
                Stimulate centre (15 ms pulse)
              </Btn>
              <p className="note">Click anywhere on the sheet to stimulate that spot. Charts show the sheet average.</p>
            </>
          )}
          <Toggle label="Labels" value={labels} onChange={setLabels} />
        </Panel>
      </aside>
      <div className={`stage split ${tall ? 'tall' : ''}`}>
        <div className="viewport">
          <Canvas key={view} camera={{ position: view === 'column' ? [60, 48, 150] : [0, 50, 96], fov: 42 }} dpr={[1, 2]}>
            <Snap />
            {view === 'column' ? <ColumnView ctl={ref} labels={labels} /> : <SheetView ctl={ref} labels={labels} />}
          </Canvas>
          <HoverTip source={oscHover} />
          <div className="stage-top">
            <span className="phase">
              {view === 'column' ? 'Cell brightness = model population firing rate S(v) · hover a layer for values' : 'Colour & height = each column’s y₁ − y₂ relative to the sheet mean'}
            </span>
            <ExpandBtn className="push-right" labelled tall={tall} onToggle={() => setTall(!tall)} />
          </div>
          <div className="stage-badges">
            {view === 'column' ? (
              <>
                <StatusBadge
                  status="mathematical"
                  note="From the Jansen–Rit model: population brightness (rates), thalamic input particles (p(t)), apical current & dipole (y₁ − y₂ fluctuation), EEG trace and spectrogram."
                />
                <StatusBadge
                  status="illustrative"
                  note="Cell shapes, counts and layer positions are schematic. Individual flashes are random (Poisson) at the model's population rate. The scalp stack shows where EEG is recorded; no volume-conduction model is computed."
                />
              </>
            ) : (
              <StatusBadge
                status="simplified"
                note="144 Jansen–Rit columns with nearest-neighbour coupling and no conduction delays (see Models guide). Not fitted to cortical data."
              />
            )}
            <span className="hint">
              {view === 'column' ? (
                <>
                  <span style={{ color: '#0aa8bb' }}>●</span> pyramidal <span style={{ color: '#4a86e8' }}>●</span> exc. interneurons <span style={{ color: '#8b6cf0' }}>●</span> inh.
                  interneurons <span style={{ color: '#ffcf7a' }}>●</span> thalamic input
                </>
              ) : (
                <>
                  <span style={{ color: '#7ff3ff' }}>■</span> above mean <span style={{ color: '#a78bfa' }}>■</span> below mean
                </>
              )}
            </span>
          </div>
        </div>
        <div className="charts">
          <div className="chart-card span2">
            <div className="chart-title">
              EEG-like signal: mean pyramidal PSP <em>mV · neural-mass proxy, not scalp EEG</em>
            </div>
            <Plot frame={eegFrame} xLabel="time (s)" yLabel="y₁−y₂ (mV)" height={150} />
          </div>
          <div className="chart-card span2">
            <div className="chart-title">
              Pyramidal population firing rate <em>spikes/s</em>
            </div>
            <Plot frame={rateFrame} xLabel="time (s)" yLabel="rate (s⁻¹)" height={110} />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              Power spectrum <em>Welch, 4 s window</em>
            </div>
            <Plot frame={specFrame} xLabel="frequency (Hz)" yLabel="power (mV²/Hz)" height={160} yLog live={false} />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              Relative band power <em>% of 0.5–80 Hz</em>
            </div>
            <Bars
              frame={() => ({ items: EEG_BANDS.map((b, i) => ({ label: b.label, value: (100 * spec.bands[i]) / total, color: BAND_COLORS[i], sub: `${b.label} (${b.lo}–${b.hi} Hz)` })), max: 100 })}
              unit="%"
              height={160}
            />
          </div>
        </div>
      </div>
      <aside className="sidebar right">
        <Panel title="Rhythm">
          <div className="stats">
            <Stat label="Peak frequency" value={spec.peak ? spec.peak.toFixed(1) : '—'} unit="Hz" tone="exc" />
            <Stat label="Dominant band" value={spec.peak ? EEG_BANDS.find((b) => spec.peak >= b.lo && spec.peak < b.hi)?.label ?? '—' : '—'} />
            <Stat label="Pyramidal rate" value={ctl.jr.pyramidalRate.toFixed(2)} unit="s⁻¹" />
            <Stat label="Gain ratio A/a" value={((p.A / p.a) * 1000).toFixed(1)} unit="mV·ms" />
          </div>
        </Panel>
        <Panel title="EEG frequency bands">
          <table className="kv">
            <tbody>
              {EEG_BANDS.map((b) => (
                <tr key={b.id}>
                  <td>
                    {b.label} · {b.lo}–{b.hi} Hz
                  </td>
                  <td>
                    {
                      {
                        delta: 'deep (slow-wave) sleep; pathological when awake',
                        theta: 'drowsiness; hippocampal navigation & memory',
                        alpha: 'relaxed wakefulness, eyes closed (posterior)',
                        beta: 'active concentration; sensorimotor "status quo"',
                        gamma: 'local processing, attention, binding (debated)',
                      }[b.id]
                    }
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            Real EEG rhythms arise from many interacting circuits (thalamocortical loops, interneuron networks). A single neural-mass column reproduces the alpha
            rhythm's mechanism as proposed by Lopes da Silva / Jansen & Rit — other bands here are produced by changing time constants and are illustrative.
          </p>
        </Panel>
      </aside>
    </div>
  );
}
