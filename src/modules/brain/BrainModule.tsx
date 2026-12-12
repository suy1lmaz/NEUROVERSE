import { Canvas } from '@react-three/fiber';
import { Snap } from '../../ui/Snap';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LAYER_LABELS, REGIONS, highlightSet, regionById } from '../../data/anatomy';
import { FUNCTIONAL_AREAS, areaById } from '../../data/functionalAreas';
import type * as THREE from 'three';
import { loadAtlasOverrides } from '../../geometry/brain/atlasOverrides';
import { PATHWAYS } from '../../geometry/brain/subcortical';
import { BrainGeometry, loadBrainGeometry } from '../../geometry/brain/loadBrain';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { BrainLayers, NeuronTypeId, SliceMode, useApp } from '../../state/appStore';
import { Btn, CloseIcon, ICON, Panel, Segmented, Slider, StatusBadge, Toggle } from '../../ui/controls';
import { HoverTip as SceneHoverTip } from '../activity/sceneKit';
import { TissueField, TissuePhase, tissueHover } from './tissue/TissueField';
import { BrainScene, LabelAnchor, RenderStyle, hoverLabel, labelAnchors, useBrainItems } from './BrainScene';

export function BrainModule() {
  const [geo, setGeo] = useState<BrainGeometry | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [style, setStyle] = useState<RenderStyle>('anatomical');
  const diving = useApp((s) => s.diving);
  const tissue = useApp((s) => s.tissue);
  const leaving = useApp((s) => s.leavingTissue);
  const atSurface = useApp((s) => s.atSurface);
  const fieldCtx = diving ?? tissue;
  const phase: TissuePhase = diving ? 'entering' : leaving ? 'leaving' : 'inside';
  // picking another structure while in the tissue flies back out first
  const selectedRegion = useApp((s) => s.selectedRegion);
  const lastSel = useRef(selectedRegion);
  useEffect(() => {
    if (selectedRegion !== lastSel.current && useApp.getState().tissue) useApp.getState().exitTissue();
    lastSel.current = selectedRegion;
  }, [selectedRegion]);
  // fetch the Neuron lab while diving, so opening it from the tissue does not stall
  useEffect(() => {
    if (diving) import('../neuron/NeuronModule');
  }, [diving]);
  const proceduralItems = useBrainItems(geo);
  const [overrides, setOverrides] = useState<Map<string, THREE.BufferGeometry>>(new Map());
  useEffect(() => {
    loadAtlasOverrides().then(setOverrides);
  }, []);
  const items = useMemo(
    () => proceduralItems.map((it) => (overrides.has(it.key) ? { ...it, geometry: overrides.get(it.key)! } : it)),
    [proceduralItems, overrides],
  );
  const anchors = useMemo(() => labelAnchors(items, geo), [items, geo]);

  useEffect(() => {
    let alive = true;
    loadBrainGeometry((p) => alive && setProgress(p))
      .then((g) => alive && setGeo(g))
      .catch((e) => alive && setError(String(e?.message ?? e)));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="module brain-module">
      <aside className="sidebar left">
        <StructureList />
        <FunctionalPanel />
        <LayerPanel />
        <ViewPanel style={style} setStyle={setStyle} />
      </aside>
      <div className="stage">
        {geo ? (
          <>
            <Canvas camera={{ fov: 38, near: 0.05, far: 200 }} dpr={[1, 2]} gl={{ antialias: true }} frameloop={tissue && !leaving ? 'never' : 'always'}>
              <Snap />
              <BrainScene items={items} anchors={anchors} style={style} brain={geo} />
            </Canvas>
            <BrainLabels anchors={anchors} />
          </>
        ) : (
          <div className="loading">
            {error ? (
              <p className="err">Could not build the brain mesh: {error}</p>
            ) : (
              <>
                <div className="loading-title">Sculpting cortex</div>
                <div className="bar">
                  <i style={{ width: `${Math.max(8, progress * 100)}%` }} />
                </div>
                <p>Meshing signed-distance hemispheres with Surface Nets in parallel workers…</p>
              </>
            )}
          </div>
        )}
        <HoverTip />
        <div className="stage-badges">
          <StatusBadge
            status="illustrative"
            note="Geometry is procedurally sculpted from approximate MNI-152 landmarks (major sulci, lobes, deep nuclei). Tertiary folding is generated. Anatomical descriptions are established neuroscience."
          />
          <span className="hint">Drag to rotate · right-drag to pan · scroll to zoom · click a structure</span>
        </div>
        {atSurface && !diving && !tissue && (
          <div className="surface-hint">
            <ZoomIn {...ICON} />
            Keep scrolling to enter the tissue
          </div>
        )}
        {fieldCtx && <TissueLayer ctx={fieldCtx} phase={phase} />}
      </div>
      <aside className="sidebar right">
        <RegionInfo />
      </aside>
    </div>
  );
}

/** The living-tissue view, cross-dissolved over the atlas while the camera dives in. */
function TissueLayer({ ctx, phase }: { ctx: { region: string; type: NeuronTypeId }; phase: TissuePhase }) {
  const region = regionById(ctx.region);
  const exitTissue = useApp((s) => s.exitTissue);
  const diveInto = useApp((s) => s.diveInto);
  const label = region?.dive?.label ?? 'Neurons';
  return (
    <div id="tissue-layer" className={`tissue-layer ${phase}`}>
      <Canvas camera={{ fov: 42, near: 0.1, far: 1200 }} dpr={[1, 2]} gl={{ antialias: true }}>
        <Snap />
        <TissueField region={ctx.region} type={ctx.type} phase={phase} onPick={(t) => diveInto(ctx.region, t)} onZoomOut={exitTissue} />
      </Canvas>
      <div className="stage-top">
        <div className="breadcrumb">
          <button onClick={exitTissue}>Brain atlas</button>›<span>{region?.name}</span>›<b>{label}</b>
        </div>
        <div className="push-right btn-row" style={{ flexWrap: 'nowrap' }}>
          <Btn onClick={exitTissue} title="Fly back out to the whole brain">
            <ZoomOut {...ICON} />
            Back to the brain
          </Btn>
          <Btn primary onClick={() => diveInto(ctx.region, ctx.type)} title="Open the compartmental model of this cell type">
            Study one neuron
          </Btn>
        </div>
      </div>
      <SceneHoverTip source={tissueHover} />
      <div className="stage-badges">
        <StatusBadge
          status="illustrative"
          note="Cell shapes, translucency, colours and the glow of the nuclei are a stylised rendering, like a fluorescence or SEM illustration; cell density is far lower than real cortex (~50 000–100 000 neurons per mm³). 1 scene unit ≈ 10 µm."
        />
        <StatusBadge
          status="simplified"
          note="Every flash and travelling pulse comes from a small leaky integrate-and-fire network (each cell drives its 4 nearest neighbours, delay ∝ distance), run about 200× slower than real time so the pulses can be followed."
        />
        <span className="hint">Drag to look around · scroll out to return to the brain · click a cell to study it</span>
      </div>
    </div>
  );
}

/** DOM labels; positions are written each frame by LabelProjector inside the canvas. */
function BrainLabels({ anchors }: { anchors: LabelAnchor[] }) {
  const layers = useApp((s) => s.layers);
  const selected = useApp((s) => s.selectedRegion);
  const hovered = useApp((s) => s.hoveredRegion);
  const isolate = useApp((s) => s.isolate);
  const cortexOpacity = useApp((s) => s.cortexOpacity);
  const sliceMode = useApp((s) => s.sliceMode);
  const functional = useApp((s) => s.functionalMode);
  const selectedArea = useApp((s) => s.selectedArea);
  const set = highlightSet(selected);
  const selRegion = regionById(selected);
  const hemiSel = selected?.startsWith('hemisphere');
  const ghosted = !layers.cortex || cortexOpacity < 0.7 || isolate || sliceMode !== 'none' || (!!selRegion && selRegion.layer !== 'cortex' && !hemiSel);
  return (
    <div id="brain-label-layer" className="label-layer">
      {anchors.map((a) => {
        if (a.areaId) {
          if (!functional || !layers.cortex || (!layers.labels && selectedArea !== a.areaId)) return null;
          const ar = areaById(a.areaId)!;
          const hi = selectedArea === a.areaId;
          if (selectedArea && !hi) return null;
          return (
            <div key={a.key} data-k={a.key} className={`brain-label area ${hi ? 'hi' : ''}`}>
              <i style={{ background: ar.color }} />
              {ar.id === ar.name ? ar.name : `${ar.id}`}
              <em>{ar.ba}</em>
            </div>
          );
        }
        if (functional && a.layer === 'cortex') return null;
        const hi = set.has(a.regionId) || (hemiSel && a.layer === 'cortex' && selected!.endsWith(a.side ?? '-'));
        const deep = a.layer !== 'cortex' && a.layer !== 'hindbrain';
        const visible =
          (layers.labels && layers[a.layer] && (!isolate || !selected || hi) && (!deep || ghosted)) || hi || hovered === a.regionId;
        if (!visible) return null;
        const r = regionById(a.regionId)!;
        return (
          <div key={a.key} data-k={a.key} className={`brain-label ${hi ? 'hi' : ''} ${hovered === a.regionId ? 'hover' : ''}`}>
            <i style={{ background: r.color }} />
            {r.name}
          </div>
        );
      })}
    </div>
  );
}

function HoverTip() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const pos = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      pos.x = e.clientX;
      pos.y = e.clientY;
    };
    window.addEventListener('pointermove', onMove);
    const loop = () => {
      const el = ref.current;
      if (el) {
        const t = hoverLabel.current;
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
      window.removeEventListener('pointermove', onMove);
      hoverLabel.current = null;
    };
  }, []);
  return <div ref={ref} className="hover-tip" />;
}

