import { OrbitControls } from '@react-three/drei';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PARTS, PartId } from '../../data/neurons';
import { buildNeuronMeshes, spineGeometry } from '../../geometry/neuron/buildMesh';
import { Morphology, buildMorphology } from '../../geometry/neuron/morphology';
import { CompartmentIndex, PART_KINDS, compartmentAttribute, injectVoltage, voltageUniforms } from '../../geometry/neuron/voltageMap';
import { sweep } from '../../geometry/tube';
import { useApp } from '../../state/appStore';
import { glowTexture, liveLabel, textSprite } from '../activity/sceneKit';
import { TissueAtmosphere } from '../brain/tissue/TissueField';
import { glassNucleusMaterial, glassPartMaterial } from './glassMaterial';
import { NeuronSimController, SITE_COLORS, SiteId } from './neuronSim';

export type NeuronLook = 'glass' | 'simple';

const MAT_PARAMS: Partial<Record<PartId, Partial<THREE.MeshPhysicalMaterialParameters>>> = {
  soma: { transparent: true, opacity: 0.62, depthWrite: false, roughness: 0.25, clearcoat: 0.6 },
  myelin: { transparent: true, opacity: 0.6, roughness: 0.15, clearcoat: 1, depthWrite: false },
  targets: { transparent: true, opacity: 0.22, depthWrite: false },
};

const BASE_EMISSIVE: Partial<Record<PartId, number>> = {
  nodes: 0.9,
  ais: 0.6,
  nucleus: 0.25,
  boutons: 0.45,
  dendrites: 0.12,
  spines: 0.2,
  axon: 0.18,
  terminals: 0.2,
  receptorEndings: 0.3,
  hillock: 0.25,
};

export const neuronHover: { current: string | null } = { current: null };
/** live readout under the pointer (voltage view) */
export const neuronProbe: { current: string | null } = { current: null };

type Sim = { readonly current: NeuronSimController };
type VU = ReturnType<typeof voltageUniforms>;
export type ClickMode = 'inspect' | 'synapse';
const SYN_PARTS: PartId[] = ['dendrites', 'spines', 'soma', 'receptorEndings'];

interface Ctx {
  sim: Sim;
  vu: VU;
  look: NeuronLook;
  voltage: boolean;
  clickMode: ClickMode;
  onAddSynapse: (comp: number) => void;
  index: (part: PartId) => CompartmentIndex | null;
}

const PART_SEED: Partial<Record<PartId, number>> = { soma: 1, dendrites: 2, axon: 3, myelin: 4, spines: 5, boutons: 6 };

function usePartMaterial(part: PartId, vu: VU, instanced = false, look: NeuronLook = 'simple'): THREE.Material {
  return useMemo(() => {
    if (look === 'glass') {
      if (part === 'nucleus') return glassNucleusMaterial(vu.uniforms);
      return glassPartMaterial(part, PART_KINDS[part] ? vu.uniforms : null, PART_SEED[part] ?? 7);
    }
    const info = PARTS[part];
    const m = new THREE.MeshPhysicalMaterial({
      color: info.color,
      emissive: new THREE.Color(info.color),
      emissiveIntensity: BASE_EMISSIVE[part] ?? 0.1,
      roughness: 0.4,
      metalness: 0,
      clearcoat: 0.3,
      ...MAT_PARAMS[part],
    });
    if (PART_KINDS[part]) injectVoltage(m, vu.uniforms, instanced);
    return m;
  }, [part, vu, instanced, look]);
}

