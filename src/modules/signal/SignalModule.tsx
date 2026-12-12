import { Canvas } from '@react-three/fiber';
import { Snap } from '../../ui/Snap';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CABLE_PRESETS } from '../../sim/hh/cable';
import { Plot, PlotFrame } from '../../ui/charts/Plot';
import { Btn, ExpandBtn, FireIcon, Panel, Segmented, SimControls, Slider, Stat, StatusBadge, Toggle } from '../../ui/controls';
import { SERIES } from '../../ui/theme';
import { useSimLoop, useSpaceToggle } from '../../ui/useSimLoop';
import { AxonCam, AxonScene, AxonView, DEFAULT_AXON_VIEW, axonHover } from './AxonScene';

function AxonHoverTip() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const pos = { x: 0, y: 0 };
    const mv = (e: PointerEvent) => {
      pos.x = e.clientX;
      pos.y = e.clientY;
    };
    window.addEventListener('pointermove', mv);
    const loop = () => {
      const el = ref.current;
      const t = axonHover.current;
      if (el) {
        el.style.display = t ? 'block' : 'none';
        if (t && el.textContent !== t) el.textContent = t;
        if (t) el.style.transform = `translate(${pos.x + 14}px, ${pos.y + 14}px)`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', mv);
      axonHover.current = null;
    };
  }, []);
  return <div ref={ref} className="hover-tip" style={{ whiteSpace: 'pre-line' }} />;
}
import { SignalController, SignalSettings } from './signalController';

const defaults = (presetId = 'squid'): SignalSettings => {
  const p = CABLE_PRESETS.find((x) => x.id === presetId)!;
  return {
    presetId,
    diameterUm: p.diameterUm,
    temperature: p.temperature,
    stimAmp: 0,
    stimDur: 0.5,
    bias: 0,
    naBlock: 0,
    kBlock: 0,
    protocol: 'single',
    interval: p.myelinated ? 2 : 6,
    trainN: 5,
  };
};

const PHASE_TEXT: Record<string, string> = {
  rest: 'Resting potential',
  depolarizing: 'Depolarization — Na⁺ channels open (m ↑), Na⁺ rushes in',
  repolarizing: 'Repolarization — Na⁺ inactivates (h ↓), K⁺ flows out (n ↑)',
  hyperpolarized: 'After-hyperpolarization — K⁺ channels still open, V < rest',
  subthreshold: 'Subthreshold response — local, graded, decays passively',
};