function StructureList() {
  const selected = useApp((s) => s.selectedRegion);
  const select = useApp((s) => s.selectRegion);
  const hover = useApp((s) => s.hoverRegion);
  const groups = Array.from(new Set(REGIONS.map((r) => r.group)));
  return (
    <Panel title="Structures" right={<span className="count">{REGIONS.length}</span>}>
      <div className="structure-list">
        {groups.map((g) => (
          <div key={g} className="sgroup">
            <div className="sgroup-title">{g}</div>
            {REGIONS.filter((r) => r.group === g).map((r) => (
              <button
                key={r.id}
                className={`sitem ${selected === r.id ? 'on' : ''}`}
                onClick={() => select(selected === r.id ? null : r.id)}
                onMouseEnter={() => hover(r.id)}
                onMouseLeave={() => hover(null)}
              >
                <i style={{ background: r.color }} />
                {r.name}
              </button>
            ))}
          </div>
        ))}
      </div>
    </Panel>
  );
}

function FunctionalPanel() {
  const on = useApp((s) => s.functionalMode);
  const setOn = useApp((s) => s.setFunctionalMode);
  const sel = useApp((s) => s.selectedArea);
  const select = useApp((s) => s.selectArea);
  return (
    <Panel title="Functional cortical map" right={<span className="count">{FUNCTIONAL_AREAS.length} areas</span>}>
      <Toggle label="Colour cortex by functional area" value={on} onChange={setOn} hint="Brodmann-style areas: primary motor, sensory, visual, auditory, language areas…" />
      {on && (
        <div className="structure-list">
          {FUNCTIONAL_AREAS.map((a) => (
            <button key={a.id} className={`sitem ${sel === a.id ? 'on' : ''}`} onClick={() => select(sel === a.id ? null : a.id)}>
              <i style={{ background: a.color }} />
              {a.name}
              <em style={{ marginLeft: 'auto', fontSize: 10.5 }}>{a.ba}</em>
            </button>
          ))}
        </div>
      )}
    </Panel>
  );
}