function useHighlight(part: PartId, material: THREE.Material) {
  const base = BASE_EMISSIVE[part] ?? 0.1;
  const baseOpacity = (MAT_PARAMS[part]?.opacity as number) ?? 1;
  useFrame((state, dt) => {
    const s = useApp.getState();
    const sel = s.neuronPart;
    const hovered = neuronHover.current === part;
    const isSel = sel === part;
    const k = 1 - Math.exp(-dt * 10);
    if (material instanceof THREE.ShaderMaterial) {
      const u = material.uniforms;
      const target = isSel ? 2.1 : hovered ? 1.6 : sel ? 0.3 : 1;
      u.uBright.value += (target - u.uBright.value) * k;
      u.uTime.value = state.clock.elapsedTime;
      return;
    }
    const mat = material as THREE.MeshPhysicalMaterial;
    const targetE = isSel ? 1.1 : hovered ? 0.6 : base;
    mat.emissiveIntensity += (targetE - mat.emissiveIntensity) * k;
    const targetO = sel && !isSel ? Math.min(baseOpacity, 0.22) : baseOpacity;
    if (Math.abs(mat.opacity - targetO) > 0.002) {
      mat.opacity += (targetO - mat.opacity) * k;
      const tr = mat.opacity < 0.99;
      if (tr !== mat.transparent) {
        mat.transparent = tr;
        mat.needsUpdate = true;
      }
      mat.depthWrite = mat.opacity > 0.7;
    }
  });
}

function probeText(ctx: Ctx, part: PartId, p: THREE.Vector3) {
  const idx = ctx.index(part);
  const c = ctx.sim.current.cable;
  if (!idx) return null;
  const i = part === 'soma' || part === 'nucleus' ? 0 : idx.nearest(p.x, p.y, p.z);
  const k = c.kindOf(i);
  const lines = [`${PARTS[part].name}`, `V = ${c.V[i].toFixed(1)} mV · ${c.pathUm[i].toFixed(0)} µm from the soma (${c.axonal[i] ? 'axonal' : 'somatodendritic'} path)`];
  lines.push(
    c.isActive(i)
      ? `active membrane (HH${k === 'ais' ? ', 3× Na⁺ density' : k === 'node' ? ', 10× Na⁺ density' : ''}) · last spike ${c.lastSpike[i] > 0 ? `${(c.t - c.lastSpike[i]).toFixed(2)} ms ago` : 'none'}`
      : k === 'internode'
        ? 'myelinated internode: C_m 0.03 µF/cm², almost no leak'
        : `passive membrane · diameter ${(c.radiusUm[i] * 2).toFixed(2)} µm`,
  );
  if (ctx.clickMode === 'synapse' && SYN_PARTS.includes(part)) lines.push('click to add a synapse here');
  return lines.join('\n');
}

function handlers(part: PartId, ctx: Ctx) {
  return {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      neuronHover.current = part;
      document.body.style.cursor = ctx.clickMode === 'synapse' && SYN_PARTS.includes(part) ? 'crosshair' : 'pointer';
    },
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      neuronHover.current = part;
      neuronProbe.current = ctx.voltage || ctx.clickMode === 'synapse' ? probeText(ctx, part, e.point) : null;
    },
    onPointerOut: () => {
      if (neuronHover.current === part) neuronHover.current = null;
      neuronProbe.current = null;
      document.body.style.cursor = '';
    },
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 5) return;
      e.stopPropagation();
      if (ctx.clickMode === 'synapse' && SYN_PARTS.includes(part)) {
        const idx = ctx.index(part);
        const comp = part === 'soma' || !idx ? 0 : idx.nearest(e.point.x, e.point.y, e.point.z);
        ctx.onAddSynapse(comp);
        return;
      }
      const s = useApp.getState();
      s.setNeuronPart(s.neuronPart === part ? null : part);
    },
  };
}

function PartMesh({ part, geometry, ctx }: { part: PartId; geometry: THREE.BufferGeometry; ctx: Ctx }) {
  const mat = usePartMaterial(part, ctx.vu, false, ctx.look);
  useHighlight(part, mat);
  useEffect(() => () => mat.dispose(), [mat]);
  return <mesh geometry={geometry} material={mat} renderOrder={part === 'nucleus' ? 3 : part === 'soma' || part === 'myelin' ? 2 : 1} {...handlers(part, ctx)} />;
}

