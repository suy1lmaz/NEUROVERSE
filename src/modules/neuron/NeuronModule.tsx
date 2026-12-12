import { Canvas } from '@react-three/fiber';
import { Snap } from '../../ui/Snap';
import { useEffect, useMemo, useRef, useState } from 'react';
import { regionById } from '../../data/anatomy';
import { NEURON_TYPES, PARTS, neuronType } from '../../data/neurons';
import { buildMorphology, partsOf } from '../../geometry/neuron/morphology';
import { useApp } from '../../state/appStore';
import { CORTICAL_LAYERS, TISSUE_CLASSES, TissueClassId } from '../../data/tissue';
import { TissueData, buildTissue } from '../../geometry/tissue/tissueBlock';
import { Btn, CloseIcon, ExpandBtn, FireIcon, ICON, Panel, Segmented, SimControls, Slider, StatusBadge, Toggle } from '../../ui/controls';
import { Plot, PlotFrame } from '../../ui/charts/Plot';
import { useSimLoop, useSpaceToggle } from '../../ui/useSimLoop';
import { LookToggle } from '../../ui/LookToggle';
import { ClickMode, NeuronScene, followInfo, neuronHover, neuronProbe } from './NeuronScene';
import { Route } from 'lucide-react';
import { useTourAction } from '../../ui/bus';
import { NeuronSimController, SITE_COLORS, SiteId } from './neuronSim';
import type { Conditions } from '../../sim/neuron/compartmental';
import { TissueScene, TissueView as TissueViewState, tissueHover } from './TissueScene';

type View = 'cell' | 'tissue';

export function NeuronModule() {
  const [view, setView] = useState<View>('cell');
  const switcher = (
    <Segmented<View>
      options={[
        { id: 'cell', label: 'Single neuron' },
        { id: 'tissue', label: 'Tissue block' },
      ]}
      value={view}
      onChange={setView}
    />
  );
  return (
    <div style={{ height: '100%', position: 'relative' }}>
      {view === 'cell' ? <SingleCell switcher={switcher} /> : <TissueView switcher={switcher} />}
      <OpenCellListener onOpen={() => setView('cell')} />
    </div>
  );
}

/** lets the tissue view ask for the single-cell view of a class */
const openCellBus = new EventTarget();
function OpenCellListener({ onOpen }: { onOpen: () => void }) {
  useEffect(() => {
    const h = () => onOpen();
    openCellBus.addEventListener('open', h);
    return () => openCellBus.removeEventListener('open', h);
  }, [onOpen]);
  return null;
}