function LayerPanel() {
  const layers = useApp((s) => s.layers);
  const toggle = useApp((s) => s.toggleLayer);
  const setOpacity = useApp((s) => s.setCortexOpacity);
  return (
    <Panel title="Anatomical layers" collapsible>
      <div className="toggles">
        {(Object.keys(LAYER_LABELS) as (keyof BrainLayers)[]).map((k) => (
          <Toggle
            key={k}
            label={LAYER_LABELS[k]}
            value={layers[k]}
            onChange={() => {
              toggle(k);
              // tracts run inside the hemispheres: make the cortex glassy so they are visible
              if (k === 'pathways' && !layers.pathways && useApp.getState().cortexOpacity > 0.3) setOpacity(0.18);
            }}
          />
        ))}
      </div>
      {layers.pathways && (
        <div className="legend-list">
          {PATHWAYS.map((p) => (
            <div key={p.id} title={p.description}>
              <i style={{ background: p.color }} /> {p.name}
            </div>
          ))}
          <StatusBadge status="illustrative" note="Tract trajectories are schematic; moving pulses illustrate direction of signal flow, not real conduction timing." />
        </div>
      )}
    </Panel>
  );
}

function ViewPanel({ style, setStyle }: { style: RenderStyle; setStyle: (s: RenderStyle) => void }) {
  const s = useApp();
  return (
    <Panel title="View" collapsible>
      <div className="btn-grid">
        {[
          ['home', 'Oblique'],
          ['left', 'Left'],
          ['right', 'Right'],
          ['anterior', 'Front'],
          ['posterior', 'Back'],
          ['superior', 'Top'],
          ['inferior', 'Base'],
        ].map(([id, label]) => (
          <Btn key={id} onClick={() => s.setCameraPreset(id)}>
            {label}
          </Btn>
        ))}
      </div>
      <div className="field-label">Section plane</div>
      <Segmented<SliceMode>
        small
        options={[
          { id: 'none', label: 'Off' },
          { id: 'sagittal', label: 'Sagittal', title: 'Divides left / right' },
          { id: 'coronal', label: 'Coronal', title: 'Divides front / back' },
          { id: 'axial', label: 'Axial', title: 'Divides top / bottom (horizontal)' },
        ]}
        value={s.sliceMode}
        onChange={s.setSlice}
      />
      {s.sliceMode !== 'none' && (
        <Slider
          label="Section position"
          value={s.slicePos}
          min={-1}
          max={1}
          onChange={s.setSlicePos}
          format={(v) => {
            const cm = s.sliceMode === 'sagittal' ? v * 7.5 : s.sliceMode === 'coronal' ? -1.6 + v * 9.5 : 1.6 + v * 6.4;
            const axis = s.sliceMode === 'sagittal' ? 'x' : s.sliceMode === 'coronal' ? 'y' : 'z';
            return `MNI ${axis} ≈ ${(cm * 10).toFixed(0)} mm`;
          }}
        />
      )}
      <Slider label="Cortex opacity" value={s.cortexOpacity} min={0.05} max={1} onChange={s.setCortexOpacity} format={(v) => `${Math.round(v * 100)} %`} />
      <div className="field-label">Rendering</div>
      <Segmented<RenderStyle>
        small
        options={[
          { id: 'anatomical', label: 'Tissue' },
          { id: 'scientific', label: 'Colour-coded' },
        ]}
        value={style}
        onChange={setStyle}
      />
      <Toggle label="Isolate selection" value={s.isolate} onChange={s.setIsolate} hint="Hide everything except the selected structure" />
    </Panel>
  );
}

