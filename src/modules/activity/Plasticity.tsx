import { Canvas } from '@react-three/fiber';
import { Snap } from '../../ui/Snap';
import { useEffect, useRef, useState } from 'react';
import { HoverTip } from './sceneKit';
import { SpineScene, spineHover } from './SpineScene';
import { GBParams, GBSimulation, GB_DEFAULTS, PairingProtocol } from '../../sim/activity/plasticity';
import { Plot, PlotFrame } from '../../ui/charts/Plot';
import { Play } from 'lucide-react';
import { Btn, ExpandBtn, ICON, Panel, Segmented, Slider, Stat, StatusBadge } from '../../ui/controls';
import { SERIES } from '../../ui/theme';

const SHOW = 12; // synapses whose ρ is plotted

export function Plasticity() {
  const [proto, setProto] = useState<PairingProtocol>({ deltaT: 10, pairs: 60, freqHz: 1, mode: 'pairing' });
  const [params, setParams] = useState<GBParams>(GB_DEFAULTS);
  const [speed, setSpeed] = useState(20); // protocol seconds per real second
  const [runId, setRunId] = useState(0);
  const [, force] = useState(0);
  const sim = useRef<GBSimulation | null>(null);
  const caT = useRef<number[]>([]);
  const caV = useRef<number[]>([]);
  const rhoT = useRef<number[]>([]);
  const rhoV = useRef<number[][]>(Array.from({ length: SHOW }, () => []));
  const [stdp, setStdp] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const [freqCurve, setFreqCurve] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const [busy, setBusy] = useState<string | null>(null);
  const [tall, setTall] = useState(false);

  // run the protocol, animated
  useEffect(() => {
    if (runId === 0) return;
    const s = new GBSimulation(proto, params, 100, 5 + runId);
    sim.current = s;
    caT.current = [];
    caV.current = [];
    rhoT.current = [];
    rhoV.current = Array.from({ length: SHOW }, () => []);
    let raf = 0;
    let last = performance.now();
    let nextRho = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      s.advance(speed * dt * 1000, (t, c) => {
        caT.current.push(t);
        caV.current.push(c);
        if (t >= nextRho) {
          nextRho = t + Math.max(10, s.tEnd / 600);
          rhoT.current.push(t / 1000);
          for (let k = 0; k < SHOW; k++) rhoV.current[k].push(s.rho[Math.floor((k * s.M) / SHOW)]);
        }
      });
      if (caT.current.length > 1500) {
        caT.current.splice(0, caT.current.length - 1500);
        caV.current.splice(0, caV.current.length - 1500);
      }
      force((x) => x + 1);
      if (!s.done) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [runId]); // eslint-disable-line react-hooks/exhaustive-deps

  const progressive = (label: string, xs: number[], make: (x: number) => PairingProtocol, out: (r: { x: number[]; y: number[] }) => void) => {
    setBusy(label);
    const res = { x: [] as number[], y: [] as number[] };
    let i = 0;
    const tick = () => {
      if (i >= xs.length) {
        setBusy(null);
        return;
      }
      const g = new GBSimulation(make(xs[i]), params, 200, 100 + i);
      g.advance(1e9);
      res.x.push(xs[i]);
      res.y.push((g.strengthRatio() - 1) * 100);
      out({ x: [...res.x], y: [...res.y] });
      i++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const s = sim.current;
  const caFrame = (): PlotFrame => {
    const t = caT.current;
    const tEnd = t.length ? t[t.length - 1] : 1000;
    return {
      series: [{ id: 'c', label: 'Ca²⁺ (normalised)', color: SERIES[0], x: t, y: caV.current, area: true }],
      xRange: [Math.max(0, tEnd - 1500), Math.max(1500, tEnd)],
      yRange: [0, Math.max(3, params.Cpre + params.Cpost + 0.5)],
      hLines: [
        { value: params.thetaD, label: `θ_d depression threshold`, color: 'rgba(139,108,240,0.8)' },
        { value: params.thetaP, label: `θ_p potentiation threshold`, color: 'rgba(10,168,187,0.9)' },
      ],
      marks: s
        ? [
            ...s.preTimes.filter((x) => x > tEnd - 1500 && x <= tEnd).map((x) => ({ x, color: '#d0860a' })),
            ...s.postTimes.filter((x) => x > tEnd - 1500 && x <= tEnd).map((x) => ({ x, color: '#e0508f' })),
          ]
        : [],
    };
  };
  const rhoFrame = (): PlotFrame => ({
    series: rhoV.current.map((v, k) => ({
      id: `r${k}`,
      label: `synapse ${k + 1}`,
      color: k < SHOW / 2 ? SERIES[0] : SERIES[1],
      x: rhoT.current,
      y: v,
      width: 1.2,
    })),
    xRange: [0, s ? s.tEnd / 1000 : 60],
    yRange: [-0.1, 1.1],
    hLines: [{ value: params.rhoStar, label: 'ρ* (unstable boundary)', color: 'rgba(160,190,220,0.35)' }],
  });
  const stdpFrame = (): PlotFrame => ({
    series: [
      { id: 'stdp', label: 'Δ strength', color: SERIES[0], x: stdp.x, y: stdp.y },
      { id: 'stdpd', label: 'points', color: SERIES[0], x: stdp.x, y: stdp.y, dots: true },
    ],
    xRange: [-100, 100],
    hLines: [{ value: 0, dashed: false, color: 'rgba(160,190,220,0.3)' }],
    vLines: [{ value: 0, color: 'rgba(160,190,220,0.2)' }],
  });
  const freqFrame = (): PlotFrame => ({
    series: [
      { id: 'fc', label: 'Δ strength', color: SERIES[2], x: freqCurve.x, y: freqCurve.y },
      { id: 'fcd', label: 'points', color: SERIES[2], x: freqCurve.x, y: freqCurve.y, dots: true },
    ],
    xRange: [0, 100],
    hLines: [{ value: 0, dashed: false, color: 'rgba(160,190,220,0.3)' }],
  });

  const ratio = s ? s.strengthRatio() : NaN;
  const set = (p: Partial<GBParams>) => setParams((x) => ({ ...x, ...p }));

  return (
    <div className="module">
      <aside className="sidebar left">
        <Panel title="Induction protocol" right={<StatusBadge status="mathematical" />}>
          <Segmented<PairingProtocol['mode']>
            small
            options={[
              { id: 'pairing', label: 'Pre + post' },
              { id: 'pre-only', label: 'Pre only' },
              { id: 'post-only', label: 'Post only' },
            ]}
            value={proto.mode}
            onChange={(mode) => setProto({ ...proto, mode })}
          />
          {proto.mode === 'pairing' && (
            <Slider label="Spike timing Δt = t_post − t_pre" value={proto.deltaT} min={-100} max={100} step={1} unit="ms" onChange={(v) => setProto({ ...proto, deltaT: v })} />
          )}
          <Slider label={proto.mode === 'pairing' ? 'Number of pairings' : 'Number of spikes'} value={proto.pairs} min={5} max={300} step={5} onChange={(v) => setProto({ ...proto, pairs: v })} />
          <Slider label="Repetition frequency" value={proto.freqHz} min={0.2} max={100} log unit="Hz" onChange={(v) => setProto({ ...proto, freqHz: Number(v.toPrecision(2)) })} />
          <Slider label="Playback" value={speed} min={1} max={200} log unit="s/s" onChange={setSpeed} />
          <Btn primary onClick={() => setRunId((r) => r + 1)}>
            <Play {...ICON} />
            Run protocol on 100 synapses
          </Btn>
          <div className="btn-row">
            <Btn onClick={() => setProto({ deltaT: 10, pairs: 60, freqHz: 1, mode: 'pairing' })}>LTP: pre→post +10 ms</Btn>
            <Btn onClick={() => setProto({ deltaT: -20, pairs: 60, freqHz: 1, mode: 'pairing' })}>LTD: post→pre −20 ms</Btn>
          </div>
          <div className="btn-row">
            <Btn onClick={() => setProto({ deltaT: 0, pairs: 100, freqHz: 100, mode: 'pre-only' })}>Tetanus 100 Hz</Btn>
            <Btn onClick={() => setProto({ deltaT: 0, pairs: 300, freqHz: 20, mode: 'pre-only' })}>20 Hz × 300</Btn>
          </div>
        </Panel>
        <Panel title="Model parameters" collapsible defaultOpen={false}>
          <Slider label="C_pre (presynaptic Ca²⁺ jump)" value={params.Cpre} min={0} max={3} step={0.05} onChange={(v) => set({ Cpre: v })} />
          <Slider label="C_post (postsynaptic Ca²⁺ jump)" value={params.Cpost} min={0} max={4} step={0.05} onChange={(v) => set({ Cpost: v })} />
          <Slider label="θ_d (depression threshold)" value={params.thetaD} min={0.2} max={3} step={0.05} onChange={(v) => set({ thetaD: v })} />
          <Slider label="θ_p (potentiation threshold)" value={params.thetaP} min={0.2} max={4} step={0.05} onChange={(v) => set({ thetaP: v })} />
          <Slider label="γ_d (depression rate)" value={params.gammaD} min={0} max={800} step={5} onChange={(v) => set({ gammaD: v })} />
          <Slider label="γ_p (potentiation rate)" value={params.gammaP} min={0} max={1200} step={5} onChange={(v) => set({ gammaP: v })} />
          <Slider label="τ_Ca" value={params.tauCa} min={5} max={80} step={1} unit="ms" onChange={(v) => set({ tauCa: v })} />
          <Slider label="Noise σ" value={params.sigma} min={0} max={6} step={0.1} onChange={(v) => set({ sigma: v })} />
          <Btn onClick={() => setParams(GB_DEFAULTS)}>Restore published values</Btn>
        </Panel>
      </aside>
      <div className={`stage split ${tall ? 'tall' : ''}`}>
        <div className="viewport">
          <Canvas camera={{ position: [6, 16, 50], fov: 42 }} dpr={[1, 2]}>
            <Snap />
            <SpineScene sim={sim} params={params} />
          </Canvas>
          <HoverTip source={spineHover} />
          <div className="stage-top">
            <span className="phase">{s ? (s.done ? 'Protocol finished — hover spines to see which switched' : 'Running protocol…') : 'Press “Run protocol” — 100 synapses, half start UP'}</span>
            <ExpandBtn className="push-right" labelled tall={tall} onToggle={() => setTall(!tall)} />
          </div>
          <div className="stage-badges">
            <StatusBadge
              status="mathematical"
              note="Each spine's head size and AMPA-receptor count follow its efficacy ρ from the Graupner–Brunel model; the head glow follows the shared calcium trace and its threshold zone; flashes and the bAP wave follow the protocol's spike times."
            />
            <StatusBadge status="illustrative" note="Spine geometry, placement, glutamate puffs and the bAP's visual speed are schematic. The model has no space: all synapses share one calcium trace." />
            <span className="hint">
              <span style={{ color: '#14c8d8' }}>●</span> UP <span style={{ color: '#5b6474' }}>●</span> DOWN · glow: <span style={{ color: '#8b6cf0' }}>■</span> θ_d &lt; c &lt; θ_p{' '}
              <span style={{ color: '#7ff3ff' }}>■</span> c &gt; θ_p · <span style={{ color: '#ffcf7a' }}>▮</span> AMPA receptor
            </span>
          </div>
        </div>
        <div className="charts">
          <div className="chart-card span2">
            <div className="chart-title">
              Postsynaptic calcium <em>▲ amber = pre spike, ▲ pink = post spike · last 1.5 s</em>
            </div>
            <Plot frame={caFrame} xLabel="time (ms)" yLabel="c (a.u.)" height={160} live />
          </div>
          <div className="chart-card span2">
            <div className="chart-title">
              Synaptic efficacy ρ of 12 example synapses <em>cyan: started UP · violet: started DOWN</em>
            </div>
            <Plot frame={rhoFrame} xLabel="protocol time (s)" yLabel="ρ" height={170} live legend={false} />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              STDP curve <em>60 pairings at 1 Hz, computed</em>
            </div>
            <Plot frame={stdpFrame} xLabel="Δt = t_post − t_pre (ms)" yLabel="Δ strength (%)" height={190} live={!!busy || stdp.x.length === 0} />
            <Btn
              disabled={!!busy}
              onClick={() =>
                progressive('stdp', Array.from({ length: 21 }, (_, i) => -100 + i * 10), (dt) => ({ deltaT: dt, pairs: 60, freqHz: 1, mode: 'pairing' }), setStdp)
              }
            >
              {busy === 'stdp' ? `Computing… ${stdp.x.length}/21` : 'Compute STDP curve'}
            </Btn>
          </div>
          <div className="chart-card">
            <div className="chart-title">
              Frequency dependence <em>300 presynaptic spikes, computed</em>
            </div>
            <Plot frame={freqFrame} xLabel="stimulation frequency (Hz)" yLabel="Δ strength (%)" height={190} live={!!busy || freqCurve.x.length === 0} />
            <Btn
              disabled={!!busy}
              onClick={() => progressive('freq', [1, 2, 5, 8, 10, 15, 20, 30, 40, 50, 70, 100], (f) => ({ deltaT: 0, pairs: 300, freqHz: f, mode: 'pre-only' }), setFreqCurve)}
            >
              {busy === 'freq' ? `Computing… ${freqCurve.x.length}/12` : 'Compute frequency curve (BCM-like)'}
            </Btn>
          </div>
        </div>
      </div>
      <aside className="sidebar right">
        <Panel title="Outcome">
          <div className="stats">
            <Stat label="Protocol progress" value={s ? `${Math.min(100, (100 * s.t) / s.tEnd).toFixed(0)}` : '—'} unit="%" />
            <Stat
              label="Strength change"
              value={isFinite(ratio) ? `${ratio >= 1 ? '+' : ''}${((ratio - 1) * 100).toFixed(1)}` : '—'}
              unit="%"
              tone={!isFinite(ratio) ? undefined : ratio > 1.02 ? 'exc' : ratio < 0.98 ? 'inh' : undefined}
            />
            <Stat label="Synapses UP" value={s ? `${Math.round(s.upFraction() * 100)}` : '—'} unit="%" hint="fraction with ρ > ρ*" />
            <Stat label="Result" value={!isFinite(ratio) || !s?.done ? '…' : ratio > 1.02 ? 'LTP' : ratio < 0.98 ? 'LTD' : 'no change'} tone={ratio > 1.02 ? 'exc' : 'inh'} />
            <Stat label="Time c > θ_d" value={s ? (s.timeAboveD / 1000).toFixed(2) : '—'} unit="s" />
            <Stat label="Time c > θ_p" value={s ? (s.timeAboveP / 1000).toFixed(2) : '—'} unit="s" />
          </div>
        </Panel>
        <Panel title="Calcium control hypothesis">
          <p>
            Each pre- and postsynaptic spike adds a calcium transient. When calcium exceeds θ_d, the synapse is pushed towards depression; above θ_p, towards
            potentiation (γ_p &gt; γ_d). Pre→post at short Δt stacks the transients high enough for LTP; post→pre leaves calcium mostly between the thresholds → LTD.
          </p>
          <p className="note">
            Graupner M, Brunel N (2012) PNAS 109:3991. Biologically, the calcium comes mainly through NMDA receptors and voltage-gated Ca²⁺ channels, and
            CaMKII / phosphatase cascades implement the bistable switch — represented here abstractly by ρ.
          </p>
        </Panel>
      </aside>
    </div>
  );
}