function Boutons({ list, ctx }: { list: { pos: THREE.Vector3; r: number }[]; ctx: Ctx }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = usePartMaterial('boutons', ctx.vu, true, ctx.look);
  useEffect(() => () => mat.dispose(), [mat]);
  useHighlight('boutons', mat);
  const geo = useMemo(() => {
    const g = new THREE.SphereGeometry(1, 14, 10);
    const idx = ctx.index('boutons');
    const a = new Float32Array(list.length);
    list.forEach((b, i) => (a[i] = idx ? idx.nearest(b.pos.x, b.pos.y, b.pos.z) : 0));
    g.setAttribute('aComp', new THREE.InstancedBufferAttribute(a, 1));
    return g;
  }, [list, ctx]);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    list.forEach((b, i) => {
      o.position.copy(b.pos);
      o.scale.setScalar(b.r);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [list]);
  return <instancedMesh ref={ref} args={[geo, mat, list.length]} {...handlers('boutons', ctx)} />;
}

function Spines({ list, ctx }: { list: { pos: THREE.Vector3; dir: THREE.Vector3; s: number }[]; ctx: Ctx }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = usePartMaterial('spines', ctx.vu, true, ctx.look);
  useEffect(() => () => mat.dispose(), [mat]);
  useHighlight('spines', mat);
  const geo = useMemo(() => {
    const g = spineGeometry();
    const idx = ctx.index('spines');
    const a = new Float32Array(list.length);
    list.forEach((s, i) => (a[i] = idx ? idx.nearest(s.pos.x, s.pos.y, s.pos.z) : 0));
    g.setAttribute('aComp', new THREE.InstancedBufferAttribute(a, 1));
    return g;
  }, [list, ctx]);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    list.forEach((s, i) => {
      o.position.copy(s.pos);
      o.quaternion.setFromUnitVectors(up, s.dir);
      o.scale.setScalar(s.s);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [list]);
  if (!list.length) return null;
  return <instancedMesh ref={ref} args={[geo, mat, list.length]} {...handlers('spines', ctx)} />;
}

/* ---------------------------------------------------------------- electrophysiology overlays */

const MAX_SYN = 200;

function Synapses({ sim, voltage }: { sim: Sim; voltage: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const o = useMemo(() => new THREE.Object3D(), []);
  const c = useMemo(() => new THREE.Color(), []);
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    const cab = sim.current.cable;
    const list = cab.synapses;
    let k = 0;
    for (const s of list) {
      if (k >= MAX_SYN) break;
      if (!s.manual && s.rateHz <= 0) continue;
      cab.mid(s.comp, v);
      const age = cab.t - s.lastT;
      const f = age >= 0 && age < 4 ? Math.exp(-age / 1.2) : 0;
      o.position.copy(v);
      o.scale.setScalar((s.manual ? 0.32 : 0.2) * (1 + f * 0.9));
      o.updateMatrix();
      m.setMatrixAt(k, o.matrix);
      if (s.E < -50) c.setRGB(0.45 + f, 0.3 + f * 0.6, 0.9 + f * 0.3);
      else c.setRGB(0.25 + f * 0.9, 0.7 + f * 0.4, 0.35 + f * 0.6);
      m.setColorAt(k, c);
      k++;
    }
    m.count = k;
    m.visible = voltage || k > 0;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, MAX_SYN]} raycast={() => null} renderOrder={5}>
      <sphereGeometry args={[1, 12, 8]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  );
}

function Electrophys({ sim, labels, voltage, m }: { sim: Sim; labels: boolean; voltage: boolean; m: Morphology }) {
  const cab = sim.current.cable;
  const sites = useMemo(() => {
    const v = new THREE.Vector3();
    const s = cab.sites;
    const list: { id: SiteId; comp: number }[] = [
      { id: 'soma', comp: s.soma },
      { id: 'ais', comp: s.ais },
      { id: 'dendrite', comp: s.dendrite },
      { id: 'terminal', comp: s.terminal },
    ];
    return list
      .filter((x, i, arr) => arr.findIndex((y) => y.comp === x.comp) === i)
      .map((x) => {
        cab.mid(x.comp, v);
        const name = x.id === 'soma' ? 'Soma' : x.id === 'ais' ? 'Axon initial segment' : x.id === 'dendrite' ? (cab.kindOf(x.comp) === 'ending' ? 'Receptor ending' : 'Distal dendrite') : 'Axon terminal';
        const spr = textSprite(`● ${name}`, SITE_COLORS[x.id], 0.022);
        const off = x.id === 'soma' ? Math.max(...m.soma.radii) + 1.5 : 1.4;
        spr.position.copy(v).add(new THREE.Vector3(off, 0.8, 0));
        return { ...x, pos: v.clone(), spr };
      });
  }, [cab, m]);
  // stimulating pipette at the input site
  const pip = useMemo(() => {
    const v = new THREE.Vector3();
    cab.mid(cab.sites.input, v);
    const r = cab.sites.input === 0 ? Math.max(...m.soma.radii) * 0.9 : 0.3;
    const tip = v.clone().add(new THREE.Vector3(-r * 0.8, r * 0.6, r * 0.4));
    const back = tip.clone().add(new THREE.Vector3(-14, 9, 6));
    const dir = back.clone().sub(tip).normalize();
    const len = tip.distanceTo(back);
    const g = new THREE.CylinderGeometry(0.9, 0.08, len, 16, 1, true);
    g.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const lab = textSprite('Stimulating electrode', '#ffd2a0', 0.022);
    lab.position.copy(back).add(new THREE.Vector3(0, 1.5, 0));
    return { g, tip, q, lab };
  }, [cab, m]);
  const somaLabel = useMemo(() => liveLabel(560, 0.026), []);
  useEffect(() => {
    somaLabel.sprite.position.copy(m.soma.center).add(new THREE.Vector3(0, -Math.max(...m.soma.radii) - 2.2, 0));
  }, [somaLabel, m]);
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const ctl = sim.current;
    const c = ctl.cable;
    somaLabel.draw(`V_soma ${c.V[0].toFixed(1)} mV · t ${c.t.toFixed(1)} ms · ${ctl.rate(1000).toFixed(0)} Hz`);
    if (glow.current) {
      const injecting = c.Iinj[c.sites.input] !== 0;
      glow.current.opacity = injecting ? 0.95 : 0.25;
    }
  });
  return (
    <>
      {sites.map((s) => (
        <mesh key={s.id} position={s.pos} raycast={() => null} visible={voltage}>
          <sphereGeometry args={[s.id === 'soma' ? 0.35 : 0.45, 14, 10]} />
          <meshBasicMaterial color={SITE_COLORS[s.id]} wireframe />
        </mesh>
      ))}
      {voltage && labels && sites.map((s) => <primitive key={`l${s.id}`} object={s.spr} />)}
      {voltage && (
        <group>
          <mesh geometry={pip.g} position={pip.tip} quaternion={pip.q} raycast={() => null}>
            <meshPhysicalMaterial color="#cfe8f5" transparent opacity={0.22} roughness={0.05} transmission={0.4} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          <mesh position={pip.tip} raycast={() => null}>
            <sphereGeometry args={[0.25, 12, 8]} />
            <meshBasicMaterial ref={glow} color="#ffb347" transparent opacity={0.25} />
          </mesh>
          {labels && <primitive object={pip.lab} />}
          <primitive object={somaLabel.sprite} />
        </group>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- context */

function NeighbourCells({ type, offset, look }: { type: Morphology['type']; offset: number; look: NeuronLook }) {
  const geo = useMemo(() => {
    const list: THREE.BufferGeometry[] = [];
    const places = [
      new THREE.Vector3(-26, -6, -18),
      new THREE.Vector3(24, 4, -24),
      new THREE.Vector3(-14, 10, -36),
      new THREE.Vector3(30, -12, -8),
    ];
    places.forEach((pl, i) => {
      const mm = buildMorphology(type, 100 + i * 7 + offset);
      for (const b of mm.branches) {
        if (b.pts.length < 2) continue;
        const g = sweep(new THREE.CatmullRomCurve3(b.pts), { segments: Math.max(3, b.pts.length), radial: 4, radius: (t) => b.r0 + (b.r1 - b.r0) * t, caps: false });
        g.deleteAttribute('uv');
        g.translate(pl.x, pl.y, pl.z);
        list.push(g);
      }
    });
    return mergeGeometries(list)!;
  }, [type, offset]);
  const glass = useMemo(() => {
    if (look !== 'glass') return null;
    const m = glassPartMaterial('dendrites', null, 11);
    m.uniforms.uBright.value = 0.16;
    return m;
  }, [look]);
  useEffect(() => () => glass?.dispose(), [glass]);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame((s) => {
    if (glass) glass.uniforms.uTime.value = s.clock.elapsedTime;
  });
  if (glass) return <mesh geometry={geo} material={glass} raycast={() => null} />;
  return (
    <mesh geometry={geo} raycast={() => null}>
      <meshBasicMaterial color="#2b8fa8" transparent opacity={0.09} depthWrite={false} />
    </mesh>
  );
}

function Dust() {
  const geo = useMemo(() => {
    const n = 1400;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      a[i * 3] = (Math.random() - 0.5) * 140;
      a[i * 3 + 1] = (Math.random() - 0.5) * 120;
      a[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a, 3));
    return g;
  }, []);
  const ref = useRef<THREE.Points>(null);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.004;
  });
  return (
    <points ref={ref} geometry={geo} raycast={() => null}>
      <pointsMaterial color="#3ee0f0" size={0.18} transparent opacity={0.35} depthWrite={false} />
    </points>
  );
}