function RegionInfo() {
  const selected = useApp((s) => s.selectedRegion);
  const select = useApp((s) => s.selectRegion);
  const startDive = useApp((s) => s.startDive);
  const isolate = useApp((s) => s.isolate);
  const setIsolate = useApp((s) => s.setIsolate);
  const r = regionById(selected);
  const selectedArea = useApp((s) => s.selectedArea);
  const selectArea = useApp((s) => s.selectArea);
  const area = areaById(selectedArea);
  if (area)
    return (
      <Panel
        title={
          <>
            <i className="dot" style={{ background: area.color }} />
            {area.name}
          </>
        }
        right={
          <button className="x" onClick={() => selectArea(null)} title="Clear selection" aria-label="Clear selection">
            <CloseIcon />
          </button>
        }
      >
        <div className="region-meta">
          <span className="chip">{area.ba}</span>
          {area.lateralized && <span className="chip">usually {area.lateralized}-lateralised</span>}
          <StatusBadge status="established" note="Function summaries are textbook neuroscience; the drawn borders are approximate." />
        </div>
        <p className="lead">{area.function}</p>
        <ul className="facts">
          {area.details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
        <p className="note">
          Borders are drawn from sulcal landmarks of this model brain. In real brains areal boundaries vary between individuals and are defined by
          cytoarchitecture, connectivity and function — not by sulci alone.
        </p>
        <Btn primary onClick={() => useApp.getState().startDive(area.id === 'V1' || area.id === 'V2' ? 'occipital' : 'frontal', 'pyramidal')}>
          Dive into tissue → cortical pyramidal neurons
        </Btn>
      </Panel>
    );
  if (!r)
    return (
      <Panel title="Brain atlas">
        <p className="lead">
          Explore the human brain from whole-organ anatomy down to single neurons. Select any structure in the 3D view or the list to see its anatomy, functions and
          connections.
        </p>
        <ul className="tips">
          <li>
            <b>Section planes</b> cut the brain in standard sagittal, coronal and axial orientations.
          </li>
          <li>
            <b>Deep structures</b> (thalamus, hippocampus…) automatically ghost the cortex when selected.
          </li>
          <li>
            <b>Dive into tissue</b> from a selected region to see its characteristic neurons.
          </li>
          <li>
            Enable <b>Fibre pathways</b> to see major tracts with animated signal direction.
          </li>
        </ul>
        <div className="note">
          <StatusBadge status="illustrative" /> The 3D geometry is procedurally sculpted (see the Models guide). No atlas meshes are bundled; drop glTF meshes in MNI
          space into <code>public/models/brain/</code> with a <code>manifest.json</code> to replace any structure (see README).
        </div>
      </Panel>
    );
  return (
    <Panel
      title={
        <>
          <i className="dot" style={{ background: r.color }} />
          {r.name}
        </>
      }
      right={
        <button className="x" onClick={() => select(null)} title="Clear selection" aria-label="Clear selection">
          <CloseIcon />
        </button>
      }
    >
      <div className="region-meta">
        <span className="chip">{r.group}</span>
        <StatusBadge status="established" note="Descriptions summarise textbook neuroanatomy." />
      </div>
      <p className="lead">{r.summary}</p>
      <h4>Functions</h4>
      <ul className="facts">
        {r.functions.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <h4>Connections</h4>
      <div className="conn-list">
        {r.connections.map((c, i) => {
          const t = regionById(c.target);
          return (
            <button key={i} className="conn" onClick={() => select(c.target)}>
              <i style={{ background: t?.color }} />
              <b>{t?.name ?? c.target}</b>
              {c.via && <em> via {c.via}</em>}
              <span>{c.note}</span>
            </button>
          );
        })}
      </div>
      <h4>Cellular composition</h4>
      <p>{r.cellTypes}</p>
      <h4>Clinical relevance</h4>
      <p>{r.clinical}</p>
      <div className="actions">
        <Toggle label="Isolate" value={isolate} onChange={setIsolate} />
        {r.dive && (
          <Btn primary onClick={() => startDive(r.id, r.dive!.type)} title={`Zoom into ${r.name} tissue`}>
            Dive into tissue → {r.dive.label}
          </Btn>
        )}
      </div>
    </Panel>
  );
}