function TissueView({ switcher }: { switcher: React.ReactNode }) {
  const [data, setData] = useState<TissueData | null>(null);
  const [selectedCell, setSelectedCell] = useState(-1);
  const [view, setView] = useState<TissueViewState>({ neurons: true, glia: true, vessels: true, whiteMatter: true, somata: true, layers: true, cut: 0, focusClass: null });
  useEffect(() => {
    const id = setTimeout(() => setData(tissueCache ??= buildTissue(7)), 30);
    return () => clearTimeout(id);
  }, []);
  const set = (p: Partial<TissueViewState>) => setView((v) => ({ ...v, ...p }));
  const cell = data && selectedCell >= 0 ? data.cells[selectedCell] : null;
  const cls = cell ? TISSUE_CLASSES[cell.cls] : view.focusClass ? TISSUE_CLASSES[view.focusClass] : null;
  const layer = cell ? CORTICAL_LAYERS.find((l) => l.id === cell.layer) : null;
  const setType = useApp((s) => s.setNeuronType);

  return (
    <div className="module">
      <aside className="sidebar left">
        {switcher}
        <Panel title="Cell classes" right={<span className="count">{data ? data.cells.length + data.somata.length : '…'} cells</span>}>
          <div className="structure-list">
            {(Object.keys(TISSUE_CLASSES) as TissueClassId[]).map((id) => {
              const c = TISSUE_CLASSES[id];
              return (
                <button key={id} className={`sitem ${view.focusClass === id ? 'on' : ''}`} onClick={() => set({ focusClass: view.focusClass === id ? null : id })} title="Click to highlight this class">
                  <i style={{ background: c.color }} />
                  {c.name}
                  <em style={{ marginLeft: 'auto', fontSize: 10.5 }}>{data?.stats[id] && id !== 'vessels' && id !== 'whiteMatter' ? data.stats[id] : ''}</em>
                </button>
              );
            })}
          </div>
        </Panel>
        <Panel title="Show">
          <div className="toggles">
            <Toggle label="Neurons (full morphologies)" value={view.neurons} onChange={(v) => set({ neurons: v })} />
            <Toggle label="Other neuronal somata" value={view.somata} onChange={(v) => set({ somata: v })} />
            <Toggle label="Glia (astrocytes, oligodendrocytes, microglia)" value={view.glia} onChange={(v) => set({ glia: v })} />
            <Toggle label="Blood vessels & red blood cells" value={view.vessels} onChange={(v) => set({ vessels: v })} />
            <Toggle label="White matter" value={view.whiteMatter} onChange={(v) => set({ whiteMatter: v })} />
            <Toggle label="Layer guides & scale bar" value={view.layers} onChange={(v) => set({ layers: v })} />
          </div>
          <Slider label="Cut-away (front → back)" value={view.cut} min={0} max={0.9} onChange={(v) => set({ cut: v })} format={(v) => `${Math.round(v * 700)} µm`} />
        </Panel>
      </aside>
      <div className="stage">
        {data ? (
          <Canvas camera={{ fov: 40, near: 0.5, far: 2000 }} dpr={[1, 2]}>
            <Snap />
            <TissueScene data={data} view={view} selectedCell={selectedCell} onPick={setSelectedCell} />
          </Canvas>
        ) : (
          <div className="loading">
            <div className="loading-title">Growing cortical tissue</div>
            <p>Generating neurons, glia and microvasculature…</p>
          </div>
        )}
        <TissueHoverTip />
        <div className="stage-badges">
          <StatusBadge status="illustrative" note="Layer proportions, cell classes and relative sizes follow textbook neocortex; positions and morphologies are generated, and density is far lower than real tissue." />
          <span className="hint">Block ≈ 0.7 × 0.7 × 1.6 mm · click any cell · drag the cut-away to look inside</span>
        </div>
      </div>
      <aside className="sidebar right">
        {cls ? (
          <Panel
            title={
              <>
                <i className="dot" style={{ background: cls.color }} />
                {cls.name}
              </>
            }
            right={
              <button
                className="x"
                onClick={() => {
                  setSelectedCell(-1);
                  set({ focusClass: null });
                }}
              >
                <CloseIcon />
              </button>
            }
          >
            <div className="region-meta">
              <span className="chip">{cls.kind}</span>
              {layer && <span className="chip">{layer.name}</span>}
              <StatusBadge status="established" />
            </div>
            <p className="lead">{cls.summary}</p>
            <ul className="facts">
              {cls.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
            {cls.openAs && (
              <Btn
                primary
                onClick={() => {
                  setType(cls.openAs!);
                  openCellBus.dispatchEvent(new Event('open'));
                }}
              >
                Open this cell type in the single-neuron view →
              </Btn>
            )}
          </Panel>
        ) : (
          <Panel title="Neocortex: six layers">
            <p className="lead">A block of six-layered neocortex from the pial surface down into white matter, with its main cell classes and blood supply.</p>
            <table className="kv">
              <tbody>
                {CORTICAL_LAYERS.map((l) => (
                  <tr key={l.id}>
                    <td>{l.name}</td>
                    <td>{l.content}</td>
                  </tr>
                ))}
                <tr>
                  <td>White matter</td>
                  <td>Myelinated axons entering and leaving the cortex.</td>
                </tr>
              </tbody>
            </table>
            <p className="note">
              Information flows canonically thalamus → L4 → L2/3 → L5 → subcortical targets, with L6 feeding back to the thalamus (Douglas & Martin's canonical
              microcircuit — a simplification).
            </p>
          </Panel>
        )}
      </aside>
    </div>
  );
}

let tissueCache: TissueData | null = null;

function TissueHoverTip() {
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
      const t = tissueHover.current;
      if (el) {
        el.style.display = t ? 'block' : 'none';
        if (t) {
          el.textContent = t;
          el.style.transform = `translate(${pos.x + 14}px, ${pos.y + 14}px)`;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', mv);
      tissueHover.current = null;
    };
  }, []);
  return <div ref={ref} className="hover-tip" />;
}

