import { OrbitControls } from '@react-three/drei';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { highlightSet, regionById } from '../../data/anatomy';
import type { BrainGeometry } from '../../geometry/brain/loadBrain';
import { makeBrainHull } from '../../geometry/brain/brainHull';
import { PATHWAYS, buildSubcortical, pathwayGeometry } from '../../geometry/brain/subcortical';
import {
  arteries,
  cranialNerves,
  olfactorySystem,
  opticSystem,
  pineal,
  pituitary,
  redNucleus,
  spinalCord,
  subthalamic,
  veins,
  ventricles,
} from '../../geometry/brain/extraStructures';
import { FUNCTIONAL_AREAS } from '../../data/functionalAreas';
import { paintCortex } from '../../geometry/brain/loadBrain';
import { BrainLayers, useApp } from '../../state/appStore';
import { pulseMaterial, tissueMaterial, TissueMaterial } from './materials';

export type RenderStyle = 'scientific' | 'anatomical';

export interface SceneItem {
  key: string;
  regionId: string;
  side?: 'left' | 'right';
  label: string;
  layer: keyof BrainLayers;
  geometry: THREE.BufferGeometry;
  color: string;
  tissue: string;
  anchor: THREE.Vector3;
}

const BRAIN_CENTER = new THREE.Vector3(0, 1.2, -1.6);
const CORTEX_TISSUE = '#c9a9a6';

