import { Canvas } from '@react-three/fiber';
import { Snap } from '../../ui/Snap';
import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_SYNAPSE_CONFIG, SynapseConfig } from '../../sim/synapse/synapse';
import { TRANSMITTERS, getTransmitter } from '../../sim/synapse/transmitters';
import { Plot, PlotFrame } from '../../ui/charts/Plot';
import { Btn, ExpandBtn, FireIcon, Panel, SimControls, Slider, Stat, StatusBadge, Toggle } from '../../ui/controls';
import { LookToggle } from '../../ui/LookToggle';
import { useTourAction } from '../../ui/bus';
import { HoverTip } from '../activity/sceneKit';
import { SynCam, synHover } from './synapseLayout';
import { SERIES } from '../../ui/theme';
import { useSimLoop, useSpaceToggle } from '../../ui/useSimLoop';
import { SynapseController, isSlowSystem } from './synapseController';
import { SynapseScene, SynapseView } from './SynapseScene';

const CAMS: { id: SynCam; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'activezone', label: 'Active zone' },
  { id: 'cleft', label: 'Inside the cleft' },
  { id: 'post', label: 'Postsynaptic side' },
  { id: 'context', label: 'Axon → spine' },
];

const TX_NOTES: Record<string, { role: string; drugs: string; transporterLabel: string; enzymeLabel: string }> = {
  glutamate: {
    role: 'Main excitatory transmitter of the CNS (~80–90 % of synapses). Essential for learning (LTP) but toxic in excess (excitotoxicity after stroke).',
    drugs: 'Ketamine and memantine block NMDA receptors; perampanel blocks AMPA receptors.',
    transporterLabel: 'EAAT block (e.g. TBOA)',
    enzymeLabel: '—',
  },
  gaba: {
    role: 'Main inhibitory transmitter of the brain. GABA-A receptors mediate fast shunting/hyperpolarising inhibition; GABA-B slow inhibition.',
    drugs: 'Benzodiazepines and barbiturates potentiate GABA-A; baclofen activates GABA-B; tiagabine blocks GAT-1.',
    transporterLabel: 'GAT block (tiagabine-like)',
    enzymeLabel: '—',
  },
  acetylcholine: {
    role: 'Transmitter at the neuromuscular junction, autonomic ganglia and parasympathetic targets; in the brain a neuromodulator of attention and memory (basal forebrain).',
    drugs: 'AChE inhibitors (donepezil, neostigmine, organophosphates) prolong ACh action; curare blocks nicotinic receptors.',
    transporterLabel: '—',
    enzymeLabel: 'AChE inhibition (neostigmine-like)',
  },
  dopamine: {
    role: 'Neuromodulator for movement (nigrostriatal), reward-prediction error and motivation (mesolimbic), and working memory (mesocortical).',
    drugs: 'Cocaine and methylphenidate block DAT; amphetamine reverses it; antipsychotics block D2; L-DOPA is a precursor for Parkinson\'s disease.',
    transporterLabel: 'DAT block (cocaine-like)',
    enzymeLabel: 'COMT inhibition (entacapone-like)',
  },
  serotonin: {
    role: 'Modulates mood, sleep, appetite, and sensory gain. Released from raphe nuclei throughout the brain, largely by volume transmission.',
    drugs: 'SSRIs (fluoxetine, sertraline) block SERT; triptans act at 5-HT1B/1D; ondansetron blocks 5-HT3; psychedelics act at 5-HT2A.',
    transporterLabel: 'SERT block (SSRI-like)',
    enzymeLabel: '—',
  },
  norepinephrine: {
    role: 'From the locus coeruleus: arousal, attention, stress responses; also the sympathetic postganglionic transmitter.',
    drugs: 'NET inhibitors (atomoxetine, desipramine); clonidine is an α2 agonist; β-blockers block β-adrenergic receptors.',
    transporterLabel: 'NET block (desipramine-like)',
    enzymeLabel: 'COMT inhibition',
  },
};

