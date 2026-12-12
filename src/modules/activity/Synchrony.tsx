import { Canvas } from '@react-three/fiber';
import { Snap } from '../../ui/Snap';
import { useEffect, useMemo, useState } from 'react';
import { HoverTip } from './sceneKit';
import { SynchronyScene, syncHover } from './SynchronyScene';
import { KURAMOTO_DEFAULTS, Kuramoto, KuramotoParams } from '../../sim/activity/kuramoto';
import { TraceBuffer } from '../../sim/util/buffers';
import { Plot, PlotFrame } from '../../ui/charts/Plot';
import { drawTooltip, useCanvas } from '../../ui/charts/useCanvas';
import { Btn, ExpandBtn, Panel, SimControls, Slider, Stat, StatusBadge, Toggle } from '../../ui/controls';
import { C, SERIES } from '../../ui/theme';
import { useSimLoop, useSpaceToggle } from '../../ui/useSimLoop';

class KController {
  k: Kuramoto;
  trace = new TraceBuffer(6000, 2);
  private n = 0;
  constructor(p: KuramotoParams) {
    this.k = new Kuramoto(p);
  }
  advance(sec: number) {
    const steps = Math.round(sec / this.k.dt);
    for (let i = 0; i < steps; i++) {
      this.k.step();
      if (this.n++ % 2 === 0) this.trace.push(this.k.t, this.k.R, this.k.field);
    }
  }
}

function PhaseCircle({ ctl }: { ctl: { readonly current: KController } }) {
  const { canvasRef } = useCanvas((ctx, w, h, ptr) => {
    const k = ctl.current.k;
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(w, h) / 2 - 22;
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();
    const f0 = k.p.f0 * 2 * Math.PI;
    let hover = -1;
    for (let i = 0; i < k.theta.length; i++) {
      const th = k.theta[i];
      const x = cx + Math.cos(th) * r;
      const y = cy - Math.sin(th) * r;
      // colour by natural-frequency deviation (diverging: slower violet ← → faster cyan)
      const dev = Math.max(-1, Math.min(1, (k.omega[i] - f0) / (2 * Math.PI * Math.max(0.05, k.p.sigmaHz) * 2)));
      ctx.fillStyle = dev >= 0 ? `rgba(62,224,240,${0.45 + 0.55 * dev})` : `rgba(167,139,250,${0.45 - 0.55 * dev})`;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
      if (ptr.inside && Math.hypot(ptr.x - x, ptr.y - y) < 6) hover = i;
    }
    // order parameter vector
    const ox = cx + Math.cos(k.psi) * r * k.R;
    const oy = cy - Math.sin(k.psi) * r * k.R;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ox, oy);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ox, oy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '11px "IBM Plex Mono", monospace';
    ctx.fillStyle = C.text;
    ctx.fillText(`R = ${k.R.toFixed(3)}`, 8, 16);
    if (hover >= 0)
      drawTooltip(ctx, ptr.x, ptr.y, [{ text: `oscillator #${hover}` }, { text: `natural f = ${(k.omega[hover] / (2 * Math.PI)).toFixed(2)} Hz` }, { text: `phase = ${(((k.theta[hover] % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).toFixed(2)} rad` }], w, h);
  });
  return <canvas ref={canvasRef} style={{ width: '100%', height: 300, display: 'block' }} />;
}