function SingleCell({ switcher }: { switcher: React.ReactNode }) {
  const [showContext, setShowContext] = useState(true);
  const [showSpines, setShowSpines] = useState(true);
  const diveFrom = useApp((s) => s.diveFrom);
  const returnToBrain = useApp((s) => s.returnToBrain);
  const type = useApp((s) => s.neuronType);

  const [voltage, setVoltage] = useState(false);
  const look = useApp((s) => s.look);
  const [labels, setLabels] = useState(true);
  const [clickMode, setClickMode] = useState<ClickMode>('inspect');
  const [synInh, setSynInh] = useState(false);
  const [synW, setSynW] = useState(2);
  const [mult, setMult] = useState(1.5);
  const [hold, setHold] = useState(0);
  const [barrage, setBarrage] = useState(0);
  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [tall, setTall] = useState(false);
  const [resetN, setResetN] = useState(0);
  const ctl = useMemo(() => new NeuronSimController(buildMorphology(type, 3)), [type, resetN]);
  const simRef = useMemo(() => ({ get current() { return ctl; } }), [ctl]);
  useEffect(() => {
    ctl.cable.holdNA = hold;
  }, [ctl, hold]);
  useEffect(() => {
    ctl.setBarrage(barrage);
  }, [ctl, barrage]);
  useEffect(() => {
    setHold(0);
    setBarrage(0);
  }, [type]);
  useSimLoop((ms) => ctl.advance(ms), running, speed, 25);
  useSpaceToggle(() => setRunning((r) => !r));
  const c = ctl.cable;
  const sensory = type === 'sensory';
  // the glass look already shows depolarisation as light; only the simple look needs the voltage colours to see a spike
  const showVolt = () => {
    if (look === 'simple') setVoltage(true);
  };
  const fire = () => {
    ctl.fire(mult);
    showVolt();
  };
  // "Follow the spike": slow the playback, fire, and let the camera ride along the axon
  const [followN, setFollowN] = useState(0);
  const [following, setFollowing] = useState(false);
  const speedBefore = useRef(1);
  const follow = () => {
    if (!following) speedBefore.current = speed;
    setFollowing(true);
    setRunning(true);
    setSpeed(0.25);
    ctl.fire(Math.max(mult, 1.2));
    showVolt();
    setFollowN((n) => n + 1);
  };
  const followDone = () => {
    setFollowing(false);
    setTimeout(() => setSpeed(speedBefore.current), 1200);
  };
  useTourAction(['fire', 'follow'], (a) => {
    setRunning(true);
    if (a === 'fire') fire();
    else follow();
  }, 1200);

  const win = 40;
  const tr = ctl.trace;
  const tracesFrame = (): PlotFrame => {
    const t = Array.from({ length: tr.length }, (_, i) => tr.timeAt(i));
    const names: [SiteId, string][] = [
      ['dendrite', sensory ? 'Receptor ending' : 'Distal dendrite'],
      ['soma', 'Soma'],
      ['ais', 'Axon initial segment'],
      ['terminal', 'Axon terminal'],
    ];
    const ch: Record<SiteId, number> = { soma: 0, ais: 1, dendrite: 2, terminal: 3, synapse: 4 };
    const series = names.filter(([id]) => !(sensory && id === 'ais')).map(([id, label]) => ({ id, label, color: SITE_COLORS[id], x: t, y: Array.from(tr.channel(ch[id])), width: id === 'soma' ? 2 : 1.4 }));
    if (ctl.synSite >= 0) series.push({ id: 'synapse', label: 'Your synapse site', color: SITE_COLORS.synapse, x: t, y: Array.from(tr.channel(4)), width: 1.4 });
    return { series, xRange: [Math.max(0, c.t - win), Math.max(win, c.t)], yRange: [-90, 50], hLines: [{ value: -65, label: 'rest', color: 'rgba(160,190,220,0.25)' }] };
  };
  const spaceFrame = (): PlotFrame => {
    const xd: number[] = [];
    const yd: number[] = [];
    const xa: number[] = [];
    const ya: number[] = [];
    for (let i = 0; i < c.N; i++) {
      if (c.axonal[i]) {
        xa.push(c.pathUm[i]);
        ya.push(c.V[i]);
      } else {
        xd.push(-c.pathUm[i]);
        yd.push(c.V[i]);
      }
    }
    return {
      series: [
        { id: 'd', label: sensory ? 'Soma & peripheral branch' : 'Soma & dendrites', color: SITE_COLORS.dendrite, x: xd, y: yd, dots: true },
        { id: 'a', label: sensory ? 'Central branch' : 'Axon', color: SITE_COLORS.terminal, x: xa, y: ya, dots: true },
      ],
      yRange: [-90, 50],
      xRange: [Math.min(-10, ...xd) - 10, Math.max(10, ...xa) + 10],
      vLines: [{ value: 0, label: 'soma', color: 'rgba(160,190,220,0.35)' }],
    };
  };

  return (
    <div className="module">
      <aside className="sidebar left">
        {switcher}
        <TypePicker />
        <Panel title="Electrophysiology" right={<StatusBadge status="mathematical" note="Compartmental cable model with Hodgkin–Huxley channels, solved on this morphology (see Models guide)." />}>
          <Segmented<'anat' | 'volt'>
            small
            options={[
              { id: 'anat', label: 'Anatomy colours' },
              { id: 'volt', label: 'Membrane voltage' },
            ]}
            value={voltage ? 'volt' : 'anat'}
            onChange={(v) => setVoltage(v === 'volt')}
          />
          <div className="btn-row">
            <Btn onClick={fire}>
              1-ms pulse <span className="mono">{(ctl.threshold * mult).toFixed(2)} nA</span>
            </Btn>
          </div>
          <Slider label="Pulse amplitude" value={mult} min={0.5} max={4} step={0.05} unit="× threshold" onChange={setMult} hint={`Threshold for a 1-ms pulse ${sensory ? 'at the receptor ending' : 'at the soma'}: ${ctl.threshold.toFixed(2)} nA (computed for this cell)`} />
          <Slider label={`Sustained current ${sensory ? '(receptor ending)' : '(soma)'}`} value={hold} min={0} max={Math.max(1, ctl.threshold * 1.2)} step={0.01} unit="nA" onChange={(v) => { setHold(v); if (v > 0) showVolt(); }} hint="A steady current makes the cell fire repetitively; the rate grows with the current (f–I curve)." />
          {ctl.hasDendrites ? (
            <Slider
              label="Synaptic barrage (100 synapses, 80 % excitatory)"
              value={barrage}
              min={0}
              max={60}
              step={1}
              unit="Hz each"
              onChange={(v) => {
                setBarrage(v);
                if (v > 0) {
                  showVolt();
                  if (speed < 5) setSpeed(10);
                }
              }}
            />
          ) : (
            <p className="note">This cell has no dendrites: its input is the peripheral receptor ending.</p>
          )}
          <Segmented<ClickMode>
            small
            options={[
              { id: 'inspect', label: 'Click: inspect part' },
              { id: 'synapse', label: 'Click: add synapse' },
            ]}
            value={clickMode}
            onChange={(v) => {
              setClickMode(v);
              if (v === 'synapse') setVoltage(true);
            }}
          />
          {clickMode === 'synapse' && (
            <>
              <Slider label="Synaptic weight" value={synW} min={0.2} max={10} step={0.1} unit="nS" onChange={setSynW} />
              <Toggle label="Inhibitory (GABA-A-like, E = −75 mV)" value={synInh} onChange={setSynInh} />
              <div className="btn-row">
                <Btn onClick={() => ctl.fireManual()}>Fire my synapses together</Btn>
                <Btn onClick={() => ctl.clearManual()}>Clear</Btn>
              </div>
              <p className="note">Click dendrites (or the soma) to place synapses; each fires once when placed. Distant inputs shrink on the way to the soma; several together can reach threshold.</p>
            </>
          )}
          <SimControls
            running={running}
            onToggle={() => setRunning(!running)}
            onReset={() => setResetN((n) => n + 1)}
            onStep={() => ctl.advance(0.1)}
            speed={speed}
            onSpeed={setSpeed}
            speedRange={[0.05, 40]}
            speedUnit="ms/s"
            time={c.t}
          />
          <p className="note">{c.N} compartments · dt = 0.025 ms · 18.5 °C. Slow the playback (≈0.2 ms/s) to watch a spike start at the axon initial segment and jump between nodes of Ranvier.</p>
        </Panel>
        <WhatIfPanel ctl={ctl} onFollow={follow} />
        <PartsPanel />
        <Panel title="Display" collapsible>
          <Toggle label="Dendritic spines" value={showSpines} onChange={setShowSpines} />
          <Toggle label="Neighbouring cells (tissue context)" value={showContext} onChange={setShowContext} />
          <Toggle label="Recording-site labels" value={labels} onChange={setLabels} />
          <p className="note">Grid squares are 100 µm. Nodes of Ranvier and spines are enlarged so they can be seen.</p>
        </Panel>
      </aside>
      <div className={`stage split ${tall ? 'tall' : ''}`}>
        <div className="viewport">
          <Canvas camera={{ fov: 40, near: 0.1, far: 600 }} dpr={[1, 2]}>
            <Snap />
            <NeuronScene
              showContext={showContext}
              showSpines={showSpines}
              sim={simRef}
              voltage={voltage}
              labels={labels}
              clickMode={clickMode}
              onAddSynapse={(comp) => ctl.addSynapse(comp, synW, synInh)}
              look={look}
              follow={followN}
              onFollowDone={followDone}
            />
          </Canvas>
          <div className="stage-top">
            {diveFrom && (
              <div className="breadcrumb">
                <button onClick={() => returnToBrain()} title="Fly back out through the tissue to the brain">
                  Brain atlas
                </button>
                ›<span>{regionById(diveFrom)?.name}</span>›<b>{neuronType(type).name}</b>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginLeft: 'auto' }}>
              <LookToggle />
              <Btn onClick={follow} disabled={following} title="Slow time down, fire the neuron and ride along with the action potential to the axon terminal">
                <Route {...ICON} />
                Follow the spike
              </Btn>
              <Btn className="fire" onClick={fire} title="1-ms current pulse at 1.5× threshold into the compartmental model">
                <FireIcon />
                Fire neuron
              </Btn>
              <ExpandBtn tall={tall} onToggle={() => setTall(!tall)} />
            </div>
          </div>
          <NeuronHoverTip />
          <FollowCaption />
          <div className="stage-badges">
            <StatusBadge status="simplified" note="Morphologies are generated (stochastic branching, Rall's 3/2 rule), not reconstructed from a specific cell." />
            {look === 'glass' && (
              <StatusBadge status="illustrative" note="Glass look: translucent membranes, the red nucleus and the background are a rendering style. The warm light on the membrane is the model's own depolarisation, so a spike is seen travelling along the cell." />
            )}
            {voltage && <StatusBadge status="mathematical" note="Colours are the membrane potential of each compartment, computed by the cable model on this morphology." />}
            {voltage ? (
              <span className="hint">
                <span style={{ color: '#1a1f8c' }}>■</span> −85 <span style={{ color: '#0d3a4d' }}>■</span> −65 rest <span style={{ color: '#1ac0e6' }}>■</span> −45 <span style={{ color: '#b3ffe6' }}>■</span> −10{' '}
                <span style={{ color: '#ffeb8c' }}>■</span> +35 mV · hover for live values
              </span>
            ) : (
              <span className="hint">Click any part of the neuron to learn what it does</span>
            )}
          </div>
        </div>
        <div className="charts">
          <div className="chart-card span2">
            <div className="chart-title">
              Membrane potential at the recording sites <em>mV · last {win} ms</em>
            </div>
            <Plot frame={tracesFrame} xLabel="time (ms)" yLabel="V (mV)" height={170} />
          </div>
          <div className="chart-card span2">
            <div className="chart-title">
              Voltage along the cell <em>every compartment · ← {sensory ? 'peripheral branch' : 'dendrites'} | soma | {sensory ? 'central branch' : 'axon'} →</em>
            </div>
            <Plot frame={spaceFrame} xLabel="path distance from soma (µm)" yLabel="V (mV)" height={150} />
          </div>
        </div>
      </div>
      <aside className="sidebar right">
        <InfoPanel />
      </aside>
    </div>
  );
}

