import { Canvas } from '@react-three/fiber';
import { Snap } from '../../ui/Snap';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BrunelNetwork, NETWORK_PRESETS, NET_DEFAULTS, Topology, nuThreshold } from '../../sim/network/brunel';
import { EEG_BANDS, peakFrequency, welch } from '../../sim/util/spectrum';
import { Heatmap } from '../../ui/charts/Heatmap';
import { Plot, PlotFrame } from '../../ui/charts/Plot';
import { Raster } from '../../ui/charts/Raster';
import { Btn, ExpandBtn, FireIcon, Panel, Segmented, SimControls, Slider, Stat, StatusBadge, Toggle } from '../../ui/controls';
import { C, SERIES } from '../../ui/theme';
import { useSimLoop, useSpaceToggle } from '../../ui/useSimLoop';
import { NetworkScene } from './NetworkScene';
import { COLUMN_INFO, ColumnScene } from './ColumnScene';
import { PopulationScene } from './PopulationScene';
import { netHover } from './netKit';
import { HoverTip } from '../activity/sceneKit';
import { LookToggle } from '../../ui/LookToggle';
import { click, useTourAction } from '../../ui/bus';
import { useApp } from '../../state/appStore';

type View = 'sheet' | 'column' | 'population';
const VIEW_SPEED: Record<View, number> = { sheet: 120, column: 12, population: 120 };

const SIZES = [
  { id: 'standard', NE: 4000, J: 0.25, label: 'Standard · 5 000 neurons' },
  { id: 'fast', NE: 2000, J: 0.5, label: 'Fast · 2 500 neurons' },
] as const;

function classify(chi: number, cv: number, rate: number) {
  if (rate < 0.2) return 'Quiescent';
  const sync = chi > 0.3;
  const reg = cv < 0.5;
  return `${sync ? 'Synchronous' : 'Asynchronous'} ${reg ? 'regular' : 'irregular'}`;
}