function buildItems(g: BrainGeometry): SceneItem[] {
  const items: SceneItem[] = [];
  const lobeNames: Record<string, string> = {
    prefrontal: 'Prefrontal cortex',
    frontal: 'Frontal lobe (motor / premotor)',
    parietal: 'Parietal lobe',
    temporal: 'Temporal lobe',
    occipital: 'Occipital lobe',
  };
  for (const [key, geo] of g.lobes) {
    const [side, lobe] = key.split(':') as ['left' | 'right', string];
    const r = regionById(lobe)!;
    items.push({
      key,
      regionId: lobe,
      side,
      label: `${lobeNames[lobe]} — ${side}`,
      layer: 'cortex',
      geometry: geo,
      color: r.color,
      tissue: CORTEX_TISSUE,
      anchor: g.lobeCentroids.get(key)!.clone(),
    });
  }
  const anchorOf = (geo: THREE.BufferGeometry, rightOnly = true) => {
    geo.computeBoundingBox();
    const b = geo.boundingBox!;
    const c = new THREE.Vector3();
    b.getCenter(c);
    if (rightOnly && b.max.x > 0.5 && b.min.x < -0.5) c.x = (b.max.x * 0.6 + 0) * 0.9; // pick the right-hand member of a bilateral pair
    return c;
  };
  items.push({
    key: 'cerebellum',
    regionId: 'cerebellum',
    label: 'Cerebellum',
    layer: 'hindbrain',
    geometry: g.cerebellum,
    color: regionById('cerebellum')!.color,
    tissue: '#c4a19c',
    anchor: new THREE.Vector3(3.0, -3.2, -7.0),
  });
  const s = buildSubcortical();
  const add = (key: string, regionId: string, label: string, layer: keyof BrainLayers, geo: THREE.BufferGeometry, tissue: string, anchor?: THREE.Vector3) =>
    items.push({ key, regionId, label, layer, geometry: geo, color: regionById(regionId)!.color, tissue, anchor: anchor ?? anchorOf(geo) });
  add('brainstem', 'brainstem', 'Brainstem (midbrain · pons · medulla)', 'hindbrain', s.brainstem, '#d8c0b4', new THREE.Vector3(0.4, -3.0, -2.2));
  add('thalamus', 'thalamus', 'Thalamus', 'subcortical', s.thalamus, '#b99a97', new THREE.Vector3(1.05, 0.75, -1.7));
  add('hypothalamus', 'hypothalamus', 'Hypothalamus', 'subcortical', s.hypothalamus, '#c7a29a', new THREE.Vector3(0, -1.0, -0.4));
  add('hippocampus', 'hippocampus', 'Hippocampus', 'limbic', s.hippocampus, '#c4a19c', new THREE.Vector3(2.85, -1.4, -2.5));
  add('amygdala', 'amygdala', 'Amygdala', 'limbic', s.amygdala, '#bf958f', new THREE.Vector3(2.25, -1.75, -0.05));
  add('caudate', 'basalGanglia', 'Caudate nucleus (basal ganglia)', 'subcortical', s.basalGanglia.caudate, '#b5958f', new THREE.Vector3(1.45, 1.75, 1.0));
  add('putamen', 'basalGanglia', 'Putamen (basal ganglia)', 'subcortical', s.basalGanglia.putamen, '#b08c87', new THREE.Vector3(2.55, 0.35, 0.15));
  add('pallidus', 'basalGanglia', 'Globus pallidus (basal ganglia)', 'subcortical', s.basalGanglia.pallidus, '#cdb8b2', new THREE.Vector3(1.9, 0.05, -0.25));
  add('nigra', 'basalGanglia', 'Substantia nigra (basal ganglia)', 'subcortical', s.basalGanglia.nigra, '#3a2a2a', new THREE.Vector3(0.85, -0.95, -1.75));
  add('corpusCallosum', 'corpusCallosum', 'Corpus callosum', 'whiteMatter', s.corpusCallosum, '#ece6dc', new THREE.Vector3(0, 2.4, 0.5));
  const x = extraGeometry();
  add('ventricles', 'ventricles', 'Ventricular system (CSF)', 'ventricles', x.ventricles, '#8fd8f5', new THREE.Vector3(1.1, 2.0, 0.3));
  add('spinalCord', 'spinalCord', 'Spinal cord', 'hindbrain', x.spinalCord, '#e4d3c9', new THREE.Vector3(0.6, -8.2, -3.6));
  add('cranialNerves', 'cranialNerves', 'Cranial nerves III–XII', 'nerves', x.cranialNerves, '#f2e6b8', new THREE.Vector3(1.9, -2.45, -1.6));
  add('opticSystem', 'opticSystem', 'Optic nerve, chiasm & tract (CN II)', 'nerves', x.optic, '#f4f1ea', new THREE.Vector3(1.1, -1.45, 2.6));
  add('olfactory', 'olfactory', 'Olfactory bulb & tract (CN I)', 'nerves', x.olfactory, '#e8dcc6', new THREE.Vector3(0.62, -1.78, 5.5));
  add('pituitary', 'pituitary', 'Pituitary gland', 'subcortical', x.pituitary, '#d9a088', new THREE.Vector3(0, -2.45, 0.45));
  add('pineal', 'pineal', 'Pineal gland', 'subcortical', x.pineal, '#c9a0b0', new THREE.Vector3(0, 0.55, -3.3));
  add('redNucleus', 'redNucleus', 'Red nucleus', 'subcortical', x.redNucleus, '#c0605a', new THREE.Vector3(0.38, -0.75, -1.95));
  add('subthalamic', 'subthalamic', 'Subthalamic nucleus', 'subcortical', x.subthalamic, '#c79a6a', new THREE.Vector3(1.05, -0.45, -1.3));
  add('arteries', 'arteries', 'Cerebral arteries', 'vasculature', x.arteries, '#c8323c', new THREE.Vector3(4.9, -0.3, 0.0));
  add('veins', 'veins', 'Venous sinuses & cortical veins', 'vasculature', x.veins, '#3b5bc4', new THREE.Vector3(0, 7.7, -2.0));
  return items;
}

let extraCache: ReturnType<typeof buildExtra> | null = null;
function buildExtra() {
  return {
    ventricles: ventricles(),
    spinalCord: spinalCord(),
    cranialNerves: cranialNerves(),
    optic: opticSystem(),
    olfactory: olfactorySystem(),
    pituitary: pituitary(),
    pineal: pineal(),
    redNucleus: redNucleus(),
    subthalamic: subthalamic(),
    arteries: arteries(),
    veins: veins(),
  };
}
function extraGeometry() {
  return (extraCache ??= buildExtra());
}

/* ---------------------------------------------------------------- highlight logic */

function isHighlighted(item: SceneItem, selected: string | null, set: Set<string>) {
  if (!selected) return false;
  if (selected === 'hemisphere-left') return item.layer === 'cortex' && item.side === 'left';
  if (selected === 'hemisphere-right') return item.layer === 'cortex' && item.side === 'right';
  return set.has(item.regionId);
}