const EXPERIMENTS: { id: string; label: string; cond: Conditions; text: string }[] = [
  { id: 'healthy', label: 'Healthy', cond: { naBlock: 0, demyelinated: false, temperature: 18.5 }, text: 'Baseline membrane: Hodgkin–Huxley channels at 18.5 °C.' },
  {
    id: 'lidocaine',
    label: 'Local anaesthetic',
    cond: { naBlock: 0.7, demyelinated: false, temperature: 18.5 },
    text: 'A lidocaine-like drug blocks 70 % of the voltage-gated Na⁺ channels. This is how dental anaesthetics stop pain signals: the threshold rises, and the same pulse may no longer start a spike.',
  },
  {
    id: 'ttx',
    label: 'Pufferfish toxin',
    cond: { naBlock: 0.95, demyelinated: false, temperature: 18.5 },
    text: 'Tetrodotoxin (TTX) blocks almost all Na⁺ channels: no action potential can start or travel.',
  },
  {
    id: 'demyelination',
    label: 'Demyelination',
    cond: { naBlock: 0, demyelinated: true, temperature: 18.5 },
    text: 'The myelin is stripped from every internode, as in multiple sclerosis. The bare membrane leaks current and has no Na⁺ channels, so the spike slows down or fails between nodes.',
  },
  {
    id: 'cold',
    label: 'Cooled to 8 °C',
    cond: { naBlock: 0, demyelinated: false, temperature: 8 },
    text: 'Channel gating slows about threefold per 10 °C, so spikes broaden and conduction slows. This is one reason cold skin feels numb.',
  },
];