export function SignalModule() {
  const [s, setS] = useState<SignalSettings>(() => defaults());
  const [resetN, setResetN] = useState(0);
  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState(CABLE_PRESETS[0].playbackMsPerSec);
  const lastProbe = useRef(0);
  const [view, setView] = useState<AxonView>(DEFAULT_AXON_VIEW);
  const [cam, setCam] = useState<AxonCam>('overview');
  const [camNonce, setCamNonce] = useState(0);
  const [tall, setTall] = useState(false);
  const setV = (patch: Partial<AxonView>) => setView((v) => ({ ...v, ...patch }));
  const goCam = (m: AxonCam) => {
    setCam(m);
    setCamNonce((x) => x + 1);
    if (m === 'inside') setV({ cutaway: true, interior: true });
    if (m === 'surface') setV({ surface: true });
  };

  // (re)build the model when structural parameters change or on reset
  const key = `${s.presetId}|${s.diameterUm}|${s.temperature}|${resetN}`;
  const holder = useRef<{ key: string; c: SignalController } | null>(null);
  if (!holder.current || holder.current.key !== key) holder.current = { key, c: new SignalController(s) };
  const ctl = useMemo(() => ({ get current() { return holder.current!.c; } }), []);
  const cableRef = useMemo(() => ({ get current() { return holder.current!.c.cable; } }), []);

  // start at 2× the measured threshold whenever the axon is rebuilt with no stimulus chosen
  useEffect(() => {
    if (s.stimAmp !== 0) return;
    const c = holder.current!.c;
    const amp = Number((c.baselineThreshold * 2).toPrecision(3));
    setS((x) => ({ ...x, stimAmp: isFinite(amp) ? amp : c.preset.maxStimNA / 4 }));
  }, [key, s.stimAmp]);
  const prevBias = useRef(s.bias);
  useEffect(() => {
    const c = holder.current!.c;
    c.setLive(s);
    if (prevBias.current !== s.bias) {
      prevBias.current = s.bias;
      c.settle(); // re-equilibrate at the new holding current and re-measure rest & threshold
    }
  }, [s]);

  const tick = useSimLoop((ms) => {
    const c = ctl.current;
    c.advance(ms);
    const now = performance.now();
    if (now - lastProbe.current > 350) {
      lastProbe.current = now;
      c.probe();
    }
  }, running, speed, 30);
  useSpaceToggle(() => setRunning((r) => !r));

  const c = ctl.current;
  const preset = c.preset;
  const set = (patch: Partial<SignalSettings>) => setS((x) => ({ ...x, ...patch }));
  const thrBase = c.baselineThreshold;
  const refr = c.refractoryState();
  void tick;

  const vFrame = (): PlotFrame => {
    const tr = c.trace;
    const t = Array.from({ length: tr.length }, (_, i) => tr.timeAt(i));
    const tNow = c.cable.t;
    return {
      series: [
        { id: 'e1', label: 'Electrode 1', color: SERIES[0], x: t, y: tr.channel(0) },
        { id: 'e2', label: 'Electrode 2', color: SERIES[1], x: t, y: tr.channel(1) },
        { id: 'e3', label: 'Electrode 3', color: SERIES[2], x: t, y: tr.channel(2) },
      ],
      xRange: [Math.max(0, tNow - c.windowMs), Math.max(c.windowMs, tNow)],
      yRange: [-90, 55],
      hLines: [
        { value: c.restV, label: `rest ${c.restV.toFixed(1)} mV` },
        ...(isFinite(c.onsetV) ? [{ value: c.onsetV, label: `spike onset ${c.onsetV.toFixed(1)} mV`, color: 'rgba(240,86,107,0.6)' }] : []),
        { value: 0, label: '0 mV', color: 'rgba(160,190,220,0.15)' },
      ],
      marks: c.stimMarks.map((m) => ({ x: m, color: '#f0566b' })),
    };
  };
  const gateFrame = (): PlotFrame => {
    const tr = c.trace;
    const t = Array.from({ length: tr.length }, (_, i) => tr.timeAt(i));
    const tNow = c.cable.t;
    return {
      series: [
        { id: 'm', label: 'm (Na⁺ activation)', color: SERIES[0], x: t, y: tr.channel(3) },
        { id: 'h', label: 'h (Na⁺ inactivation)', color: SERIES[1], x: t, y: tr.channel(4) },
        { id: 'n', label: 'n (K⁺ activation)', color: SERIES[2], x: t, y: tr.channel(5) },
      ],
      xRange: [Math.max(0, tNow - c.windowMs), Math.max(c.windowMs, tNow)],
      yRange: [0, 1],
    };
  };
  const curFrame = (): PlotFrame => {
    const tr = c.trace;
    const t = Array.from({ length: tr.length }, (_, i) => tr.timeAt(i));
    const tNow = c.cable.t;
    return {
      series: [
        { id: 'ina', label: 'I_Na', color: SERIES[3], x: t, y: tr.channel(6) },
        { id: 'ik', label: 'I_K', color: SERIES[4], x: t, y: tr.channel(7) },
      ],
      xRange: [Math.max(0, tNow - c.windowMs), Math.max(c.windowMs, tNow)],
      hLines: [{ value: 0, color: 'rgba(160,190,220,0.25)', dashed: false }],
    };
  };
  const profileFrame = (): PlotFrame => {
    const cab = c.cable;
    const x: number[] = [];
    const y: number[] = [];
    for (let i = 0; i < cab.n; i++) {
      x.push(cab.x[i] / 1000);
      y.push(cab.V[i]);
    }
    return {
      series: [{ id: 'vx', label: 'V(x)', color: SERIES[0], x, y }],
      yRange: [-90, 55],
      vLines: c.electrodes.map((e, k) => ({ value: cab.x[e] / 1000, label: `E${k + 1}`, color: [SERIES[0], SERIES[1], SERIES[2]][k] })),
    };
  };

  return (
    <div className="module">
      <aside className="sidebar left">
        <Panel title="Axon model" right={<StatusBadge status={preset.status} />}>
          <select
            value={s.presetId}
            onChange={(e) => {
              const d = defaults(e.target.value);
              setS({ ...d, stimAmp: 0 });
              setSpeed(CABLE_PRESETS.find((p) => p.id === e.target.value)!.playbackMsPerSec);
              setCam('overview');
            }}
          >
            {CABLE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <p className="note">{preset.description}</p>
          <Slider
            label="Axon diameter"
            value={s.diameterUm}
            min={preset.diameterUm / 4}
            max={preset.diameterUm * 4}
            log
            unit="µm"
            onChange={(v) => set({ diameterUm: Number(v.toPrecision(3)), stimAmp: 0 })}
            hint="Rebuilds the model. Unmyelinated velocity scales ≈ √d."
          />
          <Slider label="Temperature" value={s.temperature} min={0} max={30} step={0.5} unit="°C" onChange={(v) => set({ temperature: v, stimAmp: 0 })} hint="Q10 = 3 on gating rates. Above ~30 °C squid kinetics fail (heat block)." />
        </Panel>
        <Panel title="Stimulus">
          <Slider
            label="Stimulus intensity"
            value={s.stimAmp}
            min={preset.maxStimNA / 2000}
            max={preset.maxStimNA}
            log
            unit="nA"
            onChange={(v) => set({ stimAmp: Number(v.toPrecision(3)) })}
            format={(v) => `${v.toPrecision(3)} (${isFinite(thrBase) ? (v / thrBase).toFixed(2) : '—'}× thr)`}
          />
          <Slider label="Pulse duration" value={s.stimDur} min={0.05} max={5} log unit="ms" onChange={(v) => set({ stimDur: Number(v.toPrecision(2)) })} />
          <Segmented<SignalSettings['protocol']>
            small
            options={[
              { id: 'single', label: 'Single' },
              { id: 'pair', label: 'Paired', title: 'Two pulses — probe the refractory period' },
              { id: 'train', label: 'Train' },
            ]}
            value={s.protocol}
            onChange={(protocol) => set({ protocol })}
          />
          {s.protocol !== 'single' && (
            <Slider label="Inter-pulse interval" value={s.interval} min={0.5} max={30} log unit="ms" onChange={(v) => set({ interval: Number(v.toPrecision(2)) })} />
          )}
          {s.protocol === 'train' && <Slider label="Pulses in train" value={s.trainN} min={2} max={20} step={1} onChange={(v) => set({ trainN: v })} />}
          <Btn primary onClick={() => ctl.current.stimulate()}>
            <FireIcon />
            Trigger stimulus
          </Btn>
          <div className="btn-row">
            <Btn onClick={() => set({ stimAmp: Number((thrBase * 0.9).toPrecision(3)) })} title="Subthreshold: graded local response">
              0.9× thr
            </Btn>
            <Btn onClick={() => set({ stimAmp: Number((thrBase * 1.1).toPrecision(3)) })}>1.1× thr</Btn>
            <Btn onClick={() => set({ stimAmp: Number((thrBase * 3).toPrecision(3)) })}>3× thr</Btn>
          </div>
        </Panel>
        <Panel title="Membrane" collapsible>
          <Slider
            label="Holding current (bias)"
            value={s.bias}
            min={-6}
            max={12}
            step={0.1}
            unit="µA/cm²"
            onChange={(v) => set({ bias: v })}
            hint="Shifts the membrane potential. Above ≈ 6–7 µA/cm² HH membranes fire repetitively; strong hyperpolarisation can cause anode-break excitation on release."
          />
          <div className="btn-row">
            <Btn onClick={() => set({ bias: 0 })}>Reset bias</Btn>
            <Btn onClick={() => ctl.current.settle()} title="Re-equilibrate and re-measure rest & threshold">
              Re-measure rest
            </Btn>
          </div>
          <Slider label="Na⁺ channel block (TTX-like)" value={s.naBlock} min={0} max={1} onChange={(v) => set({ naBlock: v })} format={(v) => `${Math.round(v * 100)} %`} />
          <Slider label="K⁺ channel block (TEA-like)" value={s.kBlock} min={0} max={1} onChange={(v) => set({ kBlock: v })} format={(v) => `${Math.round(v * 100)} %`} />
        </Panel>
        <Panel title="Simulation">
          <SimControls
            running={running}
            onToggle={() => setRunning(!running)}
            onReset={() => setResetN((n) => n + 1)}
            onStep={() => ctl.current.advance(0.1)}
            speed={speed}
            onSpeed={setSpeed}
            speedRange={[0.05, 40]}
            speedUnit="ms/s"
            time={c.cable.t}
          />
          <p className="note">Step advances 0.1 ms. Playback is slowed: {speed.toPrecision(2)} ms of model time per second.</p>
        </Panel>
      </aside>
      <div className={`stage split ${tall ? 'tall' : ''}`}>
        <div className="viewport">
          <Canvas key={key} camera={{ position: [0, 6, 26], fov: 40 }} dpr={[1, 2]}>
            <Snap />
            <AxonScene cable={cableRef} electrodes={c.electrodes} view={view} cam={cam} camNonce={camNonce} block={{ na: s.naBlock, k: s.kBlock }} />
          </Canvas>
          <AxonHoverTip />
          <div className="stage-top">
            <span className="phase">{PHASE_TEXT[c.phase()]}</span>
            <ExpandBtn className="push-right" labelled tall={tall} onToggle={() => setTall(!tall)} />
          </div>
          <div className="stage-badges">
            <StatusBadge
              status={preset.status}
              note="Computed by the model every frame: membrane colour (V), channel open/closed/inactivated states (sampled from m³h, 1−h, n⁴), flux through open channels (∝ I_Na, I_K), local-circuit arrows (axial current), ± charge (∝ C_m·V), and the V(x, t) surface."
            />
            <StatusBadge
              status="illustrative"
              note="Protein shapes, channel positions and counts, ion clouds (ratios of squid [Na⁺]/[K⁺]), organelles and vesicle transport are schematic. Channels and nodes are drawn far larger than real (a channel is ~10 nm; this axon is 476 µm wide). The Na⁺/K⁺ pump is not part of the HH model."
            />
            <span className="hint">
              <span style={{ color: '#ffb547' }}>●</span> Na⁺ <span style={{ color: '#b18cff' }}>●</span> K⁺ <span style={{ color: '#3ee0f0' }}>➜</span> axial current{' '}
              <span style={{ color: '#8b6cf0' }}>➜</span> return current · membrane: −85 mV (violet) → +40 mV (white)
            </span>
          </div>
        </div>
        <div className="charts">
          <div className="chart-card span2">
            <div className="chart-title">
              Membrane potential at three electrodes <em>mV vs ms · ▲ = stimulus</em>
            </div>
            <Plot frame={vFrame} xLabel="time (ms)" yLabel="V (mV)" height={190} directLabels />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              Gating variables (electrode 1) <em>probability open</em>
            </div>
            <Plot frame={gateFrame} xLabel="time (ms)" yLabel="fraction" height={150} />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              Ionic currents (electrode 1) <em>µA/cm² · inward &lt; 0</em>
            </div>
            <Plot frame={curFrame} xLabel="time (ms)" yLabel="I (µA/cm²)" height={150} />
          </div>
          <div className="chart-card span2">
            <div className="chart-title">
              Voltage along the axon <em>V(x) snapshot</em>
            </div>
            <Plot frame={profileFrame} xLabel="position (mm)" yLabel="V (mV)" height={130} />
          </div>
        </div>
      </div>
      <aside className="sidebar right">
        <Panel title="3D view" collapsible>
          <div className="btn-row wrap">
            {(
              [
                ['overview', 'Overview'],
                ['membrane', 'Membrane close-up'],
                ['inside', 'Inside the axon'],
                ...(preset.myelinated ? [['node', 'Node of Ranvier']] : []),
                ['follow', 'Follow the spike'],
                ['surface', 'Space–time V(x,t)'],
              ] as [AxonCam, string][]
            ).map(([id, label]) => (
              <Btn key={id} primary={cam === id} onClick={() => goCam(id)}>
                {label}
              </Btn>
            ))}
          </div>
          <Toggle label="Cut-away (remove front half)" value={view.cutaway} onChange={(v) => setV({ cutaway: v })} />
          <Toggle label="Ion channels (Nav, Kv) & pumps" value={view.channels} onChange={(v) => setV({ channels: v })} hint="Each channel re-samples its state from its compartment's computed gating probabilities." />
          <Toggle label="Ion flux through open channels" value={view.ions} onChange={(v) => setV({ ions: v })} />
          <Toggle label="Ion concentration clouds" value={view.clouds} onChange={(v) => setV({ clouds: v })} hint="Na⁺-rich outside, K⁺-rich inside (squid ratios). Illustrative." />
          <Toggle label="Local-circuit currents" value={view.currents} onChange={(v) => setV({ currents: v })} hint="Axial current inside (cyan) computed from neighbouring compartment voltages; return path outside (violet). The membrane turns translucent unless cut away." />
          <Toggle label="Membrane charge (±)" value={view.charges} onChange={(v) => setV({ charges: v })} hint="Charge density ∝ C_m·|V|: the sign flips during the spike; myelin's tiny capacitance means internodes hold almost no charge." />
          <Toggle label="Axon interior (cytoskeleton, mitochondria)" value={view.interior} onChange={(v) => setV({ interior: v })} hint="Visible with cut-away." />
          <Toggle label="Space–time surface V(x, t)" value={view.surface} onChange={(v) => setV({ surface: v })} />
          <Toggle label="Labels" value={view.labels} onChange={(v) => setV({ labels: v })} />
          <p className="note">Hover the membrane or a channel for live model values.</p>
        </Panel>
        <Panel title="Measurements">
          <div className="stats">
            <Stat label="Resting potential" value={isFinite(c.restV) ? c.restV.toFixed(1) : '—'} unit="mV" />
            <Stat label="Last spike peak" value={isFinite(c.lastPeak) ? c.lastPeak.toFixed(1) : '—'} unit="mV" />
            <Stat label="Spike onset" value={isFinite(c.onsetV) ? c.onsetV.toFixed(1) : '—'} unit="mV" hint="Voltage where dV/dt first exceeds 10 mV/ms" />
            <Stat label="Conduction velocity" value={isFinite(c.velocity) ? c.velocity.toPrecision(3) : '—'} unit="m/s" tone="exc" />
            <Stat label="Threshold (rest)" value={isFinite(thrBase) ? thrBase.toPrecision(3) : '—'} unit="nA" hint={`Minimal ${s.stimDur} ms pulse that evokes a propagating spike, measured by bisection on the model`} />
            <Stat
              label="Threshold (now)"
              value={isFinite(c.currentThreshold) ? c.currentThreshold.toPrecision(3) : '∞'}
              unit="nA"
              tone={refr.tone}
            />
            <Stat label="Spikes (E1)" value={String(c.spikeCount)} />
            <Stat label="Time step" value={String(c.cable.dt)} unit="ms" />
          </div>
          <div className={`phase`} style={{ color: refr.tone === 'inh' ? '#b3a1ff' : refr.tone === 'warn' ? '#f5b041' : '#3fd2e3' }}>
            {refr.label}
          </div>
        </Panel>
        <Panel title="What you are seeing" collapsible>
          <ul className="facts">
            <li>
              <b>Threshold</b> is not a fixed voltage: it is measured here as the smallest current pulse that evokes a propagating spike from the present state.
              Change pulse width to see the strength–duration relation.
            </li>
            <li>
              <b>Refractory periods</b>: right after a spike the probe finds no threshold (absolute — Na⁺ channels inactivated, h ≈ 0), then an elevated one
              (relative — h recovering, n still high). Use <em>Paired</em> pulses at short intervals.
            </li>
            <li>
              <b>Hyperpolarization</b> after the spike comes from K⁺ conductance (n⁴) that closes slowly.
            </li>
            <li>
              <b>Myelinated preset</b>: watch the spike jump node to node (saltatory conduction) and compare velocities.
            </li>
            <li>
              <b>In 3D</b>: Na⁺ channels glow amber when open and turn grey with the inactivation particle plugging the pore (h ↓); K⁺ channels open later and stay open
              into the after-hyperpolarization. Cyan arrows show the axial current spreading ahead of the spike: that current is what depolarises the next patch.
            </li>
            <li>
              <b>Membrane charge</b>: only a tiny fraction of ions moves to flip the sign of the charge across the membrane. On myelinated fibres the internodes
              hold almost none, because myelin's capacitance is ~200× smaller.
            </li>
          </ul>
        </Panel>
        <Panel title="Model" collapsible defaultOpen={false}>
          <p className="note">
            C<sub>m</sub> dV/dt = −ḡ<sub>Na</sub>m³h(V−E<sub>Na</sub>) − ḡ<sub>K</sub>n⁴(V−E<sub>K</sub>) − ḡ<sub>L</sub>(V−E<sub>L</sub>) + axial + I<sub>stim</sub>
          </p>
          <table className="kv">
            <tbody>
              <tr>
                <td>ḡ_Na, ḡ_K, ḡ_L</td>
                <td>120, 36, 0.3 mS/cm²</td>
              </tr>
              <tr>
                <td>E_Na, E_K, E_L</td>
                <td>+50, −77, −54.4 mV</td>
              </tr>
              <tr>
                <td>C_m</td>
                <td>1 µF/cm²</td>
              </tr>
              <tr>
                <td>R_i</td>
                <td>{preset.RiOhmCm} Ω·cm</td>
              </tr>
              <tr>
                <td>Compartments</td>
                <td>{c.cable.n}</td>
              </tr>
              <tr>
                <td>Numerics</td>
                <td>backward Euler (voltage), exponential Euler (gates)</td>
              </tr>
            </tbody>
          </table>
          <p className="note">Hodgkin AL, Huxley AF (1952) J Physiol 117:500–544.</p>
        </Panel>
      </aside>
    </div>
  );
}