function RegionMesh({ item, style, clipping }: { item: SceneItem; style: RenderStyle; clipping: THREE.Plane[] }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useMemo<TissueMaterial>(
    () => tissueMaterial(item.color, { vertexColors: !!item.geometry.getAttribute('color') }),
    [item.color, item.geometry],
  );
  const baseColor = useMemo(() => new THREE.Color(), []);
  const tmp = useMemo(() => new THREE.Color(), []);
  const glow = useMemo(() => new THREE.Color(item.color), [item.color]);
  const anim = useRef({ opacity: 1, emissive: 0 });

  useEffect(() => () => mat.dispose(), [mat]);

  useFrame((_, dt) => {
    const s = useApp.getState();
    const sel = s.selectedRegion;
    const set = highlightSet(sel);
    const hi = isHighlighted(item, sel, set);
    const hovered = s.hoveredRegion === item.regionId;
    const selRegion = regionById(sel);
    const deepSelected = !!selRegion && selRegion.layer !== 'cortex';
    const layerOn = s.layers[item.layer];
    let visible = layerOn || hi;
    if (s.isolate && sel) visible = hi;

    const functional = s.functionalMode && item.layer === 'cortex';
    let opacity = 1;
    if (item.layer === 'cortex') {
      opacity = s.cortexOpacity;
      if (deepSelected && !s.isolate) opacity = Math.min(opacity, 0.12);
      else if (sel && !hi && !s.isolate) opacity = Math.min(opacity, 0.5);
    } else if (sel && !hi && !s.isolate) opacity = 0.55;
    if (item.layer === 'ventricles') opacity = Math.min(opacity, hi ? 0.8 : 0.6); // CSF reads as translucent fluid

    const k = 1 - Math.exp(-dt * 8);
    const a = anim.current;
    a.opacity += ((visible ? opacity : 0) - a.opacity) * k;
    a.emissive += ((hi ? 0.38 : hovered ? 0.2 : 0) + (item.layer === 'ventricles' ? 0.18 : 0) - a.emissive) * k;

    const mesh = ref.current!;
    mesh.visible = a.opacity > 0.01;
    if (functional) baseColor.set('#ffffff');
    else {
      baseColor.set(style === 'scientific' ? item.color : item.tissue);
      if (style === 'scientific') baseColor.lerp(tmp.set('#1b2433'), 0.35);
    }
    mat.color.copy(baseColor);
    mat.emissive.copy(glow).multiplyScalar(functional ? a.emissive * 0.3 : a.emissive);
    mat.userData.rim.value.set(hi ? '#7ff3ff' : '#2fd8ff').multiplyScalar(hi ? 0.55 : 0.16 + (hovered ? 0.2 : 0));
    const transparent = a.opacity < 0.985;
    if (mat.transparent !== transparent) {
      mat.transparent = transparent;
      mat.needsUpdate = true;
    }
    mat.opacity = a.opacity;
    mat.depthWrite = a.opacity > 0.6;
    mat.clippingPlanes = clipping;
    mesh.renderOrder = item.layer === 'cortex' ? 2 : 1;
  });

  /** functional area under the pointer (cortex only, functional mode) */
  const areaUnder = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    if (!useApp.getState().functionalMode || item.layer !== 'cortex' || !e.face || !item.side) return null;
    const arr = surfaceAreas.get(item.side);
    if (!arr) return null;
    const a = arr[e.face.a];
    return a >= 0 ? FUNCTIONAL_AREAS[a] : null;
  };
  const onOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    useApp.getState().hoverRegion(item.regionId);
    hoverLabel.current = item.label;
    document.body.style.cursor = 'pointer';
  };
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (!useApp.getState().functionalMode || item.layer !== 'cortex') return;
    const a = areaUnder(e);
    hoverLabel.current = a ? `${a.name} (${a.ba}) — ${item.side}` : `${item.label} · association cortex`;
  };
  const onOut = () => {
    if (useApp.getState().hoveredRegion === item.regionId) useApp.getState().hoverRegion(null);
    hoverLabel.current = null;
    document.body.style.cursor = '';
  };
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 5) return; // it was a drag
    e.stopPropagation();
    const s = useApp.getState();
    if (s.functionalMode && item.layer === 'cortex') {
      const a = areaUnder(e);
      s.selectArea(a ? (s.selectedArea === a.id ? null : a.id) : null);
      return;
    }
    s.selectRegion(item.regionId);
  };

  return <mesh ref={ref} geometry={item.geometry} material={mat} onPointerOver={onOver} onPointerMove={onMove} onPointerOut={onOut} onClick={onClick} />;
}