/* ---------------------------------------------------------------- root */

export interface NeuronSceneProps {
  showContext: boolean;
  showSpines: boolean;
  sim: Sim;
  voltage: boolean;
  labels: boolean;
  clickMode: ClickMode;
  onAddSynapse: (comp: number) => void;
  look: NeuronLook;
  /** change to start following a spike; 0 = off */
  follow?: number;
  onFollowDone?: () => void;
}

/** live caption while the camera follows a spike (read by an overlay in NeuronModule) */
export const followInfo: { current: string | null } = { current: null };

/**
 * Camera that rides along with the action potential. The front is the compartment farthest
 * along the soma → main-terminal path whose membrane has crossed −20 mV since the follow
 * started, read straight from the cable model.
 */
function FollowCam({ sim, nonce, onDone }: { sim: Sim; nonce: number; onDone: () => void }) {
  const { camera, controls } = useThree() as unknown as { camera: THREE.Camera; controls: { target: THREE.Vector3; update: () => void } | null };
  const st = useRef<{ start: number; best: number; lastAdv: number; dir: THREE.Vector3; path: number[]; done: boolean; hist: [number, number][] } | null>(null);
  const v = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    if (!nonce || !controls) {
      st.current = null;
      followInfo.current = null;
      return;
    }
    const c = sim.current.cable;
    const path: number[] = [];
    for (let i = c.sites.terminal; i >= 0; i = c.parent[i]) path.push(i);
    path.reverse();
    const dir = camera.position.clone().sub(controls.target).normalize();
    st.current = { start: c.t, best: -1, lastAdv: c.t, dir, path, done: false, hist: [] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);
  useEffect(() => () => void (followInfo.current = null), []);
  useFrame((_, dtRaw) => {
    const s = st.current;
    if (!s || !controls || s.done) return;
    const dt = Math.min(dtRaw, 0.1);
    const c = sim.current.cable;
    let k = s.best;
    while (k + 1 < s.path.length && c.lastSpike[s.path[k + 1]] >= s.start) k++;
    if (k !== s.best) {
      s.best = k;
      s.lastAdv = c.t;
      s.hist.push([c.t, c.pathUm[s.path[k]]]);
      if (s.hist.length > 40) s.hist.shift();
    }
    const comp = k >= 0 ? s.path[k] : 0;
    c.mid(comp, v);
    const a = 1 - Math.exp(-dt * 3.5);
    controls.target.lerp(v, a);
    const want = v.clone().addScaledVector(s.dir, 16);
    camera.position.lerp(want, a);
    controls.update();
    // conduction speed over the last ~0.3 ms of model time (µm/ms = mm/s → m/s ÷ 1000)
    const h = s.hist;
    let vel = 0;
    for (let j = h.length - 1; j > 0; j--)
      if (h[h.length - 1][0] - h[j - 1][0] > 0.3 || j === 1) {
        const dT = h[h.length - 1][0] - h[j - 1][0];
        if (dT > 0) vel = (h[h.length - 1][1] - h[j - 1][1]) / dT / 1000;
        break;
      }
    const kind = c.kindOf(comp);
    const where = k < 0 ? 'waiting for the spike to start' : `${c.pathUm[comp].toFixed(0)} µm along the axon · ${kind === 'node' ? 'node of Ranvier' : kind === 'internode' ? 'myelinated internode' : kind === 'ais' ? 'axon initial segment' : kind}`;
    followInfo.current = `Following the spike · ${where}${vel > 0 ? ` · ${vel.toFixed(2)} m/s` : ''}\nmodel time ${(c.t - s.start).toFixed(2)} ms since the pulse`;
    const reached = k === s.path.length - 1;
    if ((reached && c.t - s.lastAdv > 0.6) || (k >= 0 && c.t - s.lastAdv > 4) || (k < 0 && c.t - s.start > 3) || c.t - s.start > 25) {
      s.done = true;
      followInfo.current = reached
        ? `The spike reached the axon terminal ${(s.lastAdv - s.start).toFixed(2)} ms after the pulse`
        : k < 0
          ? 'No spike started: raise the pulse amplitude'
          : `The spike stopped ${c.pathUm[comp].toFixed(0)} µm along the axon (conduction failure)`;
      onDone();
    }
  });
  return null;
}