function WhatIfPanel({ ctl, onFollow }: { ctl: NeuronSimController; onFollow: () => void }) {
  const [id, setId] = useState('healthy');
  const [, force] = useState(0);
  const exp = EXPERIMENTS.find((e) => e.id === id)!;
  useEffect(() => {
    ctl.setConditions(exp.cond);
    force((n) => n + 1);
  }, [ctl, exp]);
  const hasMyelin = useMemo(() => {
    for (let i = 0; i < ctl.cable.N; i++) if (ctl.cable.kindOf(i) === 'internode') return true;
    return false;
  }, [ctl]);
  const thr = ctl.thresholdNow;
  return (
    <Panel title="What if…" right={<StatusBadge status="mathematical" note="Each experiment changes parameters of the compartmental model itself, so every chart and the 3D colours respond." />}>
      <div className="btn-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        {EXPERIMENTS.map((e) => (
          <Btn key={e.id} className={id === e.id ? 'primary' : ''} onClick={() => setId(e.id)}>
            {e.label}
          </Btn>
        ))}
      </div>
      <p className="note">{exp.text}</p>
      {exp.id === 'demyelination' && !hasMyelin && <p className="note">This cell type has no myelinated axon in the model, so nothing changes. Try the motor neuron or the pyramidal cell.</p>}
      {exp.id !== 'healthy' && (
        <p className="note mono">
          {thr >= 400 ? 'No spike even at 400 nA' : `Threshold now ${thr.toFixed(2)} nA`} · healthy {ctl.threshold.toFixed(2)} nA
        </p>
      )}
      {exp.id !== 'healthy' && (
        <div className="btn-row">
          <Btn onClick={onFollow}>
            <Route {...ICON} />
            Follow a spike through it
          </Btn>
        </div>
      )}
    </Panel>
  );
}