/** per-hemisphere vertex → functional-area index, set when the brain geometry is mounted */
const surfaceAreas = new Map<string, Int8Array>();

/** Name of the structure currently under the pointer (read by the DOM tooltip). */
export const hoverLabel: { current: string | null } = { current: null };

/* ---------------------------------------------------------------- pathways */

function Pathways({ clipping }: { clipping: THREE.Plane[] }) {
  const defs = useMemo(() => PATHWAYS.map((p) => ({ p, geo: pathwayGeometry(p), mat: pulseMaterial(p.color, p.dir) })), []);
  const t = useRef(0);
  useFrame((_, dt) => {
    t.current += dt;
    const on = useApp.getState().layers.pathways;
    for (const d of defs) {
      d.mat.uniforms.uTime.value = t.current;
      d.mat.uniforms.uIntensity.value += ((on ? 1 : 0) - d.mat.uniforms.uIntensity.value) * Math.min(1, dt * 6);
      d.mat.clippingPlanes = clipping;
      d.mat.visible = d.mat.uniforms.uIntensity.value > 0.01;
    }
  });
  return (
    <group>
      {defs.map((d) => (
        <mesh
          key={d.p.id}
          geometry={d.geo}
          material={d.mat}
          renderOrder={5}
          onPointerOver={(e) => {
            if (!useApp.getState().layers.pathways) return;
            e.stopPropagation();
            hoverLabel.current = `${d.p.name} — ${d.p.description.split('.')[0]}.`;
          }}
          onPointerOut={() => (hoverLabel.current = null)}
        />
      ))}
    </group>
  );
}

/* ---------------------------------------------------------------- labels */

/**
 * Labels live in a DOM layer outside the WebGL canvas (see BrainLabels in BrainModule).
 * This projector writes their screen positions every frame. Lobe labels exist for both
 * hemispheres; only the one facing the camera is shown.
 */
export interface LabelAnchor {
  key: string;
  regionId: string;
  layer: keyof BrainLayers;
  side?: 'left' | 'right';
  pos: THREE.Vector3;
  /** functional-area label (shown only in functional mode) */
  areaId?: string;
}

export function labelAnchors(items: SceneItem[], brain?: BrainGeometry | null): LabelAnchor[] {
  const out: LabelAnchor[] = [];
  if (brain)
    for (const [key, pos] of brain.areaCentroids) {
      const [areaId, side] = key.split(':') as [string, 'left' | 'right'];
      // push labels slightly outward from the surface so they sit on top of the gyri
      const p = pos.clone().add(new THREE.Vector3(side === 'left' ? -0.8 : 0.8, 0, 0));
      out.push({ key: `area:${key}`, regionId: '', layer: 'cortex', side, pos: p, areaId });
    }
  const seen = new Set<string>();
  for (const it of items) {
    if (it.side) {
      out.push({ key: it.key, regionId: it.regionId, layer: it.layer, side: it.side, pos: it.anchor });
      continue;
    }
    if (seen.has(it.regionId)) continue;
    seen.add(it.regionId);
    const bilateral = Math.abs(it.anchor.x) > 0.3;
    out.push({ key: `${it.key}:r`, regionId: it.regionId, layer: it.layer, side: bilateral ? 'right' : undefined, pos: it.anchor });
    if (bilateral) out.push({ key: `${it.key}:l`, regionId: it.regionId, layer: it.layer, side: 'left', pos: it.anchor.clone().setX(-it.anchor.x) });
  }
  return out;
}