export function NetworkModule() {
  const [size, setSize] = useState<(typeof SIZES)[number]['id']>('standard');
  const [topology, setTopology] = useState<Topology>('random');
  const [sigma, setSigma] = useState(0.08);
  const [epsilon, setEpsilon] = useState(0.1);
  const [resetN, setResetN] = useState(0);
  const sz = SIZES.find((s) => s.id === size)!;
  const [live, setLive] = useState(() => {
    const p = NETWORK_PRESETS[1];
    return { J: sz.J as number, g: p.g, nuExtHz: p.eta * nuThreshold({ ...NET_DEFAULTS, NE: sz.NE, J: sz.J }), theta: 20, Vr: 10 };
  });
  const [preset, setPreset] = useState('AI');
  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState(120);
  const [selected, setSelected] = useState(-1);
  const [stimRadius, setStimRadius] = useState(0.06);
  const [view, setView] = useState<View>('sheet');
  const [tall, setTall] = useState(false);
  const [labels, setLabels] = useState(true);
  const [history, setHistory] = useState(true);
  const [field, setField] = useState(true);

  const key = `${size}|${topology}|${sigma}|${epsilon}|${resetN}`;
  const net = useMemo(
    () => new BrunelNetwork({ NE: sz.NE, epsilon, topology, sigmaSpace: sigma, ...live, seed: 1 + resetN }),
    [key], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    Object.assign(net.p, live);
  }, [net, live]);
  useEffect(() => {
    setSelected(-1);
  }, [net]);
  const netRef = useMemo(() => ({ get current() { return net; } }), [net]);

  useSimLoop((ms) => {
    const n = Math.round(ms / net.dt);
    const t0 = net.t;
    for (let i = 0; i < n; i++) net.step();
    if (useApp.getState().sound) {
      // the selected cell clicks loudly; a sparse sample of the rest gives the crackle of the population
      const T = net.spikeT;
      const I = net.spikeId;
      for (let k = T.length - 1; k >= 0 && T[k] > t0; k--) {
        if (I[k] === net.selected) click('soma');
        else if (I[k] % 23 === 0) click('net');
      }
    }
  }, running, speed, 14);
  useSpaceToggle(() => setRunning((r) => !r));
  useTourAction(['column'], () => {
    setView('column');
    setRunning(true);
  }, 200);

  const applyPreset = (id: string) => {
    const p = NETWORK_PRESETS.find((x) => x.id === id)!;
    setPreset(id);
    setLive((l) => ({ ...l, g: p.g, nuExtHz: p.eta * nuThreshold({ theta: l.theta, J: l.J, NE: sz.NE, epsilon, tauM: 20 }) }));
  };
  const select = (i: number) => {
    setSelected(i);
    net.select(i);
  };
  const stimulateAt = (x01: number, z01: number) => {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < net.N; i++) {
      const d = (net.px[i] - x01) ** 2 + (net.pz[i] - z01) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    net.stimulate(best, 60, 3, Math.max(0.04, stimRadius));
  };

  // derived metrics (recomputed ~4×/s)
  const [metrics, setMetrics] = useState({ chi: 0, cv: 0, rE: 0, rI: 0, fpk: 0, psd: { f: [] as number[], p: [] as number[] } });
  const metricTimer = useRef(0);
  useEffect(() => {
    const id = setInterval(() => {
      const r = net.meanRate(300);
      const sig = net.rateE.slice(-1024);
      let psd = { f: [] as number[], p: [] as number[] };
      let fpk = 0;
      if (sig.length >= 256) {
        const w = welch(sig, 1000, 256);
        psd = { f: Array.from(w.freqs), p: Array.from(w.power).map((v) => Math.max(v, 1e-6)) };
        fpk = peakFrequency(w, 2, 400);
      }
      setMetrics({ chi: net.synchrony(), cv: net.meanCV(), rE: r.E, rI: r.I, fpk, psd });
      metricTimer.current++;
    }, 250);
    return () => clearInterval(id);
  }, [net]);

  const eta = live.nuExtHz / nuThreshold({ theta: live.theta, J: live.J, NE: sz.NE, epsilon, tauM: 20 });
  const win = 500;

  const rasterFrame = () => ({ t: net.spikeT, id: net.spikeId, tMin: Math.max(0, net.t - win), tMax: Math.max(win, net.t), nShow: 200, split: net.NE, total: net.N, highlight: selected });
  const rateFrame = (): PlotFrame => {
    const n = net.rateT.length;
    const k0 = Math.max(0, n - win);
    const t = net.rateT.slice(k0);
    // 3-ms boxcar smoothing for readability
    const sm = (a: number[]) => a.slice(k0).map((_, i, arr) => (arr[i] + (arr[i - 1] ?? arr[i]) + (arr[i - 2] ?? arr[i])) / 3);
    return {
      series: [
        { id: 'e', label: 'Excitatory', color: C.exc, x: t, y: sm(net.rateE) },
        { id: 'i', label: 'Inhibitory', color: C.inh, x: t, y: sm(net.rateI) },
      ],
      xRange: [Math.max(0, net.t - win), Math.max(win, net.t)],
    };
  };
  const specFrame = (): PlotFrame => ({
    series: [{ id: 'psd', label: 'Population-rate PSD', color: SERIES[0], x: metrics.psd.f, y: metrics.psd.p }],
    xRange: [0, 300],
    bands: EEG_BANDS.map((b, i) => ({ from: b.lo, to: b.hi, label: b.label.split(' ')[0], color: i % 2 ? 'rgba(139,108,240,0.07)' : 'rgba(10,168,187,0.07)' })),
    vLines: metrics.fpk ? [{ value: metrics.fpk, label: `peak ${metrics.fpk.toFixed(0)} Hz`, color: 'rgba(240,86,107,0.6)' }] : [],
  });
  const G = 32;
  const heatFrame = () => {
    const v = new Float32Array(G * G);
    const c = new Float32Array(G * G);
    for (let i = 0; i < net.N; i++) {
      const gx = Math.min(G - 1, Math.floor(net.px[i] * G));
      const gz = Math.min(G - 1, Math.floor(net.pz[i] * G));
      v[gz * G + gx] += net.rateEMA[i];
      c[gz * G + gx]++;
    }
    let max = 1;
    for (let k = 0; k < v.length; k++) {
      v[k] = c[k] ? v[k] / c[k] : 0;
      max = Math.max(max, v[k]);
    }
    return { values: v, cols: G, rows: G, max };
  };
  const conn = useMemo(() => net.connectivityMatrix(40), [net, live.J, live.g, metricTimer.current > 0 && selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const connMax = useMemo(() => Math.max(...Array.from(conn, Math.abs)), [conn]);
  const selFrame = (): PlotFrame => ({
    series: [{ id: 'v', label: `Neuron #${selected}`, color: selected < net.NE ? C.exc : C.inh, x: net.selectedT, y: net.selectedV, width: 1.5 }],
    xRange: [Math.max(0, net.t - 300), Math.max(300, net.t)],
    yRange: [-2, live.theta + 22],
    hLines: [
      { value: live.theta, label: `θ = ${live.theta} mV`, color: 'rgba(240,86,107,0.6)' },
      { value: live.Vr, label: `V_r`, color: 'rgba(160,190,220,0.3)' },
    ],
  });

  const set = (patch: Partial<typeof live>) => {
    setPreset('');
    setLive((l) => ({ ...l, ...patch }));
  };
  const selIsE = selected >= 0 && selected < net.NE;
  const isi = selected >= 0 ? net.isiMean[selected] : 0;

  return (
    <div className="module">
      <aside className="sidebar left">
        <Panel title="Dynamical regime" right={<StatusBadge status="mathematical" note="Brunel (2000) sparse E/I LIF network." />}>
          <div className="btn-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {NETWORK_PRESETS.map((p) => (
              <Btn key={p.id} className={preset === p.id ? 'primary' : ''} onClick={() => applyPreset(p.id)} title={p.description}>
                {p.label}
              </Btn>
            ))}
          </div>
          {preset && <p className="note">{NETWORK_PRESETS.find((p) => p.id === preset)?.description}</p>}
        </Panel>
        <Panel title="What if…" right={<StatusBadge status="simplified" note="Each drug is represented only by its main effect on the model's relative inhibitory weight g; real drugs act on specific receptor subtypes and have many other effects." />}>
          <div className="btn-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Btn className={!preset && live.g <= 2.05 ? 'primary' : ''} onClick={() => set({ g: 2 })} title="GABA-A antagonist such as bicuculline or picrotoxin">
              Block inhibition
            </Btn>
            <Btn className={!preset && live.g >= 7.45 ? 'primary' : ''} onClick={() => set({ g: 7.5 })} title="Positive GABA-A modulator such as a benzodiazepine">
              Boost inhibition
            </Btn>
          </div>
          <p className="note">
            {live.g <= 2.05
              ? 'Inhibition is weakened to g = 2 (a GABA-A blocker such as bicuculline). Excitation wins: the network locks into fast, synchronous, high-rate firing, the model’s version of a seizure. Watch the raster turn into vertical stripes.'
              : live.g >= 7.45
                ? 'Inhibition is strengthened to g = 7.5 (like a benzodiazepine boosting GABA-A receptors). Firing drops and stays irregular: the network is calmed.'
                : 'Change the balance between excitation and inhibition the way drugs acting on GABA receptors do. Pick a regime above to return to normal.'}
          </p>
        </Panel>
        <Panel title="Synapses & excitability">
          <Slider label="Excitatory weight J (EPSP size)" value={live.J} min={0.05} max={1.5} step={0.01} unit="mV" onChange={(v) => set({ J: v })} />
          <Slider label="Relative inhibition g = J_I / J_E" value={live.g} min={0} max={8} step={0.1} onChange={(v) => set({ g: v })} hint="g > 4: inhibition dominates (balanced regime)" />
          <Slider label="Firing threshold θ" value={live.theta} min={10} max={30} step={0.5} unit="mV above rest" onChange={(v) => set({ theta: v })} />
          <Slider label="Reset potential V_r" value={live.Vr} min={0} max={Math.min(18, live.theta - 1)} step={0.5} unit="mV" onChange={(v) => set({ Vr: v })} />
          <Slider
            label="External drive ν_ext"
            value={live.nuExtHz}
            min={1}
            max={80}
            step={0.5}
            unit="Hz"
            format={(v) => `${v.toFixed(1)} (η = ${eta.toFixed(2)})`}
            onChange={(v) => set({ nuExtHz: v })}
            hint="η = ν_ext / ν_thr, where ν_thr is the rate that alone brings the mean input to threshold"
          />
        </Panel>
        <Panel title="Connectivity (rebuilds network)" collapsible>
          <Segmented small options={SIZES.map((s) => ({ id: s.id, label: s.label.split(' · ')[0] }))} value={size} onChange={(v) => {
            const s = SIZES.find((x) => x.id === v)!;
            setSize(v);
            setLive((l) => ({ ...l, J: s.J, nuExtHz: (l.nuExtHz / nuThreshold({ theta: l.theta, J: l.J, NE: sz.NE, epsilon, tauM: 20 })) * nuThreshold({ theta: l.theta, J: s.J, NE: s.NE, epsilon, tauM: 20 }) }));
          }} />
          <Slider label="Connection probability ε" value={epsilon} min={0.02} max={0.25} step={0.01} onChange={setEpsilon} format={(v) => `${v.toFixed(2)} (C_E = ${Math.round(v * sz.NE)})`} />
          <Segmented<Topology>
            small
            options={[
              { id: 'random', label: 'Random (Brunel)' },
              { id: 'spatial', label: 'Distance-dependent' },
            ]}
            value={topology}
            onChange={setTopology}
          />
          {topology === 'spatial' && <Slider label="Connection range σ" value={sigma} min={0.02} max={0.3} step={0.01} unit="× sheet" onChange={setSigma} />}
          <p className="note">The distance-dependent option is an extension beyond Brunel (2000), allowing local clustering and travelling activity.</p>
        </Panel>
        <Panel title="Simulation">
          <SimControls
            running={running}
            onToggle={() => setRunning(!running)}
            onReset={() => setResetN((n) => n + 1)}
            onStep={() => {
              for (let i = 0; i < 10; i++) net.step();
            }}
            speed={speed}
            onSpeed={setSpeed}
            speedRange={[5, 1000]}
            speedUnit="ms/s"
            time={net.t}
          />
          <p className="note">Step = 1 ms (10 × 0.1 ms Euler steps). Delays D = 1.5 ms, τ_m = 20 ms, τ_rp = 2 ms.</p>
        </Panel>
        <Panel title="3D view">
          <Toggle label="Labels" value={labels} onChange={setLabels} />
          {view === 'sheet' && (
            <>
              <Toggle label="Spike history (3D raster, last 80 ms)" value={history} onChange={setHistory} />
              <Toggle label="Local firing-rate field" value={field} onChange={setField} />
              <p className="note">
                Every spike of the last 80 ms rises above its neuron, so synchronous volleys appear as horizontal layers and travelling waves (distance-dependent
                connectivity) as tilted sheets. Hover any cell for its live values.
              </p>
            </>
          )}
          {view === 'column' && (
            <p className="note">
              Brightness = each drawn neuron&apos;s V/θ; the flash at the end of a connection marks the synaptic arrival one delay after the spike. Orange
              particles: external Poisson input, one particle per 100 input spikes.
            </p>
          )}
          {view === 'population' && (
            <p className="note">
              Left: distribution of membrane potentials across all neurons over the last 180 ms, with the Brunel (2000) diffusion-approximation density
              (red) computed from the measured rates. Right: the population rate plotted against itself 2 ms earlier and the mean V: a small knot =
              asynchronous, a loop = oscillation.
            </p>
          )}
        </Panel>
      </aside>
      <div className={`stage split ${tall ? 'tall' : ''}`}>
        <div className="viewport">
          {view === 'sheet' && (
            <Canvas key="sheet" camera={{ position: [40, 30, 64], fov: 45 }} dpr={[1, 1.5]}>
              <Snap />
              <NetworkScene
                key={key}
                net={netRef}
                selected={selected}
                onSelect={select}
                onStimulateAt={stimulateAt}
                labels={labels}
                history={history}
                field={field}
              />
            </Canvas>
          )}
          {view === 'column' && (
            <Canvas key="column" camera={{ position: [88, 40, 124], fov: 42 }} dpr={[1, 2]}>
              <Snap />
              <ColumnScene key={key} net={netRef} selected={selected} onSelect={select} labels={labels} />
            </Canvas>
          )}
          {view === 'population' && (
            <Canvas key="population" camera={{ position: [-4, 34, 66], fov: 42 }} dpr={[1, 2]}>
              <Snap />
              <PopulationScene key={key} net={netRef} labels={labels} />
            </Canvas>
          )}
          <HoverTip source={netHover} />
          <div className="stage-top">
            <span className="phase">{classify(metrics.chi, metrics.cv, metrics.rE)}</span>
            <span className="ei excitatory">● {net.NE} excitatory</span>
            <span className="ei inhibitory">● {net.NI} inhibitory</span>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' }}>
              {view !== 'population' && <LookToggle />}
              <Segmented<View>
                small
                options={[
                  { id: 'sheet', label: 'Cortical sheet' },
                  { id: 'column', label: '3D column' },
                  { id: 'population', label: 'Population state' },
                ]}
                value={view}
                onChange={(v) => {
                  setView(v);
                  setSpeed(VIEW_SPEED[v]);
                }}
              />
              <ExpandBtn tall={tall} onToggle={() => setTall(!tall)} />
            </div>
          </div>
          <div className="stage-badges">
            <StatusBadge status="mathematical" />
            {view === 'column' && (
              <>
                <StatusBadge
                  status="illustrative"
                  note={`${COLUMN_INFO.DE} excitatory and ${COLUMN_INFO.DI} inhibitory network neurons are drawn with morphologies placed in a column-like layout with layer labels (the Brunel model itself has no geometry or layers). Lines are real synapses between them; each pulse reaches its target exactly one synaptic delay (${net.p.delay} ms of model time) after the presynaptic spike, where a flash marks its arrival. Cell brightness follows each neuron's V/θ. The ${COLUMN_INFO.NF} orange input fibres are a drawing aid; their particle rate is proportional to C_E·ν_ext.`}
                />
                <span className="hint">Pulses travel along real connections in model time — slow the playback to follow them</span>
              </>
            )}
            {view === 'sheet' && (
              <>
                <StatusBadge
                  status="illustrative"
                  note="Sheet positions are a layout only (except with distance-dependent connectivity, where they define connection probability). Colours, flashes, the spike-history cloud and the rate field are all computed from the model."
                />
                <span className="hint">Colour = V/θ · flash = spike · click a cell to inspect it · click the rate field to stimulate</span>
              </>
            )}
            {view === 'population' && (
              <span className="hint">Theory matches the asynchronous state; try a synchronous preset and watch the fit break down</span>
            )}
          </div>
        </div>
        <div className="charts">
          <div className="chart-card span2">
            <div className="chart-title">
              Spike raster <em>200 sampled neurons · last 500 ms</em>
            </div>
            <Raster frame={rasterFrame} height={170} />
          </div>
          <div className="chart-card span2">
            <div className="chart-title">
              Population firing rate <em>Hz, 1-ms bins, 3-ms smoothing</em>
            </div>
            <Plot frame={rateFrame} xLabel="time (ms)" yLabel="rate (Hz)" height={130} directLabels />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              Firing-rate map <em>click to stimulate a patch</em>
            </div>
            <Heatmap
              frame={heatFrame}
              unit="Hz"
              height={190}
              label={(c, r) => `cell (${c}, ${r})`}
              onCellClick={(c, r) => stimulateAt((c + 0.5) / G, (r + 0.5) / G)}
            />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              Connectivity matrix <em>summed weight, pre (row) → post (col)</em>
            </div>
            <Heatmap
              frame={() => ({ values: conn, cols: 40, rows: 40, max: connMax })}
              scale="diverging"
              unit="mV"
              height={190}
              live={false}
              label={(c, r) => `${r < 32 ? 'E' : 'I'} block ${r} → ${c < 32 ? 'E' : 'I'} block ${c}`}
              caption="rows/cols 0–31: excitatory · 32–39: inhibitory"
            />
          </div>
          <div className="chart-card span2">
            <div className="chart-title">
              Power spectrum of excitatory population rate <em>log power · EEG bands shaded</em>
            </div>
            <Plot frame={specFrame} xLabel="frequency (Hz)" yLabel="power (Hz²/Hz)" height={140} yLog />
          </div>
        </div>
      </div>
      <aside className="sidebar right">
        <Panel title="Network state">
          <div className="stats">
            <Stat label="ν_E (mean rate)" value={metrics.rE.toFixed(1)} unit="Hz" tone="exc" />
            <Stat label="ν_I (mean rate)" value={metrics.rI.toFixed(1)} unit="Hz" tone="inh" />
            <Stat label="Synchrony χ" value={metrics.chi.toFixed(2)} hint="Golomb–Hansel measure from membrane potentials (0 = asynchronous, 1 = fully synchronous)" />
            <Stat label="ISI CV" value={metrics.cv.toFixed(2)} hint="Coefficient of variation of inter-spike intervals: ≈0 regular, ≈1 Poisson-like irregular" />
            <Stat label="Peak frequency" value={metrics.fpk ? metrics.fpk.toFixed(0) : '—'} unit="Hz" />
            <Stat label="η = ν_ext/ν_thr" value={eta.toFixed(2)} />
            <Stat label="In-degree" value={`${net.CE}+${net.CI}`} hint="excitatory + inhibitory inputs per neuron" />
            <Stat label="Synapses" value={(net.outTarget.length / 1e6).toFixed(2)} unit="M" />
          </div>
        </Panel>
        <Panel title={selected >= 0 ? `Neuron #${selected}` : 'Selected neuron'}>
          {selected < 0 ? (
            <p className="note">Click any neuron in the 3D view to inspect its membrane potential, connections and to manipulate it.</p>
          ) : (
            <>
              <div className="region-meta">
                <span className={`ei ${selIsE ? 'excitatory' : 'inhibitory'}`}>{selIsE ? '+ excitatory' : '− inhibitory'}</span>
                <span className="chip">rate {net.rateEMA[selected].toFixed(1)} Hz</span>
                <span className="chip">mean ISI {isi > 0 ? isi.toFixed(1) : '—'} ms</span>
              </div>
              <Plot frame={selFrame} xLabel="time (ms)" yLabel="V (mV)" height={130} />
              <Slider label="Stimulation radius" value={stimRadius} min={0} max={0.25} step={0.01} unit="× sheet" onChange={setStimRadius} />
              <div className="btn-row">
                <Btn primary onClick={() => net.stimulate(selected, 50, 3, stimRadius)}>
                  <FireIcon />
                  Stimulate 50 ms
                </Btn>
                <Btn onClick={() => select(-1)}>Deselect</Btn>
              </div>
              <Toggle
                label="Silence this neuron"
                value={!!net.silenced[selected]}
                onChange={(v) => {
                  net.silenced[selected] = v ? 1 : 0;
                  setSelected(selected);
                }}
              />
              <Slider
                label="Scale its outgoing synaptic weights"
                value={net.outScale[selected]}
                min={0}
                max={5}
                step={0.1}
                unit="×"
                onChange={(v) => {
                  net.outScale[selected] = v;
                  setSelected(selected);
                }}
              />
              <p className="note">Lines in 3D: bright = outgoing synapses ({net.outStart[selected + 1] - net.outStart[selected]}), dim = incoming ({net.CE + net.CI}).</p>
            </>
          )}
        </Panel>
        <Panel title="About the model" collapsible defaultOpen={false}>
          <p className="note">
            τ dV/dt = −V + τ Σ J δ(t − t_k − D). Each neuron receives C_E excitatory (+J) and C_I inhibitory (−gJ) recurrent inputs plus C_E external Poisson inputs at
            ν_ext. V is measured from rest; θ = 20 mV ≈ −50 mV absolute.
          </p>
          <p className="note">Brunel N (2000) J Comput Neurosci 8:183–208. Scaled down from N_E = 10 000 with J·C_E kept constant.</p>
        </Panel>
      </aside>
    </div>
  );
}