function FollowCaption() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let last: string | null = null;
    let hideAt = 0;
    const loop = () => {
      const el = ref.current;
      const t = followInfo.current;
      if (el) {
        if (t !== last) {
          last = t;
          if (t) el.textContent = t;
          hideAt = t && !t.startsWith('Following') ? performance.now() + 5000 : 0;
        }
        const show = !!t && (!hideAt || performance.now() < hideAt);
        el.style.opacity = show ? '1' : '0';
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div ref={ref} className="follow-caption" aria-live="polite" />;
}

function NeuronHoverTip() {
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
      const p = neuronHover.current;
      if (el) {
        el.style.display = p ? 'block' : 'none';
        if (p) {
          el.textContent = neuronProbe.current ?? PARTS[p as keyof typeof PARTS]?.name ?? p;
          el.style.transform = `translate(${pos.x + 14}px, ${pos.y + 14}px)`;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', mv);
      neuronHover.current = null;
    };
  }, []);
  return <div ref={ref} className="hover-tip" style={{ whiteSpace: 'pre-line' }} />;
}

function TypePicker() {
  const type = useApp((s) => s.neuronType);
  const setType = useApp((s) => s.setNeuronType);
  return (
    <Panel title="Neuron types">
      <div className="type-cards">
        {NEURON_TYPES.map((n) => (
          <button key={n.id} className={`type-card ${type === n.id ? 'on' : ''}`} onClick={() => setType(n.id)}>
            <b>{n.name}</b>
            <span>{n.short}</span>
            <div className="tags">
              <span className={`tag ${n.sign === 'excitatory' ? 'exc' : 'inh'}`}>{n.sign}</span>
              <span className="tag">{n.transmitter.split(' ')[0]}</span>
            </div>
          </button>
        ))}
      </div>
    </Panel>
  );
}