export function SynapseModule() {
  const [cfg, setCfg] = useState<SynapseConfig>(DEFAULT_SYNAPSE_CONFIG);
  const [resetN, setResetN] = useState(0);
  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState(12);
  const [trainN, setTrainN] = useState(5);
  const [trainHz, setTrainHz] = useState(50);
  const [tall, setTall] = useState(false);
  const [view, setView] = useState<SynapseView>({ labels: true, cutaway: false, ions: true, cam: 'overview', camNonce: 0 });
  const tx = getTransmitter(cfg.transmitterId);
  const slow = isSlowSystem(tx.id);

  const key = `${cfg.transmitterId}|${cfg.receptorIds.join(',')}|${cfg.rrpSize}|${resetN}`;
  const ctl = useMemo(() => new SynapseController(cfg), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    ctl.sim.setLive({ caOut: cfg.caOut, recoveryTauMs: cfg.recoveryTauMs, transporterBlock: cfg.transporterBlock, enzymeBlock: cfg.enzymeBlock, receptorScale: cfg.receptorScale, mgOut: cfg.mgOut, postHoldingPA: cfg.postHoldingPA });
  }, [ctl, cfg]);
  const simRef = useMemo(() => ({ get current() { return ctl.sim; } }), [ctl]);

  useSimLoop((ms) => ctl.advance(ms), running, speed, slow ? 120 : 15);
  useSpaceToggle(() => setRunning((r) => !r));
  useTourAction(['stimulate'], () => {
    setRunning(true);
    ctl.sim.stimulate(trainN, trainHz);
  }, 1500);
  const set =(p: Partial<SynapseConfig>) => setCfg((c) => ({ ...c, ...p }));

  const selectTx = (id: string) => {
    const t = getTransmitter(id);
    setCfg((c) => ({ ...c, transmitterId: id, receptorIds: t.defaultReceptors, transporterBlock: 0, enzymeBlock: 0 }));
    setSpeed(isSlowSystem(id) ? 400 : 12);
  };

  const s = ctl.sim;
  const tr = ctl.trace;
  const tAxis = () => Array.from({ length: tr.length }, (_, i) => tr.timeAt(i));
  const xr = (): [number, number] => [Math.max(0, s.t - ctl.windowMs), Math.max(ctl.windowMs, s.t)];
  const marks = () => s.preSpikes.filter((t) => t > s.t - ctl.windowMs).map((x) => ({ x, color: '#f0566b' }));

  const vFrame = (): PlotFrame => {
    const t = tAxis();
    return {
      series: [
        { id: 'pre', label: 'Presynaptic', color: SERIES[2], x: t, y: tr.channel(0), width: 1.5 },
        { id: 'post', label: 'Postsynaptic', color: SERIES[0], x: t, y: tr.channel(1) },
      ],
      xRange: xr(),
      yRange: [-100, 50],
      hLines: [{ value: -50, label: 'post. threshold −50 mV', color: 'rgba(240,86,107,0.5)' }],
      marks: marks(),
    };
  };
  const caFrame = (): PlotFrame => ({ series: [{ id: 'ca', label: '[Ca²⁺] at release sites', color: SERIES[4], x: tAxis(), y: tr.channel(2), area: true }], xRange: xr(), marks: marks() });
  const txFrame = (): PlotFrame => {
    const t = tAxis();
    return {
      series: [
        { id: 'tc', label: 'Synaptic cleft', color: tx.color, x: t, y: tr.channel(3) },
        { id: 'te', label: 'Extrasynaptic', color: SERIES[1], x: t, y: tr.channel(4), dashed: true },
      ],
      xRange: xr(),
      yRange: [1e-6, 3],
      marks: marks(),
    };
  };
  const recFrame = (): PlotFrame => {
    const t = tAxis();
    return {
      series: s.receptors.map((r, k) => ({ id: r.p.id, label: r.p.name, color: SERIES[[0, 1, 2][k]], x: t, y: tr.channel(7 + k) })),
      xRange: xr(),
      yRange: [0, 1],
      marks: marks(),
    };
  };
  const iFrame = (): PlotFrame => ({
    series: [{ id: 'i', label: 'I_syn', color: SERIES[3], x: tAxis(), y: tr.channel(5) }],
    xRange: xr(),
    hLines: [{ value: 0, dashed: false, color: 'rgba(160,190,220,0.25)' }],
    marks: marks(),
  });
  const relFrame = (): PlotFrame => {
    const ev = s.events.filter((e) => e.t > s.t - ctl.windowMs);
    return {
      series: [
        { id: 'ev', label: 'Evoked release', color: tx.color, x: ev.filter((e) => !e.spontaneous).map((e) => e.t), y: ev.filter((e) => !e.spontaneous).map((e) => e.slot + 1), dots: true },
        { id: 'sp', label: 'Spontaneous (mini)', color: SERIES[1], x: ev.filter((e) => e.spontaneous).map((e) => e.t), y: ev.filter((e) => e.spontaneous).map((e) => e.slot + 1), dots: true },
      ],
      xRange: xr(),
      yRange: [0, s.docked.length + 1],
      marks: marks(),
    };
  };

  const note = TX_NOTES[tx.id];
  const signs = new Set(s.receptors.map((r) => r.p.effect));
  const pv = ctl.meanRelease() / s.docked.length;
  const nmda = cfg.receptorIds.includes('nmda');

  return (
    <div className="module">
      <aside className="sidebar left">
        <Panel title="Neurotransmitter">
          <div className="tx-grid">
            {TRANSMITTERS.map((t) => (
              <button key={t.id} className={t.id === tx.id ? 'on' : ''} style={{ color: t.color }} onClick={() => selectTx(t.id)}>
                <b>{t.short}</b>
                <span style={{ color: 'var(--dim)' }}>{t.name}</span>
              </button>
            ))}
          </div>
        </Panel>
        <Panel title="Postsynaptic receptors">
          <div className="receptor-list">
            {tx.receptors.map((r) => {
              const on = cfg.receptorIds.includes(r.id);
              return (
                <label key={r.id} className={`receptor ${on ? 'on' : ''}`}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => set({ receptorIds: on ? cfg.receptorIds.filter((x) => x !== r.id) : [...cfg.receptorIds, r.id].slice(0, 3) })}
                  />
                  <div className="rn">
                    <b>{r.name}</b>
                    <span className={`ei ${r.effect}`}>{r.effect}</span>
                    <span className="tag">{r.kind === 'ionotropic' ? 'ionotropic' : 'GPCR'}</span>
                  </div>
                  <p>{r.mechanism}</p>
                </label>
              );
            })}
          </div>
        </Panel>
        <Panel title="Presynaptic stimulation">
          <div className="btn-row">
            <Btn primary onClick={() => ctl.sim.stimulate(1)}>
              <FireIcon />
              Single spike
            </Btn>
            <Btn onClick={() => ctl.sim.stimulate(trainN, trainHz)}>Train ×{trainN}</Btn>
          </div>
          <Slider label="Spikes in train" value={trainN} min={2} max={40} step={1} onChange={setTrainN} />
          <Slider label="Train frequency" value={trainHz} min={1} max={200} log unit="Hz" onChange={(v) => setTrainHz(Math.round(v))} />
        </Panel>
        <Panel title="Synaptic parameters" collapsible>
          <Slider label="Extracellular [Ca²⁺]" value={cfg.caOut} min={0.25} max={4} step={0.05} unit="mM" onChange={(v) => set({ caOut: v })} hint="Release depends steeply (~4th power) on Ca²⁺ entry." />
          <Slider label="Readily releasable pool" value={cfg.rrpSize} min={2} max={20} step={1} unit="vesicles" onChange={(v) => set({ rrpSize: v })} />
          <Slider label="Vesicle recovery τ" value={cfg.recoveryTauMs} min={50} max={3000} log unit="ms" onChange={(v) => set({ recoveryTauMs: Math.round(v) })} />
          <Slider label="Receptor number (gmax scale)" value={cfg.receptorScale} min={0} max={3} step={0.05} unit="×" onChange={(v) => set({ receptorScale: v })} />
          {note.transporterLabel !== '—' && (
            <Slider label={note.transporterLabel} value={cfg.transporterBlock} min={0} max={1} onChange={(v) => set({ transporterBlock: v })} format={(v) => `${Math.round(v * 100)} %`} />
          )}
          {note.enzymeLabel !== '—' && (
            <Slider label={note.enzymeLabel} value={cfg.enzymeBlock} min={0} max={1} onChange={(v) => set({ enzymeBlock: v })} format={(v) => `${Math.round(v * 100)} %`} />
          )}
          {nmda && <Slider label="Extracellular [Mg²⁺]" value={cfg.mgOut} min={0} max={2} step={0.05} unit="mM" onChange={(v) => set({ mgOut: v })} hint="Mg²⁺ blocks NMDA receptors at rest; remove it to unmask NMDA currents." />}
          <Slider label="Postsynaptic holding current" value={cfg.postHoldingPA} min={-20} max={35} step={0.5} unit="pA" onChange={(v) => set({ postHoldingPA: v })} hint="Depolarise the postsynaptic cell to reveal inhibition or relieve the NMDA Mg²⁺ block." />
        </Panel>
        <Panel title="Simulation">
          <SimControls
            running={running}
            onToggle={() => setRunning(!running)}
            onReset={() => setResetN((n) => n + 1)}
            onStep={() => ctl.advance(slow ? 10 : 0.5)}
            speed={speed}
            onSpeed={setSpeed}
            speedRange={[1, 2000]}
            speedUnit="ms/s"
            time={s.t}
          />
        </Panel>
        <Panel title="3D view">
          <div className="btn-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {CAMS.map((c) => (
              <Btn key={c.id} className={view.cam === c.id ? 'primary' : ''} onClick={() => setView((v) => ({ ...v, cam: c.id, camNonce: v.camNonce + 1 }))}>
                {c.label}
              </Btn>
            ))}
          </div>
          <Toggle label="Cut away the front half of the membranes" value={view.cutaway} onChange={(b) => setView((v) => ({ ...v, cutaway: b }))} />
          <Toggle label="Ion flux through open channels" value={view.ions} onChange={(b) => setView((v) => ({ ...v, ions: b }))} />
          <Toggle label="Labels" value={view.labels} onChange={(b) => setView((v) => ({ ...v, labels: b }))} />
          <p className="note">
            Membrane colour follows V_pre and V_post. Ion dots leave each open channel at a rate set by its computed current (1 dot ≈ 25 000 ions); their direction
            and species follow the sign of the current and the reversal potential. Hover any structure for its live values.
          </p>
        </Panel>
      </aside>
      <div className={`stage split ${tall ? 'tall' : ''}`}>
        <div className="viewport">
          <Canvas key={key} camera={{ position: [11, 4, 17], fov: 42 }} dpr={[1, 2]}>
            <Snap />
            <SynapseScene sim={simRef} tx={tx} view={view} />
          </Canvas>
          <HoverTip source={synHover} />
          <div className="stage-top">
            {[...signs].map((e) => (
              <span key={e} className={`ei ${e}`}>
                {e === 'excitatory' ? '+ Excitatory (depolarising)' : e === 'inhibitory' ? '− Inhibitory (hyperpolarising / shunting)' : '~ Modulatory (second messenger)'}
              </span>
            ))}
            <div className="push-right" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <LookToggle />
              <ExpandBtn labelled tall={tall} onToggle={() => setTall(!tall)} />
            </div>
          </div>
          <div className="stage-badges">
            <StatusBadge status="simplified" note="Kinetic model of release, clearance and receptor binding (see Models guide)." />
            <StatusBadge status="illustrative" note="Particle counts, vesicle docking/fusion and receptor opening follow the model; positions, protein shapes and motion are schematic. Scale ≈ 67 nm per unit; cleft widened ~8×, proteins ~2.5×; endocytosis shown much faster than its real ~10–20 s." />
            <span className="hint">
              <span style={{ color: '#fff' }}>●</span> Ca²⁺ <span style={{ color: tx.color }}>●</span> {tx.short} <span style={{ color: '#2fae5a' }}>■</span> transporter{' '}
              <span style={{ color: '#ffb347' }}>●</span> Na⁺ <span style={{ color: '#ff6b9d' }}>●</span> K⁺ <span style={{ color: '#7dff9a' }}>●</span> Cl⁻
              {tx.kEnzyme > 0 && (
                <>
                  {' '}
                  <span style={{ color: '#e0508f' }}>◆</span> enzyme
                </>
              )}
            </span>
          </div>
        </div>
        <div className="charts">
          <div className="chart-card span2">
            <div className="chart-title">
              Membrane potential <em>mV · ▲ presynaptic spike</em>
            </div>
            <Plot frame={vFrame} xLabel="time (ms)" yLabel="V (mV)" height={160} directLabels />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              Presynaptic Ca²⁺ <em>µM at release sites</em>
            </div>
            <Plot frame={caFrame} xLabel="time (ms)" yLabel="[Ca²⁺] (µM)" height={130} />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              Vesicle release events <em>slot # vs time</em>
            </div>
            <Plot frame={relFrame} xLabel="time (ms)" yLabel="docking site" height={130} />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              {tx.name} concentration <em>mM, log scale</em>
            </div>
            <Plot frame={txFrame} xLabel="time (ms)" yLabel="[T] (mM)" height={140} yLog />
          </div>
          <div className="chart-card">
            <div className="chart-title">
              Receptor activation <em>fraction 0–1</em>
            </div>
            <Plot frame={recFrame} xLabel="time (ms)" yLabel="activation" height={140} />
          </div>
          <div className="chart-card span2">
            <div className="chart-title">
              Synaptic current <em>pA · inward (excitatory) &lt; 0</em>
            </div>
            <Plot frame={iFrame} xLabel="time (ms)" yLabel="I (pA)" height={120} />
          </div>
        </div>
      </div>
      <aside className="sidebar right">
        <Panel title={tx.name}>
          <p className="lead">{note.role}</p>
          <table className="kv">
            <tbody>
              <tr>
                <td>Clearance (transport)</td>
                <td>{tx.transporter}</td>
              </tr>
              <tr>
                <td>Enzymatic degradation</td>
                <td>{tx.enzyme}</td>
              </tr>
              <tr>
                <td>Pharmacology</td>
                <td>{note.drugs}</td>
              </tr>
            </tbody>
          </table>
        </Panel>
        <Panel title="Measurements">
          <div className="stats">
            <Stat label="Docked vesicles" value={`${s.dockedCount}/${s.docked.length}`} />
            <Stat label="Release prob. / vesicle" value={isFinite(pv) ? pv.toFixed(2) : '—'} hint="Mean evoked releases per spike ÷ pool size (last 50 spikes)" />
            <Stat label="Quantal content" value={isFinite(ctl.meanRelease()) ? ctl.meanRelease().toFixed(2) : '—'} unit="ves/spike" />
            <Stat label="Last PSP" value={isFinite(ctl.lastPSP) ? (ctl.lastPSP >= 0 ? '+' : '') + ctl.lastPSP.toFixed(2) : '—'} unit="mV" tone={ctl.lastPSP >= 0 ? 'exc' : 'inh'} />
            <Stat label="Postsynaptic V" value={s.Vpost.toFixed(1)} unit="mV" />
            <Stat label="Post. spikes" value={String(s.postSpikes.length)} />
            <Stat label="Peak cleft [T]" value={(tr.length ? Math.max(...tr.channel(3)) : 0).toPrecision(2)} unit="mM" />
            <Stat label="2nd messenger" value={(s.messenger * 100).toFixed(0)} unit="%" tone="warn" hint="Normalised activation of Gs/Gq cascades (D1, 5-HT2A, β1, α1) — no direct current" />
          </div>
        </Panel>
        <Panel title="Try this" collapsible>
          <ul className="facts">
            <li>Lower [Ca²⁺]o from 2 → 1 mM: release falls ~5-fold (Ca²⁺ cooperativity).</li>
            <li>Fire a 20-spike train at 100 Hz: the pool depletes → synaptic depression; EPSPs summate in time.</li>
            <li>Glutamate: remove Mg²⁺ or depolarise the cell to unblock NMDA receptors.</li>
            <li>GABA: hold the cell at −55 mV (≈ +20 pA) to see IPSPs clearly; enable GABA-B and fire a train.</li>
            <li>ACh: inhibit AChE and watch ACh linger in the cleft.</li>
            <li>Dopamine / serotonin: block the transporter and compare the extrasynaptic time course (log plot).</li>
          </ul>
        </Panel>
      </aside>
    </div>
  );
}