/** warm halo around the soma that brightens with the somatic voltage (glass look) */
function SomaGlow({ sim, m }: { sim: Sim; m: Morphology }) {
  const mat = useMemo(
    () => new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffc27a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    [],
  );
  useEffect(() => () => mat.dispose(), [mat]);
  const r = Math.max(...m.soma.radii);
  const spr = useRef<THREE.Sprite>(null);
  useFrame(() => {
    const v = sim.current.cable.V[0];
    const f = Math.min(1, Math.max(0, (v + 55) / 75));
    mat.opacity = 0.22 + 0.7 * f;
    spr.current?.scale.setScalar(r * (2.6 + 1.2 * f));
  });
  return <sprite ref={spr} position={m.soma.center} material={mat} raycast={() => null} renderOrder={4} />;
}

export function NeuronScene({ showContext, showSpines, sim, voltage, labels, clickMode, onAddSynapse, look, follow = 0, onFollowDone }: NeuronSceneProps) {
  const type = useApp((s) => s.neuronType);
  const m = useMemo(() => buildMorphology(type, 3), [type]);
  const meshes = useMemo(() => buildNeuronMeshes(m), [m]);
  const cable = sim.current.cable;
  const vu = useMemo(() => voltageUniforms(cable.N), [cable]);
  const indices = useMemo(() => new Map<string, CompartmentIndex>(), [cable]);
  const index = useMemo(
    () => (part: PartId) => {
      const kinds = PART_KINDS[part];
      if (!kinds) return null;
      const key = kinds.join(',');
      let ix = indices.get(key);
      if (!ix) indices.set(key, (ix = new CompartmentIndex(cable, kinds)));
      return ix;
    },
    [cable, indices],
  );
  // per-vertex compartment ids (computed once per cell)
  useMemo(() => {
    for (const [part, g] of Object.entries(meshes.parts) as [PartId, THREE.BufferGeometry][]) {
      const a = compartmentAttribute(g, cable, part);
      if (a) g.setAttribute('aComp', a);
    }
  }, [meshes, cable]);
  const ctxRef = useRef<Ctx>({ sim, vu, look, voltage, clickMode, onAddSynapse, index });
  Object.assign(ctxRef.current, { sim, vu, look, voltage, clickMode, onAddSynapse, index });
  const ctx = ctxRef.current;

  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const { camera } = useThree();
  const lookRef = useRef(look);
  lookRef.current = look;

  useEffect(() => {
    const c = new THREE.Vector3();
    m.bounds.getCenter(c);
    const size = m.bounds.getSize(new THREE.Vector3());
    const r = Math.max(size.y, size.x * 0.75) / 2;
    const fov = ((camera as THREE.PerspectiveCamera).fov * Math.PI) / 180;
    const dir = new THREE.Vector3(0.45, 0.18, 1).normalize();
    let dist = (r / Math.tan(fov / 2)) * 1.08;
    if (lookRef.current === 'glass') {
      // the glass look reads best close up: frame the soma and the nearby branches
      c.lerp(m.soma.center, 0.7);
      dist *= 0.42;
    }
    camera.position.copy(c.clone().addScaledVector(dir, dist));
    camera.lookAt(c);
    const ctl = controls.current as unknown as { target: THREE.Vector3; update: () => void } | null;
    if (ctl) {
      ctl.target.copy(c);
      ctl.update();
    }
  }, [m, meshes, camera]);

  useEffect(
    () => () => {
      for (const g of Object.values(meshes.parts)) g?.dispose();
    },
    [meshes],
  );

  useFrame((_, dt) => {
    const c = sim.current.cable;
    const d = vu.data;
    for (let i = 0; i < c.N; i++) d[i * 4] = c.V[i];
    vu.uniforms.uVolt.value.needsUpdate = true;
    const target = voltage ? 1 : 0;
    vu.uniforms.uVMode.value += (target - vu.uniforms.uVMode.value) * Math.min(1, dt * 6);
  });

  const glass = look === 'glass';
  const center = useMemo(() => m.bounds.getCenter(new THREE.Vector3()).toArray() as [number, number, number], [m]);

  return (
    <>
      {glass ? (
        <>
          <color attach="background" args={['#02040c']} />
          <TissueAtmosphere center={center} scale={1.2} />
          <SomaGlow key={`${type}-g`} sim={sim} m={m} />
        </>
      ) : (
        <>
          <color attach="background" args={['#04060a']} />
          <fog attach="fog" args={['#04060a', 140, 420]} />
          <ambientLight intensity={0.4} />
          <hemisphereLight args={['#bfe9ff', '#120a1e', 0.5]} />
          <directionalLight position={[20, 30, 25]} intensity={1.4} />
          <pointLight position={[-20, -10, 20]} intensity={300} distance={120} color="#8b6cf0" />
          <Dust />
          <gridHelper args={[200, 20, '#0f2a38', '#0a1822']} position={[0, m.bounds.min.y - 3, 0]} />
        </>
      )}
      <group
        onPointerMissed={() => {
          neuronHover.current = null;
          neuronProbe.current = null;
        }}
      >
        {(Object.entries(meshes.parts) as [PartId, THREE.BufferGeometry][]).map(([part, g]) => (
          <PartMesh key={`${type}-${look}-${part}`} part={part} geometry={g} ctx={ctx} />
        ))}
        {meshes.boutons.length > 0 && <Boutons key={`${type}-${look}-b`} list={meshes.boutons} ctx={ctx} />}
        {showSpines && <Spines key={`${type}-${look}-s`} list={meshes.spines} ctx={ctx} />}
      </group>
      <Synapses sim={sim} voltage={voltage} />
      <Electrophys key={`${type}-e`} sim={sim} labels={labels} voltage={voltage} m={m} />
      {showContext && <NeighbourCells type={type} offset={0} look={look} />}
      <FollowCam key={`${type}-f`} sim={sim} nonce={follow} onDone={() => onFollowDone?.()} />
      <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.08} minDistance={3} maxDistance={220} />
    </>
  );
}