export function Synchrony() {
  // start above the critical coupling (K_c ≈ 5 rad/s for σ = 0.5 Hz) so synchrony emerges from random phases
  const [p, setP] = useState<KuramotoParams>({ ...KURAMOTO_DEFAULTS, K: 7.5 });
  const [resetN, setResetN] = useState(0);
  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState(0.5);
  const struct = `${p.N}|${p.f0}|${p.sigmaHz}|${resetN}`;
  const ctl = useMemo(() => new KController(p), [struct]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    ctl.k.p = { ...ctl.k.p, K: p.K, noise: p.noise };
  }, [ctl, p.K, p.noise]);
  const ref = useMemo(() => ({ get current() { return ctl; } }), [ctl]);
  const kRef = useMemo(() => ({ get current() { return ctl.k; } }), [ctl]);
  const [labels, setLabels] = useState(true);
  const [tall, setTall] = useState(false);
  useSimLoop((s) => ctl.advance(s), running, speed, 0.2);
  useSpaceToggle(() => setRunning((r) => !r));
  const [sweep, setSweep] = useState<{ K: number[]; R: number[] }>({ K: [], R: [] });
  const [sweeping, setSweeping] = useState(false);

  const runSweep = () => {
    setSweeping(true);
    const Kc = ctl.k.Kc;
    const Ks = Array.from({ length: 24 }, (_, i) => (i / 23) * 3 * Kc);
    const res: { K: number[]; R: number[] } = { K: [], R: [] };
    let i = 0;
    const tick = () => {
      if (i >= Ks.length) {
        setSweeping(false);
        return;
      }
      const m = new Kuramoto({ ...p, K: Ks[i], noise: 0 });
      for (let s = 0; s < 4000; s++) m.step();
      let acc = 0;
      for (let s = 0; s < 1000; s++) {
        m.step();
        acc += m.R;
      }
      res.K.push(Ks[i]);
      res.R.push(acc / 1000);
      setSweep({ K: [...res.K], R: [...res.R] });
      i++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const tr = ctl.trace;
  const tAxis = () => Array.from({ length: tr.length }, (_, i) => tr.timeAt(i));
  const win = 5;
  const rFrame = (): PlotFrame => ({
    series: [{ id: 'R', label: 'R(t)', color: SERIES[0], x: tAxis(), y: tr.channel(0) }],
    xRange: [Math.max(0, ctl.k.t - win), Math.max(win, ctl.k.t)],
    yRange: [0, 1],
  });
  const fieldFrame = (): PlotFrame => ({
    series: [{ id: 'f', label: 'mean field', color: SERIES[1], x: tAxis(), y: tr.channel(1), width: 1.5 }],
    xRange: [Math.max(0, ctl.k.t - 2), Math.max(2, ctl.k.t)],
    yRange: [-1, 1],
  });
  const sweepFrame = (): PlotFrame => ({
    series: [
      { id: 's', label: 'Simulated R (time-averaged)', color: SERIES[0], x: sweep.K, y: sweep.R },
      { id: 'sd', label: 'samples', color: SERIES[0], x: sweep.K, y: sweep.R, dots: true },
    ],
    xRange: [0, 3 * ctl.k.Kc],
    yRange: [0, 1],
    vLines: [{ value: ctl.k.Kc, label: `K_c = ${ctl.k.Kc.toFixed(2)}`, color: 'rgba(240,86,107,0.6)' }],
    hLines: [{ value: 1 / Math.sqrt(p.N), label: '1/√N (finite-size floor)', color: 'rgba(160,190,220,0.3)' }],
  });

  return (
    <div className="module">
      <aside className="sidebar left">
        <Panel title="Coupled oscillators (Kuramoto)" right={<StatusBadge status="mathematical" />}>
          <Slider label="Coupling strength K" value={p.K} min={0} max={Math.max(10, ctl.k.Kc * 3)} step={0.05} unit="rad/s" onChange={(v) => setP({ ...p, K: v })} format={(v) => `${v.toFixed(2)} (${(v / ctl.k.Kc).toFixed(2)} K_c)`} />
          <Slider label="Frequency spread σ" value={p.sigmaHz} min={0} max={3} step={0.05} unit="Hz" onChange={(v) => setP({ ...p, sigmaHz: v })} />
          <Slider label="Mean frequency f₀" value={p.f0} min={1} max={40} step={0.5} unit="Hz" onChange={(v) => setP({ ...p, f0: v })} />
          <Slider label="Phase noise" value={p.noise} min={0} max={3} step={0.05} unit="rad/√s" onChange={(v) => setP({ ...p, noise: v })} />
          <Slider label="Oscillators N" value={p.N} min={10} max={400} step={10} onChange={(v) => setP({ ...p, N: v })} />
          <div className="btn-row">
            <Btn onClick={() => ctl.k.scramble()}>Scramble phases</Btn>
            <Btn onClick={() => setP({ ...p, K: Number((ctl.k.Kc * 1.5).toFixed(2)) })}>K = 1.5 K_c</Btn>
          </div>
        </Panel>
        <Panel title="Simulation">
          <SimControls
            running={running}
            onToggle={() => setRunning(!running)}
            onReset={() => setResetN((n) => n + 1)}
            onStep={() => ctl.advance(0.01)}
            speed={speed}
            onSpeed={setSpeed}
            speedRange={[0.02, 3]}
            speedUnit="s/s"
            time={ctl.k.t}
            timeUnit="s"
          />
        </Panel>
        <Panel title="3D view">
          <Toggle label="Labels" value={labels} onChange={setLabels} />
          <p className="note">
            Raise K above K_c and watch the oscillators near the middle of the cylinder line up into a vertical stripe (the locked cluster) while the fastest and
            slowest keep circling. Hover an oscillator to see whether it can lock (|ω − ω₀| &lt; K·R).
          </p>
        </Panel>
      </aside>
      <div className={`stage split ${tall ? 'tall' : ''}`}>
        <div className="viewport">
          <Canvas camera={{ position: [14, 20, 52], fov: 42 }} dpr={[1, 2]}>
            <Snap />
            <SynchronyScene key={struct} k={kRef} labels={labels} />
          </Canvas>
          <HoverTip source={syncHover} />
          <div className="stage-top">
            <span className="phase">Height = natural-frequency offset · angle = phase relative to a frame rotating at f₀</span>
            <ExpandBtn className="push-right" labelled tall={tall} onToggle={() => setTall(!tall)} />
          </div>
          <div className="stage-badges">
            <StatusBadge status="mathematical" note="Positions, the order-parameter arrow, flashes (phase crossing 0) and halo brightness (mean field) are computed from the Kuramoto model." />
            <StatusBadge status="illustrative" note="The spatial arrangement of the firefly cluster is arbitrary: the model has all-to-all coupling and no space." />
            <span className="hint">
              <span style={{ color: '#3ee0f0' }}>●</span> faster than f₀ <span style={{ color: '#a78bfa' }}>●</span> slower than f₀ · white arrow = R·e^(iψ)
            </span>
          </div>
        </div>
        <div className="charts">
          <div className="chart-card">
            <div className="chart-title">
              Phases on the unit circle <em>white arrow = order parameter R·e^(iψ)</em>
            </div>
            <PhaseCircle ctl={ref} />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              Synchronisation transition <em>R vs K, computed</em>
            </div>
            <Plot frame={sweepFrame} xLabel="coupling K (rad/s)" yLabel="R" height={250} live={sweeping || sweep.K.length === 0} />
            <Btn onClick={runSweep} disabled={sweeping}>
              {sweeping ? `Sweeping… ${sweep.K.length}/24` : 'Run K sweep (24 simulations)'}
            </Btn>
          </div>
          <div className="chart-card span2">
            <div className="chart-title">
              Order parameter R(t) <em>0 = incoherent · 1 = phase-locked</em>
            </div>
            <Plot frame={rFrame} xLabel="time (s)" yLabel="R" height={130} />
          </div>
          <div className="chart-card span2">
            <div className="chart-title">
              Mean field (R cos ψ) <em>what a population recording would see</em>
            </div>
            <Plot frame={fieldFrame} xLabel="time (s)" yLabel="field" height={120} />
          </div>
        </div>
      </div>
      <aside className="sidebar right">
        <Panel title="State">
          <div className="stats">
            <Stat label="Order parameter R" value={ctl.k.R.toFixed(3)} tone="exc" />
            <Stat label="Critical coupling K_c" value={ctl.k.Kc.toFixed(2)} unit="rad/s" hint="K_c = 2/(π g(0)) for Gaussian g(ω), infinite N" />
            <Stat label="K / K_c" value={(p.K / ctl.k.Kc).toFixed(2)} tone={p.K > ctl.k.Kc ? 'exc' : 'warn'} />
            <Stat label="Regime" value={ctl.k.R > 0.7 ? 'Locked' : ctl.k.R > 0.3 ? 'Partial' : 'Incoherent'} />
          </div>
        </Panel>
        <Panel title="Why it matters">
          <p>
            Neural oscillations require populations to fire coherently. Kuramoto's model shows the generic principle: below a critical coupling, units with different
            natural frequencies drift independently; above it, a synchronised cluster emerges and grows — a phase transition.
          </p>
          <p className="note">
            The model is abstract (phase-only oscillators, all-to-all coupling). For spiking-network synchrony see the Network lab; for rhythms of a cortical column
            see Oscillations.
          </p>
        </Panel>
      </aside>
    </div>
  );
}