function PartsPanel() {
  const type = useApp((s) => s.neuronType);
  const part = useApp((s) => s.neuronPart);
  const setPart = useApp((s) => s.setNeuronPart);
  const parts = useMemo(() => partsOf(buildMorphology(type, 3)), [type]);
  return (
    <Panel title="Components" right={<span className="count">{parts.length}</span>}>
      <div className="parts-list">
        {parts.map((p) => (
          <button
            key={p}
            className={`sitem ${part === p ? 'on' : ''}`}
            onClick={() => setPart(part === p ? null : p)}
            onMouseEnter={() => (neuronHover.current = p)}
            onMouseLeave={() => (neuronHover.current = null)}
          >
            <i style={{ background: PARTS[p].color }} />
            {PARTS[p].name}
          </button>
        ))}
      </div>
      {type === 'sensory' && (
        <p className="note">
          Pseudounipolar sensory neurons have <b>no dendrites</b>: the peripheral receptive endings are the input zone, and signals pass the T-junction without
          entering the soma.
        </p>
      )}
    </Panel>
  );
}

function InfoPanel() {
  const type = useApp((s) => s.neuronType);
  const part = useApp((s) => s.neuronPart);
  const setPart = useApp((s) => s.setNeuronPart);
  const setModule = useApp((s) => s.setModule);
  const n = neuronType(type);
  if (part) {
    const p = PARTS[part];
    return (
      <Panel
        title={
          <>
            <i className="dot" style={{ background: p.color }} />
            {p.name}
          </>
        }
        right={
          <button className="x" onClick={() => setPart(null)} aria-label="Close">
            <CloseIcon />
          </button>
        }
      >
        <div className="region-meta">
          <span className="chip">{n.name}</span>
          <StatusBadge status="established" />
        </div>
        <p className="lead">{p.summary}</p>
        <ul className="facts">
          {p.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
        {p.numbers && (
          <table className="kv">
            <tbody>
              {p.numbers.map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(part === 'axon' || part === 'nodes' || part === 'myelin' || part === 'ais') && (
          <Btn primary onClick={() => setModule('signal')}>
            Simulate conduction → Action Potential lab
          </Btn>
        )}
        {(part === 'boutons' || part === 'spines' || part === 'terminals') && (
          <Btn primary onClick={() => setModule('synapse')}>
            Simulate transmission → Synapse lab
          </Btn>
        )}
      </Panel>
    );
  }
  return (
    <Panel title={n.name}>
      <div className="region-meta">
        <span className={`ei ${n.sign}`}>{n.sign === 'excitatory' ? '+ excitatory' : '− inhibitory'}</span>
        <span className="chip">{n.transmitter}</span>
      </div>
      <p className="lead">{n.summary}</p>
      <h4>Where</h4>
      <p>{n.location}</p>
      <h4>Distinctive features</h4>
      <ul className="facts">
        {n.features.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <h4>Numbers</h4>
      <table className="kv">
        <tbody>
          {n.table.map(([k, v]) => (
            <tr key={k}>
              <td>{k}</td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">{n.scaleNote}</p>
    </Panel>
  );
}
