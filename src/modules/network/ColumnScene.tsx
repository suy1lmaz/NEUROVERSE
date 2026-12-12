import { OrbitControls } from '@react-three/drei';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { COL_H, COL_R, buildColumnGeometry } from '../../geometry/network/columnGeometry';
import { BrunelNetwork } from '../../sim/network/brunel';
import { glowTexture, liveLabel, textSprite } from '../activity/sceneKit';
import { netHover, neuronInfo } from './netKit';
import { useApp } from '../../state/appStore';
import { TissueAtmosphere } from '../brain/tissue/TissueField';

/**
 * 3D cortical-column view of the Brunel network.
 * - DE excitatory + DI inhibitory network neurons are drawn with morphologies; their colour
 *   comes from a GPU texture of each neuron's last spike time (sim ms).
 * - Axonal connections between drawn neurons are real synapses from the network's
 *   connectivity; a pulse travels along each one and reaches the target exactly when the
 *   model's synaptic delay D elapses after the presynaptic spike.
 * - All other neurons are points that flash when they spike.
 */

const DE = 128;
const DI = 32;
const MAX_EDGES = 1400;

const neuronVS = /* glsl */ `
  attribute float aCell;
  attribute float aType;
  uniform sampler2D uState;
  uniform float uCount;
  uniform float uNow;
  uniform float uSel;
  varying vec3 vN;
  varying vec3 vV;
  varying float vGlow;
  varying float vType;
  varying float vSel;
  varying float vDep;
  void main() {
    vec4 st = texture2D(uState, vec2((aCell + 0.5) / uCount, 0.5));
    float since = uNow - st.r;
    vGlow = since >= 0.0 ? exp(-since / 5.0) : 0.0;
    vDep = clamp(st.g, 0.0, 1.0);
    vType = aType;
    vSel = abs(aCell - uSel) < 0.5 ? 1.0 : 0.0;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const neuronFS = /* glsl */ `
  uniform vec3 uExc;
  uniform vec3 uInh;
  varying vec3 vN;
  varying vec3 vV;
  varying float vGlow;
  varying float vType;
  varying float vSel;
  varying float vDep;
  void main() {
    vec3 n = normalize(vN);
    vec3 v = normalize(vV);
    vec3 base = mix(uExc, uInh, vType);
    float diff = 0.35 + 0.65 * max(dot(n, normalize(vec3(0.4, 0.8, 0.5))), 0.0);
    float rim = pow(1.0 - abs(dot(n, v)), 2.5);
    vec3 hot = mix(vec3(0.75, 1.0, 1.0), vec3(0.9, 0.85, 1.0), vType);
    // brightness follows depolarisation V/θ (model), white flash = spike
    float lvl = 0.2 + 0.85 * vDep * vDep;
  #ifdef GLASS
    // translucent membrane: fresnel rim, dark core; a spike glows warm through the whole cell
    float fres = pow(1.0 - abs(dot(n, v)), 1.7);
    vec3 deep = mix(vec3(0.16, 0.22, 0.84), vec3(0.4, 0.22, 0.86), vType);
    vec3 rimC = mix(vec3(0.8, 0.83, 1.0), vec3(0.9, 0.82, 1.0), vType);
    // many cells overlap additively here, so each one is kept faint
    vec3 col = mix(deep, rimC, fres) * (0.06 + 0.5 * fres) * (0.5 + 0.6 * lvl) * 0.42;
    col += vec3(1.0, 0.8, 0.55) * vGlow * (0.12 + 0.45 * fres);
    col = mix(col, vec3(1.0), vSel * 0.35);
  #else
    vec3 col = base * diff * 0.5 * lvl + base * rim * 0.6 * lvl + hot * vGlow * 1.6;
    col = mix(col, vec3(1.0), vSel * 0.55);
  #endif
    gl_FragColor = vec4(col, 1.0);
  }`;

const edgeVS = /* glsl */ `
  attribute float aPre;
  attribute float aT;
  attribute float aType;
  uniform sampler2D uState;
  uniform float uCount;
  uniform float uNow;
  uniform float uDelay;
  varying float vI;
  varying float vType;
  void main() {
    vec4 st = texture2D(uState, vec2((aPre + 0.5) / uCount, 0.5));
    float since = uNow - st.r;
    float p = since / uDelay; // 0 → leaves the axon hillock, 1 → arrives at the synapse
    float pulse = (since >= 0.0 && p < 1.15) ? exp(-pow((aT - p) / 0.06, 2.0)) : 0.0;
    float trail = (since >= 0.0 && aT < p && p < 2.5) ? 0.25 * exp(-(p - aT) * 3.0) : 0.0;
    vI = pulse + trail;
    vType = aType;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const edgeFS = /* glsl */ `
  uniform vec3 uExc;
  uniform vec3 uInh;
  varying float vI;
  varying float vType;
  void main() {
    vec3 base = mix(uExc, uInh, vType);
    gl_FragColor = vec4(base * (0.45 + 2.5 * vI), 0.13 + 0.87 * vI);
  }`;

// synaptic arrival: a flash at the postsynaptic site exactly D after the presynaptic spike
const arriveVS = /* glsl */ `
  attribute float aPre;
  attribute float aType;
  uniform sampler2D uState;
  uniform float uCount;
  uniform float uNow;
  uniform float uDelay;
  varying float vI;
  varying float vType;
  void main() {
    float since = uNow - texture2D(uState, vec2((aPre + 0.5) / uCount, 0.5)).r;
    float d = since - uDelay;
    vI = (d >= 0.0 && d < 5.0) ? exp(-d / 1.0) : 0.0;
    vType = aType;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = vI > 0.01 ? (40.0 + 60.0 * vI) / -mv.z * 6.0 : 0.0;
    gl_Position = projectionMatrix * mv;
  }`;
const arriveFS = /* glsl */ `
  uniform vec3 uExc;
  uniform vec3 uInh;
  varying float vI;
  varying float vType;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.0, r);
    vec3 c = vType > 0.5 ? vec3(0.85, 0.7, 1.0) : vec3(0.7, 1.0, 1.0);
    gl_FragColor = vec4(c * vI * a * 1.6, a * vI);
  }`;

const NF = 36; // drawn external-input fibres
const MAXP = 700;
const LAYERS: [string, number][] = [
  ['L1', 57],
  ['L2/3 (excitatory cells)', 42],
  ['L4', 30],
  ['L5/6 (excitatory cells)', 15],
];

export function ColumnScene({
  net,
  selected,
  onSelect,
  labels = true,
}: {
  net: { readonly current: BrunelNetwork };
  selected: number;
  onSelect: (i: number) => void;
  labels?: boolean;
}) {
  const n0 = net.current;
  const col = useMemo(() => buildColumnGeometry(DE, DI), []);
  const slotNeuron = useMemo(() => {
    const out = new Int32Array(DE + DI);
    for (let k = 0; k < DE; k++) out[k] = Math.floor((k * n0.NE) / DE);
    for (let k = 0; k < DI; k++) out[DE + k] = n0.NE + Math.floor((k * n0.NI) / DI);
    return out;
  }, [n0]);
  const neuronSlot = useMemo(() => {
    const m = new Map<number, number>();
    slotNeuron.forEach((n, s) => m.set(n, s));
    return m;
  }, [slotNeuron]);

  const stateTex = useMemo(() => {
    const t = new THREE.DataTexture(new Float32Array((DE + DI) * 4).fill(-1e6), DE + DI, 1, THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    return t;
  }, []);
  const uniforms = useMemo(
    () => ({
      uState: { value: stateTex },
      uCount: { value: DE + DI },
      uNow: { value: 0 },
      uSel: { value: -1 },
      uDelay: { value: n0.p.delay },
      uExc: { value: new THREE.Color('#0aa8bb') },
      uInh: { value: new THREE.Color('#8b6cf0') },
    }),
    [stateTex, n0],
  );
  const glass = useApp((s) => s.look) === 'glass';
  const neuronMat = useMemo(
    () =>
      glass
        ? new THREE.ShaderMaterial({
            vertexShader: neuronVS,
            fragmentShader: neuronFS,
            uniforms,
            defines: { GLASS: '' },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            toneMapped: false,
          })
        : new THREE.ShaderMaterial({ vertexShader: neuronVS, fragmentShader: neuronFS, uniforms }),
    [uniforms, glass],
  );
  useEffect(() => () => neuronMat.dispose(), [neuronMat]);
  const edgeMat = useMemo(
    () => new THREE.ShaderMaterial({ vertexShader: edgeVS, fragmentShader: edgeFS, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    [uniforms],
  );

  // real synapses between drawn neurons, as curved axonal paths
  const edges = useMemo(() => {
    const SEG = 14;
    const pairs: [number, number][] = [];
    for (let s = 0; s < DE + DI; s++) {
      const i = slotNeuron[s];
      for (let e = n0.outStart[i]; e < n0.outStart[i + 1]; e++) {
        const t = neuronSlot.get(n0.outTarget[e]);
        if (t !== undefined && t !== s) pairs.push([s, t]);
      }
    }
    // keep a deterministic subsample if there are too many
    const keep = pairs.filter((_, k) => k % Math.max(1, Math.ceil(pairs.length / MAX_EDGES)) === 0);
    const pos = new Float32Array(keep.length * SEG * 2 * 3);
    const aPre = new Float32Array(keep.length * SEG * 2);
    const aT = new Float32Array(keep.length * SEG * 2);
    const aType = new Float32Array(keep.length * SEG * 2);
    let o = 0;
    for (const [a, b] of keep) {
      const p0 = col.axonOut[a];
      const p2 = col.dendIn[b];
      // axons first descend, then arc towards the target
      const c = p0.clone().lerp(p2, 0.5).add(new THREE.Vector3(0, -8 - p0.distanceTo(p2) * 0.15, 0));
      const curve = new THREE.QuadraticBezierCurve3(p0, c, p2);
      for (let k = 0; k < SEG; k++) {
        for (const u of [k / SEG, (k + 1) / SEG]) {
          const p = curve.getPoint(u);
          pos.set([p.x, p.y, p.z], o * 3);
          aPre[o] = a;
          aT[o] = u;
          aType[o] = col.slots[a].exc ? 0 : 1;
          o++;
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aPre', new THREE.BufferAttribute(aPre, 1));
    g.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    g.setAttribute('aType', new THREE.BufferAttribute(aType, 1));
    // one arrival marker per kept synapse, at its postsynaptic site
    const ap = new Float32Array(keep.length * 3);
    const apPre = new Float32Array(keep.length);
    const apType = new Float32Array(keep.length);
    keep.forEach(([a, b], k) => {
      const p = col.dendIn[b];
      ap.set([p.x, p.y, p.z], k * 3);
      apPre[k] = a;
      apType[k] = col.slots[a].exc ? 0 : 1;
    });
    const arrive = new THREE.BufferGeometry();
    arrive.setAttribute('position', new THREE.BufferAttribute(ap, 3));
    arrive.setAttribute('aPre', new THREE.BufferAttribute(apPre, 1));
    arrive.setAttribute('aType', new THREE.BufferAttribute(apType, 1));
    return { g, arrive, count: keep.length, total: pairs.length };
  }, [n0, slotNeuron, neuronSlot, col]);
  const arriveMat = useMemo(
    () => new THREE.ShaderMaterial({ vertexShader: arriveVS, fragmentShader: arriveFS, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    [uniforms],
  );

  // external Poisson input: fibres entering from the white matter to drawn cells
  const fibres = useMemo(() => {
    let s = 99;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const curves: THREE.CatmullRomCurve3[] = [];
    const geos: THREE.BufferGeometry[] = [];
    for (let f = 0; f < NF; f++) {
      const slot = Math.floor((f * (DE + DI)) / NF);
      const end = col.soma[slot].clone().add(new THREE.Vector3(0, -1.2, 0));
      const a = rnd() * Math.PI * 2;
      const r = COL_R * (0.3 + 0.6 * rnd());
      const start = new THREE.Vector3(Math.cos(a) * r, -22, Math.sin(a) * r);
      const mid = new THREE.Vector3((start.x + end.x) / 2 + (rnd() - 0.5) * 6, Math.min(end.y - 4, 2), (start.z + end.z) / 2 + (rnd() - 0.5) * 6);
      const c = new THREE.CatmullRomCurve3([start, mid, end]);
      curves.push(c);
      geos.push(new THREE.BufferGeometry().setFromPoints(c.getPoints(24)));
    }
    const lines = geos.map((g) => new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#c88a3a', transparent: true, opacity: 0.28 })));
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3));
    pg.setDrawRange(0, 0);
    pg.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 80);
    return { curves, lines, pg, f: new Int16Array(MAXP), u: new Float32Array(MAXP).fill(2), acc: new Float32Array(NF), next: { v: 0 } };
  }, [col]);
  const fibreMat = useMemo(
    () => new THREE.PointsMaterial({ size: 0.9, map: glowTexture(), color: '#ffc070', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    [],
  );

  const sprites = useMemo(() => {
    const out: THREE.Sprite[] = [];
    for (const [t, y] of LAYERS) {
      const s = textSprite(t, '#8fc6d8', 0.022);
      s.position.set(-COL_R - 7, y, 0);
      out.push(s);
    }
    const ext = textSprite('External Poisson input (1 particle ≈ 100 input spikes)', '#ffc070', 0.024);
    ext.position.set(0, -25, 0);
    out.push(ext);
    const ln = textSprite('Real synapses · pulse arrives after delay D', '#5fe6f5', 0.024);
    ln.position.set(COL_R + 6, COL_H - 6, 0);
    out.push(ln);
    return out;
  }, []);
  const rateLabel = useMemo(() => liveLabel(1000, 0.028), []);
  useEffect(() => {
    rateLabel.sprite.position.set(0, COL_H + 10, 0);
  }, [rateLabel]);
  const hover = useRef(-1);
  const lastT = useRef(-1);

  // all other neurons as points scattered through the column
  const pts = useMemo(() => {
    const N = n0.N;
    const p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = n0.px[i] * Math.PI * 2;
      const r = COL_R * Math.sqrt(n0.pz[i]);
      p[i * 3] = Math.cos(a) * r;
      p[i * 3 + 1] = 4 + n0.py[i] * (COL_H - 10);
      p[i * 3 + 2] = Math.sin(a) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    return g;
  }, [n0]);

  useEffect(() => {
    uniforms.uSel.value = neuronSlot.get(selected) ?? -1;
  }, [selected, neuronSlot, uniforms]);

  useFrame((_, delta) => {
    const n = net.current;
    const d = stateTex.image.data as Float32Array;
    for (let s = 0; s < DE + DI; s++) {
      d[s * 4] = n.lastSpike[slotNeuron[s]];
      d[s * 4 + 1] = n.silenced[slotNeuron[s]] ? 0 : n.V[slotNeuron[s]] / n.p.theta;
    }
    stateTex.needsUpdate = true;

    // external input particles: spawn rate ∝ C_E·ν_ext in model time (1 particle per 100 input spikes)
    const dtModel = lastT.current < 0 ? 0 : Math.max(0, Math.min(5, n.t - lastT.current));
    lastT.current = n.t;
    const lam = (n.CE * n.p.nuExtHz * 1e-3 * dtModel) / 100;
    const F = fibres;
    for (let f = 0; f < NF; f++) {
      F.acc[f] += lam * (0.5 + Math.random());
      while (F.acc[f] >= 1) {
        F.acc[f] -= 1;
        const k = F.next.v;
        F.next.v = (k + 1) % MAXP;
        F.f[k] = f;
        F.u[k] = 0;
      }
    }
    const pp = (F.pg.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const tmpV = new THREE.Vector3();
    let o = 0;
    for (let k = 0; k < MAXP; k++) {
      if (F.u[k] > 1) continue;
      F.u[k] += delta * 0.6;
      if (F.u[k] > 1) continue;
      F.curves[F.f[k]].getPoint(F.u[k], tmpV);
      pp[o * 3] = tmpV.x;
      pp[o * 3 + 1] = tmpV.y;
      pp[o * 3 + 2] = tmpV.z;
      o++;
    }
    F.pg.setDrawRange(0, o);
    (F.pg.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    const r = n.meanRate(50);
    rateLabel.draw(`ν_E = ${r.E.toFixed(1)} Hz · ν_I = ${r.I.toFixed(1)} Hz · external input C_E·ν_ext = ${((n.CE * n.p.nuExtHz) / 1000).toFixed(1)} kHz per cell`);
    if (hover.current >= 0) netHover.current = neuronInfo(n, hover.current);
    uniforms.uNow.value = n.t;
    uniforms.uDelay.value = n.p.delay;
    const c = pts.getAttribute('color') as THREE.BufferAttribute;
    const arr = c.array as Float32Array;
    for (let i = 0; i < n.N; i++) {
      const since = n.t - n.lastSpike[i];
      const f = since < 10 ? Math.exp(-since / 3) : 0;
      const exc = i < n.NE;
      arr[i * 3] = (exc ? 0.03 : 0.12) + f * 0.8;
      arr[i * 3 + 1] = (exc ? 0.18 : 0.08) + f * 0.9;
      arr[i * 3 + 2] = (exc ? 0.22 : 0.25) + f * 0.9;
    }
    c.needsUpdate = true;
  });

  const rings = useMemo(() => [4, 26, 34, 50, COL_H], []);

  return (
    <>
      {glass ? (
        <>
          <color attach="background" args={['#02040c']} />
          <TissueAtmosphere center={[0, COL_H / 2, 0]} scale={1} />
        </>
      ) : (
        <color attach="background" args={['#04060a']} />
      )}
      <mesh
        geometry={col.geometry}
        material={neuronMat}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          if (e.delta > 5 || e.faceIndex == null) return;
          e.stopPropagation();
          const r = col.ranges.find((x) => e.faceIndex! >= x.start && e.faceIndex! < x.end);
          if (r) onSelect(slotNeuron[r.slot]);
        }}
        onPointerMove={(e: ThreeEvent<PointerEvent>) => {
          if (e.faceIndex == null) return;
          e.stopPropagation();
          const r = col.ranges.find((x) => e.faceIndex! >= x.start && e.faceIndex! < x.end);
          hover.current = r ? slotNeuron[r.slot] : -1;
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          hover.current = -1;
          netHover.current = null;
          document.body.style.cursor = '';
        }}
      />
      <lineSegments geometry={edges.g} material={edgeMat} raycast={() => null} />
      <points geometry={edges.arrive} material={arriveMat} raycast={() => null} />
      {fibres.lines.map((l, i) => (
        <primitive key={i} object={l} raycast={() => null} />
      ))}
      <points geometry={fibres.pg} material={fibreMat} raycast={() => null} />
      <mesh position={[0, -1, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[0, COL_R + 0.7, 96]} />
        <meshBasicMaterial color="#1b2a33" transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {labels && sprites.map((s, i) => <primitive key={`s${i}`} object={s} />)}
      <primitive object={rateLabel.sprite} />
      <points geometry={pts} raycast={() => null}>
        <pointsMaterial vertexColors size={0.35} transparent opacity={0.9} depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      {rings.map((y) => (
        <mesh key={y} position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <ringGeometry args={[COL_R + 0.6, COL_R + 0.75, 96]} />
          <meshBasicMaterial color="#2a6f80" transparent opacity={0.5} side={THREE.DoubleSide} />
        </mesh>
      ))}
      <mesh position={[0, COL_H / 2, 0]} raycast={() => null}>
        <cylinderGeometry args={[COL_R + 0.7, COL_R + 0.7, COL_H, 96, 1, true]} />
        <meshBasicMaterial color="#3ee0f0" transparent opacity={0.025} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <OrbitControls makeDefault enableDamping target={[0, COL_H / 2 - 8, 0]} minDistance={8} maxDistance={220} />
    </>
  );
}

export const COLUMN_INFO = { DE, DI, MAX_EDGES, NF };