function LabelProjector({ anchors }: { anchors: LabelAnchor[] }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    const layer = document.getElementById('brain-label-layer');
    if (!layer) return;
    const facing = camera.position.x < 0 ? 'left' : 'right';
    for (const a of anchors) {
      const el = layer.querySelector<HTMLElement>(`[data-k="${a.key}"]`);
      if (!el) continue;
      v.copy(a.pos).project(camera);
      const show = v.z < 1 && (!a.side || a.side === facing);
      el.style.opacity = show ? '1' : '0';
      el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px) translate(-50%, -150%)`;
    }
  });
  return null;
}

/* ---------------------------------------------------------------- camera */

const PRESETS: Record<string, [number, number, number]> = {
  home: [-19, 10, 15],
  left: [-26, 2, -1.6],
  right: [26, 2, -1.6],
  anterior: [0, 3, 26],
  posterior: [0, 4, -28],
  superior: [0, 28, -1.0],
  inferior: [0, -26, -1.0],
  sagittal: [26, 1.2, -1.6],
  coronal: [0, 1.5, 26],
  axial: [0, 28, -1.2],
};

const FOV = 38;
/** clearance kept between the camera and the outer brain hull while the cortex is solid */
const CLEAR = 0.7;
const easeInOut = (s: number) => (s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2);

interface Flight {
  from: THREE.Vector3;
  fromT: THREE.Vector3;
  to: THREE.Vector3;
  toT: THREE.Vector3;
  t: number;
  dur: number;
  fov0: number;
  fov1: number;
  /** drive the tissue layer's cross-dissolve from this flight's progress */
  fade?: 'in' | 'out';
  done?: () => void;
}

const smooth01 = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** the cortex is drawn solid (not ghosted / sliced / isolated) */
function cortexSolid() {
  const s = useApp.getState();
  const sel = regionById(s.selectedRegion);
  const hemiSel = s.selectedRegion?.startsWith('hemisphere');
  return s.layers.cortex && s.cortexOpacity >= 0.7 && !s.isolate && s.sliceMode === 'none' && !(sel && sel.layer !== 'cortex' && !hemiSel);
}

function CameraRig({ items, brain }: { items: SceneItem[]; brain: BrainGeometry }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera, gl } = useThree();
  const cam = camera as THREE.PerspectiveCamera;
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; speed: number } | null>(null);
  const flight = useRef<Flight | null>(null);
  const preDive = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const atSurface = useRef(false);
  const hull = useMemo(() => {
    const cb = items.find((i) => i.key === 'cerebellum')?.geometry;
    cb?.computeBoundingBox();
    return makeBrainHull(cb?.boundingBox ?? undefined);
  }, [items]);

  const startFlight = (to: THREE.Vector3, toT: THREE.Vector3, dur: number, fov1: number, done?: () => void, fade?: 'in' | 'out') => {
    flight.current = {
      from: camera.position.clone(),
      fromT: controls.current?.target.clone() ?? BRAIN_CENTER.clone(),
      to,
      toT,
      t: 0,
      dur,
      fov0: cam.fov,
      fov1,
      fade,
      done,
    };
    goal.current = null;
  };

  /** where a dive into `region` ends: just above the cortex, looking into it */
  const diveTarget = (region: string, at?: [number, number, number]) => {
    const r = regionById(region);
    const deep = r && r.layer !== 'cortex' && region !== 'cerebellum';
    const its = items.filter((i) => i.regionId === region);
    const near = its.sort((a, b) => a.anchor.distanceToSquared(camera.position) - b.anchor.distanceToSquared(camera.position))[0];
    const A = near?.anchor.clone() ?? BRAIN_CENTER.clone();
    if (deep) {
      const dir = camera.position.clone().sub(A).normalize();
      return { to: A.clone().addScaledVector(dir, 0.6), toT: A };
    }
    let P: THREE.Vector3;
    if (at) P = new THREE.Vector3(...at);
    else {
      const out = A.clone().sub(BRAIN_CENTER).normalize();
      out.y += 0.3;
      P = hull.surfaceAlong(A, out);
    }
    const N = hull.normal(P);
    return { to: P.clone().addScaledVector(N, 0.32), toT: P.clone().addScaledVector(N, -0.8) };
  };

  // keep scrolling in while pressed against the cortex → dive into the tissue under the camera
  useEffect(() => {
    let pushes = 0;
    let last = 0;
    const onWheel = (e: WheelEvent) => {
      if (flight.current || !cortexSolid()) return;
      // count notches pressed against the surface; pulling back or pausing resets
      if (e.deltaY >= 0 || hull.sdf(camera.position) > CLEAR + 0.4) {
        pushes = 0;
        return;
      }
      const s = useApp.getState();
      if (s.diving || s.tissue) return;
      const now = performance.now();
      pushes = now - last < 2500 ? pushes + 1 : 1;
      last = now;
      if (pushes < 3) return;
      pushes = 0;
      const p = camera.position.clone();
      const S = p.addScaledVector(hull.normal(camera.position), -hull.sdf(camera.position));
      let region = 'cerebellum';
      if (hull.partAt(S) === 'cortex') {
        const side = S.x < 0 ? 'left' : 'right';
        const lobes = items.filter((i) => i.layer === 'cortex' && i.side === side);
        lobes.sort((a, b) => a.anchor.distanceToSquared(S) - b.anchor.distanceToSquared(S));
        region = lobes[0]?.regionId ?? 'frontal';
      }
      const type = regionById(region)?.dive?.type ?? 'pyramidal';
      useApp.getState().selectRegion(region);
      useApp.getState().startDive(region, type, [S.x, S.y, S.z]);
    };
    gl.domElement.addEventListener('wheel', onWheel, { passive: true });
    return () => gl.domElement.removeEventListener('wheel', onWheel);
  }, [gl, camera, hull, items]);

  useEffect(() => {
    camera.position.set(...PRESETS.home);
    cam.fov = FOV;
    cam.updateProjectionMatrix();
    // a dive or exit interrupted by leaving the atlas: settle its state
    const st = useApp.getState();
    if (st.diving) st.finishDive();
    if (st.leavingTissue) st.endExitTissue();
    const go = (pos: THREE.Vector3, target: THREE.Vector3, speed = 3.5) => (goal.current = { pos, target, speed });
    const focusRegion = (id: string) => {
      const its = items.filter((i) => i.regionId === id || (id.startsWith('hemisphere') && i.layer === 'cortex' && id.endsWith(i.side ?? '')));
      if (!its.length) return;
      const c = new THREE.Vector3();
      const anchors = its.filter((i) => i.side !== 'left' || id === 'hemisphere-left');
      for (const i of anchors) c.add(i.anchor);
      c.divideScalar(anchors.length);
      const r = regionById(id);
      const deep = r && r.layer !== 'cortex';
      const dir = camera.position.clone().sub(controls.current?.target ?? BRAIN_CENTER).normalize();
      const outward = c.clone().sub(BRAIN_CENTER).setY(0.3).normalize();
      dir.lerp(outward, deep ? 0.2 : 0.6).normalize();
      const dist = id.startsWith('hemisphere') ? 24 : deep ? 19 : 18;
      const target = id.startsWith('hemisphere') ? new THREE.Vector3(id.endsWith('left') ? -3 : 3, 1.2, -1.6) : c;
      go(target.clone().addScaledVector(dir, dist), target.clone());
    };
    const unsub = useApp.subscribe((s, prev) => {
      if (s.cameraPreset && s.cameraPreset !== prev.cameraPreset) {
        go(new THREE.Vector3(...PRESETS[s.cameraPreset]), BRAIN_CENTER.clone());
        setTimeout(() => useApp.getState().setCameraPreset(null), 0);
      }
      if (s.selectedRegion && s.selectedRegion !== prev.selectedRegion) focusRegion(s.selectedRegion);
      if (s.selectedArea && s.selectedArea !== prev.selectedArea) {
        const facing = camera.position.x < 0 ? 'left' : 'right';
        const c = brain.areaCentroids.get(`${s.selectedArea}:${facing}`) ?? brain.areaCentroids.get(`${s.selectedArea}:${facing === 'left' ? 'right' : 'left'}`);
        if (c) {
          const out = c.clone().sub(BRAIN_CENTER).normalize();
          go(c.clone().addScaledVector(out, 16), c.clone());
        }
      }
      if (s.sliceMode !== prev.sliceMode && s.sliceMode !== 'none') go(new THREE.Vector3(...PRESETS[s.sliceMode]), BRAIN_CENTER.clone());
      if (s.diving && !prev.diving) {
        preDive.current = { pos: camera.position.clone(), target: controls.current?.target.clone() ?? BRAIN_CENTER.clone() };
        const { to, toT } = diveTarget(s.diving.region, s.diving.at);
        startFlight(to, toT, 1.8, 24, () => useApp.getState().finishDive(), 'in');
      }
      if (s.leavingTissue && !prev.leavingTissue) {
        const back = preDive.current ?? { pos: new THREE.Vector3(...PRESETS.home), target: BRAIN_CENTER.clone() };
        startFlight(back.pos.clone(), back.target.clone(), 1.8, FOV, () => useApp.getState().endExitTissue(), 'out');
      }
    });
    // coming back from the Neuron lab: start inside the tissue at the dive point, then fly out
    let timer = 0;
    const ret = st.returnFrom;
    if (ret) {
      const { to, toT } = diveTarget(ret.region);
      const out = to.clone().sub(toT).normalize();
      camera.position.copy(to);
      cam.fov = 24;
      cam.updateProjectionMatrix();
      if (controls.current) {
        controls.current.target.copy(toT);
        controls.current.update();
      }
      camera.lookAt(toT);
      preDive.current = { pos: to.clone().addScaledVector(out, 18), target: toT.clone() };
      st.clearReturn();
      timer = window.setTimeout(() => useApp.getState().exitTissue(), 900);
    }
    return () => {
      unsub();
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, items, brain, hull]);

  const tmpQ = useMemo(() => new THREE.Quaternion(), []);
  const idQ = useMemo(() => new THREE.Quaternion(), []);
  useFrame((_, dtRaw) => {
    const c = controls.current;
    if (!c) return;
    const dt = Math.min(dtRaw, 0.05);
    const f = flight.current;
    if (f) {
      // timed, eased flight on an arc around the brain centre (never through the brain);
      // wall-clock time, so the flight keeps its length on a slow GPU
      c.enabled = false;
      if (atSurface.current) {
        atSurface.current = false;
        useApp.getState().setAtSurface(false);
      }
      f.t += Math.min(dtRaw, 0.25);
      const s = Math.min(1, f.t / f.dur);
      const layer = f.fade ? document.getElementById('tissue-layer') : null;
      if (layer) layer.style.opacity = String(f.fade === 'in' ? smooth01(0.42, 1, s) : 1 - smooth01(0, 0.45, s));
      const e = easeInOut(s);
      const d0 = f.from.clone().sub(BRAIN_CENTER);
      const d1 = f.to.clone().sub(BRAIN_CENTER);
      const r0 = d0.length();
      const r1 = d1.length();
      tmpQ.setFromUnitVectors(d0.normalize(), d1.normalize());
      const q = idQ.clone().slerp(tmpQ, easeInOut(Math.min(1, s * 1.35)));
      camera.position.copy(BRAIN_CENTER).addScaledVector(d0.applyQuaternion(q), r0 + (r1 - r0) * e);
      if (s < 0.85 && cortexSolid()) {
        const d = hull.sdf(camera.position);
        if (d < 0.3) camera.position.addScaledVector(hull.normal(camera.position), 0.3 - d);
      }
      c.target.lerpVectors(f.fromT, f.toT, 1 - Math.pow(1 - Math.min(1, s * 1.6), 3));
      cam.fov = f.fov0 + (f.fov1 - f.fov0) * e;
      cam.updateProjectionMatrix();
      c.update();
      if (s >= 1) {
        flight.current = null;
        c.enabled = true;
        f.done?.();
      }
      return;
    }
    const g = goal.current;
    if (g) {
      const k = 1 - Math.exp(-dt * g.speed);
      camera.position.lerp(g.pos, k);
      c.target.lerp(g.target, k);
      if (camera.position.distanceTo(g.pos) < 0.02 && c.target.distanceTo(g.target) < 0.02) goal.current = null;
    }
    c.update();
    // keep the camera above the cortex surface (instead of passing through the mesh)
    let near = false;
    if (cortexSolid()) {
      const d = hull.sdf(camera.position);
      if (d < CLEAR) {
        camera.position.addScaledVector(hull.normal(camera.position), CLEAR - d);
        camera.lookAt(c.target);
      }
      near = d < CLEAR + 0.4;
    }
    if (near !== atSurface.current) {
      atSurface.current = near;
      useApp.getState().setAtSurface(near);
    }
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      target={BRAIN_CENTER}
      enableDamping
      dampingFactor={0.08}
      zoomSpeed={0.8}
      minDistance={0.5}
      maxDistance={60}
      onStart={() => {
        if (!flight.current) goal.current = null;
      }}
    />
  );
}

/* ---------------------------------------------------------------- clipping */

function useSlicePlane() {
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0), []);
  const planes = useMemo(() => [plane], [plane]);
  const none = useMemo<THREE.Plane[]>(() => [], []);
  const sliceMode = useApp((s) => s.sliceMode);
  useFrame(() => {
    const { sliceMode: m, slicePos: p } = useApp.getState();
    if (m === 'sagittal') plane.set(new THREE.Vector3(-1, 0, 0), p * 7.5);
    else if (m === 'coronal') plane.set(new THREE.Vector3(0, 0, -1), -1.6 + p * 9.5);
    else if (m === 'axial') plane.set(new THREE.Vector3(0, -1, 0), 1.6 + p * 6.4);
  });
  return sliceMode === 'none' ? none : planes;
}

function SlicePlaneHelper() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const { sliceMode: m, slicePos: p } = useApp.getState();
    const mesh = ref.current!;
    mesh.visible = m !== 'none';
    if (m === 'sagittal') {
      mesh.position.set(p * 7.5, 1.2, -1.6);
      mesh.rotation.set(0, Math.PI / 2, 0);
    } else if (m === 'coronal') {
      mesh.position.set(0, 1.2, -1.6 + p * 9.5);
      mesh.rotation.set(0, 0, 0);
    } else if (m === 'axial') {
      mesh.position.set(0, 1.6 + p * 6.4, -1.6);
      mesh.rotation.set(-Math.PI / 2, 0, 0);
    }
  });
  return (
    <mesh ref={ref} renderOrder={10}>
      <planeGeometry args={[24, 24]} />
      <meshBasicMaterial color="#3ee0f0" transparent opacity={0.05} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

/* ---------------------------------------------------------------- root */

export function useBrainItems(geometry: BrainGeometry | null) {
  return useMemo(() => (geometry ? buildItems(geometry) : []), [geometry]);
}

export function BrainScene({ items, anchors, style, brain }: { items: SceneItem[]; anchors: LabelAnchor[]; style: RenderStyle; brain: BrainGeometry }) {
  const clipping = useSlicePlane();
  useEffect(() => {
    for (const h of brain.hemispheres) surfaceAreas.set(h.side, h.area);
    const repaint = () => {
      const s = useApp.getState();
      paintCortex(brain, s.functionalMode, s.selectedArea);
    };
    repaint();
    return useApp.subscribe((s, p) => {
      if (s.functionalMode !== p.functionalMode || s.selectedArea !== p.selectedArea) repaint();
    });
  }, [brain]);
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    gl.localClippingEnabled = true;
  }, [gl]);

  return (
    <>
      <color attach="background" args={['#05070b']} />
      <fog attach="fog" args={['#05070b', 40, 90]} />
      <ambientLight intensity={0.35} />
      <hemisphereLight args={['#bfe9ff', '#1a1022', 0.55]} />
      <directionalLight position={[-8, 14, 10]} intensity={1.6} color="#f2f7ff" />
      <directionalLight position={[10, -4, -12]} intensity={0.7} color="#7c6ff0" />
      <pointLight position={[0, 2, 18]} intensity={40} distance={60} color="#3ee0f0" />
      <group onPointerMissed={() => useApp.getState().hoverRegion(null)}>
        {items.map((it) => (
          <RegionMesh key={it.key} item={it} style={style} clipping={clipping} />
        ))}
        <Pathways clipping={clipping} />
      </group>
      <SlicePlaneHelper />
      <LabelProjector anchors={anchors} />
      <CameraRig items={items} brain={brain} />
      <gridHelper args={[60, 30, '#0f2633', '#0a1720']} position={[0, -7.5, -1.6]} />
    </>
  );
}
