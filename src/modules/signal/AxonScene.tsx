import { OrbitControls } from '@react-three/drei';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COMP_INTERNODE, Cable } from '../../sim/hh/cable';

type OrbitImpl = { target: THREE.Vector3; update: () => void };

/**
 * 3D view of the simulated axon.
 *
 * Driven by the model (computed every frame from the HH cable):
 *  - membrane colour and glow = V at each compartment (interpolated between compartment centres)
 *  - channel states: each drawn channel is re-sampled from its compartment's open probability
 *    (Na⁺: open m³h, inactivated 1−h; K⁺: open n⁴); blocked fraction = TTX/TEA slider
 *  - ion flux particles: emitted only through channels currently drawn open, at a rate ∝ computed current density
 *  - local-circuit arrows: axial current G_ax·(V_i − V_i+1) between compartments
 *  - membrane charge: ± density ∝ C_m·|V| (so myelinated internodes carry almost none)
 *  - space–time surface: V(x, t) history
 *
 * Illustrative: protein shapes, channel positions and counts, ion clouds, interior organelles,
 * vesicle transport and the Na⁺/K⁺ pump (not part of the HH model).
 */

const LEN = 30; // scene units for the full axon length
const NODE_VIS_UM = 300; // visible width given to 1 µm nodes of Ranvier

export interface AxonView {
  cutaway: boolean;
  channels: boolean;
  ions: boolean;
  clouds: boolean;
  currents: boolean;
  charges: boolean;
  interior: boolean;
  surface: boolean;
  labels: boolean;
}
export type AxonCam = 'overview' | 'membrane' | 'inside' | 'node' | 'surface' | 'follow';

export const DEFAULT_AXON_VIEW: AxonView = {
  cutaway: false,
  channels: true,
  ions: true,
  clouds: true,
  currents: true,
  charges: false,
  interior: true,
  surface: true,
  labels: true,
};

export const axonHover: { current: string | null } = { current: null };

/* ------------------------------------------------------------------ helpers */

const VCOL_GLSL = /* glsl */ `
vec3 vcol(float v) {
  float t = clamp((v + 85.0) / 125.0, 0.0, 1.0);
  if (t < 0.35) return vec3(0.12 + t * 0.2, 0.1 + t * 0.6, 0.35 + t * 0.6);
  if (t < 0.7) { float u = (t - 0.35) / 0.35; return vec3(0.19 - 0.1 * u, 0.31 + 0.6 * u, 0.56 + 0.4 * u); }
  float u = (t - 0.7) / 0.3; return vec3(0.09 + 0.91 * u, 0.91 + 0.09 * u, 0.96 + 0.04 * u);
}`;

function voltageColor(v: number, out: THREE.Color) {
  const t = Math.max(0, Math.min(1, (v + 85) / 125));
  if (t < 0.35) return out.setRGB(0.12 + t * 0.2, 0.1 + t * 0.6, 0.35 + t * 0.6);
  if (t < 0.7) {
    const u = (t - 0.35) / 0.35;
    return out.setRGB(0.19 - 0.1 * u, 0.31 + 0.6 * u, 0.56 + 0.4 * u);
  }
  const u = (t - 0.7) / 0.3;
  return out.setRGB(0.09 + 0.91 * u, 0.91 + 0.09 * u, 0.96 + 0.04 * u);
}

function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function glyphTexture(kind: 'dot' | 'plus' | 'minus') {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  if (kind === 'dot') {
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.45, 'rgba(255,255,255,0.85)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
  } else {
    g.fillStyle = '#fff';
    g.fillRect(12, 26, 40, 12);
    if (kind === 'plus') g.fillRect(26, 12, 12, 40);
  }
  return new THREE.CanvasTexture(c);
}

function textSprite(text: string, color: string, height: number, bg = false) {
  const size = 40;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = `500 ${size}px "IBM Plex Sans", sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + 28;
  c.width = w;
  c.height = size + 22;
  if (bg) {
    ctx.fillStyle = 'rgba(6,10,18,0.78)';
    ctx.beginPath();
    ctx.roundRect(0, 0, w, c.height, 10);
    ctx.fill();
  }
  ctx.font = `500 ${size}px "IBM Plex Sans", sans-serif`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 14, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // constant on-screen size: `height` is a fraction of the view height at unit distance
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, sizeAttenuation: false }));
  s.scale.set((w / c.height) * height, height, 1);
  s.renderOrder = 20;
  return s;
}

/* ------------------------------------------------------------------ layout */

interface Layout {
  my: boolean;
  R: number; // axon radius
  S: number; // protein / detail scale
  outerR: number; // outer radius incl. myelin
  edges: number[];
  xs: number[];
  nodeIdx: number[];
  runs: [number, number][]; // myelinated internode runs, scene x
  compAt: (x: number) => number;
  radiusAt: (x: number) => number;
}

function makeLayout(c: Cable): Layout {
  const my = c.preset.myelinated;
  const R = my ? 0.34 : 1.0;
  const S = my ? 0.42 : 0.72;
  const w = Array.from(c.len, (l, i) => (my && c.kind[i] !== COMP_INTERNODE ? NODE_VIS_UM : l));
  const total = w.reduce((a, b) => a + b, 0);
  const edges = [-LEN / 2];
  for (const wi of w) edges.push(edges[edges.length - 1] + (wi / total) * LEN);
  const xs = w.map((_, i) => (edges[i] + edges[i + 1]) / 2);
  const nodeIdx: number[] = [];
  for (let i = 0; i < c.n; i++) if (my && c.kind[i] !== COMP_INTERNODE) nodeIdx.push(i);
  const runs: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= c.n; i++) {
    const isIn = i < c.n && c.kind[i] === COMP_INTERNODE;
    if (isIn && start < 0) start = i;
    if (!isIn && start >= 0) {
      runs.push([edges[start], edges[i]]);
      start = -1;
    }
  }
  const compAt = (x: number) => {
    if (x <= xs[0]) return 0;
    if (x >= xs[xs.length - 1]) return xs.length - 1;
    let lo = 0;
    let hi = xs.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    return lo + (x - xs[lo]) / (xs[hi] - xs[lo]);
  };
  const radiusAt = (x: number) => {
    if (!my) return R;
    let r = R;
    for (const i of nodeIdx) {
      const hw = (edges[i + 1] - edges[i]) / 2;
      const d = Math.abs(x - xs[i]);
      if (d > hw * 2) continue;
      const t = Math.min(1, Math.max(0, (d - hw * 0.5) / (hw * 1.4)));
      r = Math.min(r, R * (0.8 + 0.2 * t * t * (3 - 2 * t)));
    }
    return r;
  };
  return { my, R, S, outerR: my ? R * 2.15 : R, edges, xs, nodeIdx, runs, compAt, radiusAt };
}

/* ------------------------------------------------------------------ materials */

/** MeshStandardMaterial whose diffuse colour is the model voltage sampled from a data texture. */
function voltageMaterial(tex: THREE.DataTexture, n: number, o: { shade?: number; pattern?: number; emissive?: number; side?: THREE.Side; key: string }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0, side: o.side ?? THREE.FrontSide });
  const shade = (o.shade ?? 1).toFixed(3);
  const emis = (o.emissive ?? 0.35).toFixed(3);
  const pat = (o.pattern ?? 0).toFixed(3);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uV = { value: tex };
    sh.uniforms.uN = { value: n };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aComp;\nattribute vec2 aSurf;\nvarying float vComp;\nvarying vec2 vSurf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvComp = aComp;\nvSurf = aSurf;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uV;\nuniform float uN;\nvarying float vComp;\nvarying vec2 vSurf;\n${VCOL_GLSL}`)
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        /* glsl */ `
        float i0 = floor(vComp);
        float fr = vComp - i0;
        float va = texture2D(uV, vec2((i0 + 0.5) / uN, 0.5)).r;
        float vb = texture2D(uV, vec2((min(i0 + 1.0, uN - 1.0) + 0.5) / uN, 0.5)).r;
        float vm = mix(va, vb, fr);
        vec3 dc = vcol(vm) * ${shade};
        if (${pat} > 0.0) {
          // lipid head-group texture, fades out when the pattern would alias
          vec2 q = vSurf * ${pat};
          vec2 g = fract(q + vec2(0.5 * floor(q.y), 0.0)) - 0.5;
          float fw = fwidth(q.x) + fwidth(q.y);
          float dots = smoothstep(0.48, 0.18, length(g));
          dc *= mix(1.0, 0.78 + 0.3 * dots, 1.0 - smoothstep(0.25, 0.7, fw));
        }
        vec4 diffuseColor = vec4(dc, opacity);`,
      )
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += vcol(vm) * ${emis} * (0.25 + smoothstep(-62.0, 20.0, vm));`);
  };
  m.customProgramCacheKey = () => `volt-${o.key}-${shade}-${emis}-${pat}`;
  return m;
}

function channelMaterial(base: string, glow: string, key: string, rest: [number, number, number], plug: [number, number, number]) {
  const m = new THREE.MeshStandardMaterial({ color: base, roughness: 0.38, metalness: 0.05 });
  const g = new THREE.Color(glow);
  const v3 = (a: number[]) => `vec3(${a.map((x) => x.toFixed(4)).join(',')})`;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 aSub;\nattribute float aPart;\nattribute float iOpen;\nattribute float iInact;\nattribute float iBlock;\nvarying float vOpen;\nvarying float vInact;\nvarying float vPart;',
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vOpen = iOpen; vInact = iInact; vPart = aPart;
        if (aPart < 0.5) { transformed.xy += aSub.xy * iOpen * 0.022; transformed.z += aSub.z * iOpen; }
        else if (aPart < 1.5) { transformed += mix(${v3(rest)}, ${v3(plug)}, iInact); }
        else { transformed *= iBlock; }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vOpen;\nvarying float vInact;\nvarying float vPart;')
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        /* glsl */ `vec3 dc = diffuse;
        if (vPart > 1.5) dc = vec3(0.85, 0.12, 0.2);
        else if (vPart > 0.5) dc = vec3(0.72, 0.74, 0.8);
        else dc = mix(diffuse * (0.75 + 0.5 * vOpen), vec3(0.36, 0.37, 0.42), vInact * 0.75);
        vec4 diffuseColor = vec4(dc, opacity);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>\nif (vPart < 0.5) totalEmissiveRadiance += vec3(${g.r.toFixed(3)},${g.g.toFixed(3)},${g.b.toFixed(3)}) * vOpen * 1.4;\nif (vPart > 1.5) totalEmissiveRadiance += vec3(0.4,0.02,0.05);`,
      );
  };
  m.customProgramCacheKey = () => `chan-${key}`;
  return m;
}

/* ------------------------------------------------------------------ geometry */

function tubeGeometry(L: Layout, rFn: (x: number) => number, rings: number, radial: number, x0 = -LEN / 2, x1 = LEN / 2) {
  const pos: number[] = [];
  const nor: number[] = [];
  const comp: number[] = [];
  const surf: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const x = x0 + (i / rings) * (x1 - x0);
    const r = rFn(x);
    const cp = L.compAt(x);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      pos.push(x, Math.cos(a) * r, Math.sin(a) * r);
      nor.push(0, Math.cos(a), Math.sin(a));
      comp.push(cp);
      surf.push(x, a * L.R);
    }
  }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = (i + 1) * (radial + 1) + j;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aComp', new THREE.Float32BufferAttribute(comp, 1));
  g.setAttribute('aSurf', new THREE.Float32BufferAttribute(surf, 2));
  g.setIndex(idx);
  return g;
}

/** flat strips where the cut-away plane (z = 0) slices the membrane: shows its thickness */
function cutEdgeGeometry(L: Layout, rings: number, thick: number) {
  const pos: number[] = [];
  const nor: number[] = [];
  const comp: number[] = [];
  const surf: number[] = [];
  const idx: number[] = [];
  let base = 0;
  for (const side of [1, -1]) {
    for (let i = 0; i <= rings; i++) {
      const x = -LEN / 2 + (i / rings) * LEN;
      const r = L.radiusAt(x);
      const cp = L.compAt(x);
      for (const rr of [r, r - thick]) {
        pos.push(x, side * rr, -0.002);
        nor.push(0, 0, 1);
        comp.push(cp);
        surf.push(x, rr);
      }
    }
    for (let i = 0; i < rings; i++) {
      const a = base + i * 2;
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    base += (rings + 1) * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aComp', new THREE.Float32BufferAttribute(comp, 1));
  g.setAttribute('aSurf', new THREE.Float32BufferAttribute(surf, 2));
  g.setIndex(idx);
  return g;
}

function endCapGeometry(L: Layout, thick: number) {
  const list: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * (LEN / 2);
    const r = L.radiusAt(x);
    const ring = new THREE.RingGeometry(r - thick, r, 64, 1);
    ring.rotateY((side * Math.PI) / 2);
    ring.translate(x, 0, 0);
    const n = ring.getAttribute('position').count;
    ring.setAttribute('aComp', new THREE.Float32BufferAttribute(new Array(n).fill(L.compAt(x)), 1));
    ring.setAttribute('aSurf', new THREE.Float32BufferAttribute(new Array(n * 2).fill(0), 2));
    ring.deleteAttribute('uv');
    list.push(ring);
  }
  return mergeGeometries(list)!;
}

/** Nav: 4 homologous domains + inactivation particle (IFM "ball") + toxin site. Kv: tetramer + T1 domain. */
function channelGeometry(kind: 'na' | 'k', lod: 0 | 1 = 0) {
  const lo = lod === 1;
  const parts: THREE.BufferGeometry[] = [];
  const tag = (g: THREE.BufferGeometry, part: number, sub: [number, number, number]) => {
    const n = g.getAttribute('position').count;
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1));
    g.setAttribute('aSub', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => sub[i % 3]), 3));
    g.deleteAttribute('uv');
    parts.push(g);
  };
  const domR = kind === 'na' ? 0.034 : 0.03;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    // pore domain (S5–S6), spans the bilayer
    const pore = new THREE.CapsuleGeometry(domR, 0.13, lo ? 1 : 2, lo ? 4 : 7);
    pore.rotateX(Math.PI / 2);
    pore.translate(dx * 0.044, dy * 0.044, 0.005);
    tag(pore, 0, [dx, dy, 0]);
    // voltage sensor (S1–S4) — moves outward with activation
    const vs = new THREE.CapsuleGeometry(domR * 0.6, 0.08, 1, lo ? 3 : 6);
    vs.rotateX(Math.PI / 2);
    vs.translate(dx * 0.092, dy * 0.092, 0.015);
    tag(vs, 0, [dx * 0.8, dy * 0.8, 0.02]);
  }
  if (kind === 'na') {
    const ball = new THREE.SphereGeometry(0.024, lo ? 4 : 8, lo ? 3 : 6);
    tag(ball, 1, [0, 0, 0]);
    if (!lo) {
      const linker = new THREE.CylinderGeometry(0.008, 0.008, 0.07, 4);
      linker.rotateZ(Math.PI / 2);
      linker.translate(0.05, 0, -0.1);
      tag(linker, 0, [0, 0, 0]);
    }
  } else {
    const t1 = new THREE.SphereGeometry(0.05, lo ? 5 : 9, lo ? 3 : 6);
    t1.scale(1, 1, 0.7);
    t1.translate(0, 0, -0.12);
    tag(t1, 0, [0, 0, 0]);
  }
  const tox = new THREE.SphereGeometry(0.03, lo ? 3 : 5, lo ? 2 : 3);
  tox.translate(0, 0, 0.1);
  tag(tox, 2, [0, 0, 0]);
  return mergeGeometries(parts)!;
}

function pumpGeometry() {
  const a = new THREE.SphereGeometry(0.07, 10, 7);
  a.scale(1, 0.85, 1.7);
  const b = new THREE.SphereGeometry(0.04, 8, 6);
  b.scale(1, 1, 0.8);
  b.translate(0.055, 0, 0.09);
  a.deleteAttribute('uv');
  b.deleteAttribute('uv');
  return mergeGeometries([a, b])!;
}

function arrowGeometry() {
  const shaft = new THREE.CylinderGeometry(0.035, 0.035, 0.72, 8);
  shaft.rotateZ(-Math.PI / 2);
  shaft.translate(0.36, 0, 0);
  const head = new THREE.ConeGeometry(0.1, 0.28, 12);
  head.rotateZ(-Math.PI / 2);
  head.translate(0.86, 0, 0);
  shaft.deleteAttribute('uv');
  head.deleteAttribute('uv');
  return mergeGeometries([shaft, head])!;
}

/** shared by the custom raycasts so that cut-away parts are not picked */
const clipRef = { on: false };

/** analytic ray–cylinder pick for the membrane (≈ 75k triangles would otherwise be tested per pointer move) */
function membraneRaycast(this: THREE.Mesh, L: Layout, raycaster: THREE.Raycaster, hits: THREE.Intersection[]) {
  const { origin: o, direction: d } = raycaster.ray;
  const a = d.y * d.y + d.z * d.z;
  if (a < 1e-9) return;
  const R = L.R;
  const b = 2 * (o.y * d.y + o.z * d.z);
  const c = o.y * o.y + o.z * o.z - R * R;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return;
  const sq = Math.sqrt(disc);
  for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
    if (t <= 0) continue;
    const p = raycaster.ray.at(t, new THREE.Vector3());
    if (Math.abs(p.x) > LEN / 2) continue;
    if (clipRef.on && p.z > 0.001) continue;
    hits.push({ distance: t, point: p, object: this } as THREE.Intersection);
    return;
  }
}

/* ------------------------------------------------------------------ channel model-to-picture */

interface Channels {
  kind: 'na' | 'k';
  count: number;
  comp: Int32Array;
  pos: Float32Array; // xyz
  nrm: Float32Array; // outward normal
  block: Float32Array; // random 0..1 compared with block fraction
  state: Uint8Array; // 0 closed 1 open 2 inactivated 3 blocked
  dwell: Float32Array;
  open: THREE.InstancedBufferAttribute;
  inact: THREE.InstancedBufferAttribute;
  blk: THREE.InstancedBufferAttribute;
  byComp: number[][];
  mesh: THREE.InstancedMesh;
  lods: [THREE.BufferGeometry, THREE.BufferGeometry]; // [detailed, far]
}

function placeMembraneProteins(L: Layout, cable: Cable) {
  const rnd = seeded(L.my ? 91 : 17);
  type P = { x: number; a: number; comp: number; r: number };
  const na: P[] = [];
  const k: P[] = [];
  const pump: P[] = [];
  const put = (x: number, a: number, pNa: number, pK: number, pPump: number) => {
    const u = rnd();
    const comp = Math.round(L.compAt(x));
    if (cable.kind[comp] === COMP_INTERNODE) return;
    const r = L.radiusAt(x);
    const p = { x, a, comp, r };
    if (u < pNa) na.push(p);
    else if (u < pNa + pK) k.push(p);
    else if (u < pNa + pK + pPump) pump.push(p);
  };
  if (!L.my) {
    const d = 0.21;
    const nA = Math.round((Math.PI * 2 * L.R) / d);
    for (let x = -LEN / 2 + 0.15; x < LEN / 2 - 0.1; x += d)
      for (let j = 0; j < nA; j++) put(x + (rnd() - 0.5) * d * 0.8, ((j + (rnd() - 0.5) * 0.8) / nA) * Math.PI * 2, 0.4, 0.17, 0.05);
  } else {
    const d = 0.072;
    for (const i of L.nodeIdx) {
      const hw = (L.edges[i + 1] - L.edges[i]) / 2;
      const nA = Math.round((Math.PI * 2 * L.R * 0.8) / d);
      for (let x = L.xs[i] - hw * 0.85; x <= L.xs[i] + hw * 0.85; x += d)
        for (let j = 0; j < nA; j++) put(x + (rnd() - 0.5) * d * 0.4, ((j + (rnd() - 0.5) * 0.5) / nA) * Math.PI * 2, 0.62, 0.22, 0.04);
    }
  }
  return { na, k, pump };
}

function buildChannels(kind: 'na' | 'k', list: { x: number; a: number; comp: number; r: number }[], L: Layout, n: number, lods: [THREE.BufferGeometry, THREE.BufferGeometry], mat: THREE.Material): Channels {
  const count = list.length;
  const open = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  const inact = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  const blk = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  open.setUsage(THREE.DynamicDrawUsage);
  inact.setUsage(THREE.DynamicDrawUsage);
  blk.setUsage(THREE.DynamicDrawUsage);
  for (const g of lods) {
    g.setAttribute('iOpen', open);
    g.setAttribute('iInact', inact);
    g.setAttribute('iBlock', blk);
  }
  const mesh = new THREE.InstancedMesh(lods[0], mat, Math.max(1, count));
  mesh.count = count;
  const rnd = seeded(kind === 'na' ? 7 : 11);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const nv = new THREE.Vector3();
  const pv = new THREE.Vector3();
  const sv = new THREE.Vector3(L.S, L.S, L.S);
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  const comp = new Int32Array(count);
  const byComp: number[][] = Array.from({ length: n }, () => []);
  list.forEach((p, i) => {
    nv.set(0, Math.cos(p.a), Math.sin(p.a));
    pv.set(p.x, nv.y * p.r, nv.z * p.r);
    q.setFromUnitVectors(zAxis, nv);
    q2.setFromAxisAngle(zAxis, rnd() * Math.PI * 2);
    q.multiply(q2);
    m4.compose(pv, q, sv);
    mesh.setMatrixAt(i, m4);
    pos.set([pv.x, pv.y, pv.z], i * 3);
    nrm.set([nv.x, nv.y, nv.z], i * 3);
    comp[i] = p.comp;
    byComp[p.comp].push(i);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  const block = new Float32Array(count);
  for (let i = 0; i < count; i++) block[i] = rnd();
  // cheap picking: ray vs. one bounding sphere per channel (instead of every triangle of every instance)
  const pr = (0.1 * L.S) ** 2;
  const tp = new THREE.Vector3();
  mesh.raycast = (raycaster, hits) => {
    const ray = raycaster.ray;
    let best = -1;
    let bt = Infinity;
    for (let i = 0; i < count; i++) {
      tp.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      const t = tp.sub(ray.origin).dot(ray.direction);
      if (t <= 0 || t >= bt) continue;
      tp.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      if (ray.distanceSqToPoint(tp) < pr && (!clipRef.on || pos[i * 3 + 2] <= 0.02)) {
        best = i;
        bt = t;
      }
    }
    if (best >= 0) hits.push({ distance: bt, point: ray.at(bt, new THREE.Vector3()), object: mesh, instanceId: best } as THREE.Intersection);
  };
  return { kind, count, comp, pos, nrm, block, state: new Uint8Array(count), dwell: new Float32Array(count), open, inact, blk, byComp, mesh, lods };
}

/* ------------------------------------------------------------------ scene */

interface Props {
  cable: { readonly current: Cable };
  electrodes: number[];
  view: AxonView;
  cam: AxonCam;
  camNonce: number;
  block: { na: number; k: number };
}

export function AxonScene({ cable, electrodes, view, cam, camNonce, block }: Props) {
  const c0 = cable.current!;
  const L = useMemo(() => makeLayout(c0), [c0]);
  const n = c0.n;
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    gl.localClippingEnabled = true;
  }, [gl]);

  const clipPlanes = useMemo(() => [new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)], []);
  const noClip = useMemo<THREE.Plane[]>(() => [], []);
  const clipping = view.cutaway ? clipPlanes : noClip;
  clipRef.on = view.cutaway;
  const memRaycast = useMemo(
    () =>
      function (this: THREE.Mesh, rc: THREE.Raycaster, hits: THREE.Intersection[]) {
        membraneRaycast.call(this, L, rc, hits);
      },
    [L],
  );

  /* model → texture (R = V, G = m³h, B = h, A = n⁴) */
  const vTex = useMemo(() => {
    const t = new THREE.DataTexture(new Float32Array(n * 4), n, 1, THREE.RGBAFormat, THREE.FloatType);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    return t;
  }, [n]);

  const thick = L.R * 0.075;
  const rings = L.my ? 1100 : 520;
  const geos = useMemo(() => {
    const outer = tubeGeometry(L, L.radiusAt, rings, 72);
    const inner = tubeGeometry(L, (x) => L.radiusAt(x) - thick, rings, 72);
    const cut = cutEdgeGeometry(L, rings, thick);
    const caps = endCapGeometry(L, thick);
    return { outer, inner, cut, caps };
  }, [L, rings, thick]);

  const mats = useMemo(
    () => ({
      outer: voltageMaterial(vTex, n, { pattern: L.my ? 32 : 15, emissive: 0.38, side: THREE.DoubleSide, key: 'outer' }),
      inner: voltageMaterial(vTex, n, { shade: 0.55, emissive: 0.2, side: THREE.DoubleSide, key: 'inner' }),
      cut: voltageMaterial(vTex, n, { shade: 1.25, emissive: 0.6, side: THREE.DoubleSide, key: 'cut' }),
    }),
    [vTex, n, L.my],
  );
  const xray = view.currents && !view.cutaway;
  useEffect(() => {
    for (const m of [mats.outer, mats.inner, mats.cut]) m.clippingPlanes = clipping;
    mats.outer.transparent = xray;
    mats.outer.opacity = xray ? 0.42 : 1;
    mats.outer.depthWrite = !xray;
    mats.outer.needsUpdate = true;
  }, [mats, clipping, xray]);

  /* ---------------- membrane proteins */
  const proteins = useMemo(() => placeMembraneProteins(L, c0), [L, c0]);
  const chanMats = useMemo(
    () => ({
      na: channelMaterial('#c27a1a', '#ffb547', 'na', [0.085, 0, -0.1], [0, 0, -0.078]),
      k: channelMaterial('#6a4fc0', '#b18cff', 'k', [0, 0, 0], [0, 0, 0]),
      pump: new THREE.MeshStandardMaterial({ color: '#2fae5a', roughness: 0.5, emissive: '#0c3a1c', emissiveIntensity: 0.6 }),
    }),
    [],
  );
  const chans = useMemo(() => {
    const na = buildChannels('na', proteins.na, L, n, [channelGeometry('na'), channelGeometry('na', 1)], chanMats.na);
    const k = buildChannels('k', proteins.k, L, n, [channelGeometry('k'), channelGeometry('k', 1)], chanMats.k);
    return { na, k };
  }, [proteins, L, n, chanMats]);
  const pumpMesh = useMemo(() => {
    const list = proteins.pump;
    const mesh = new THREE.InstancedMesh(pumpGeometry(), chanMats.pump, Math.max(1, list.length));
    mesh.count = list.length;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const nv = new THREE.Vector3();
    const rnd = seeded(5);
    list.forEach((p, i) => {
      nv.set(0, Math.cos(p.a), Math.sin(p.a));
      q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nv);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rnd() * 6.28));
      m4.compose(new THREE.Vector3(p.x, nv.y * p.r, nv.z * p.r), q, new THREE.Vector3(L.S, L.S, L.S));
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
    return mesh;
  }, [proteins, chanMats, L]);
  useEffect(() => {
    for (const m of [chanMats.na, chanMats.k, chanMats.pump]) {
      m.clippingPlanes = clipping;
      m.needsUpdate = true;
    }
  }, [chanMats, clipping]);

  /* ---------------- myelin */
  const myelin = useMemo(() => {
    if (!L.my) return null;
    const inner: THREE.BufferGeometry[] = [];
    const outerL: THREE.BufferGeometry[] = [];
    const nuclei: THREE.BufferGeometry[] = [];
    const NL = 6;
    const rnd = seeded(3);
    for (const [x0, x1] of L.runs) {
      for (let k = 0; k < NL; k++) {
        const rk = L.R * (1.12 + (k * (2.15 - 1.12)) / (NL - 1));
        const inset = (NL - 1 - k) * 0.028 + 0.015; // outer lamellae reach closer to the node (paranodal loops)
        const ry = 0.05 + k * 0.012;
        const prof: THREE.Vector2[] = [];
        const r0 = L.R * 1.02;
        for (let t = 0; t <= 8; t++) {
          const u = (t / 8) * (Math.PI / 2);
          prof.push(new THREE.Vector2(r0 + (rk - r0) * Math.sin(u), x0 + inset + ry * (1 - Math.cos(u))));
        }
        for (let t = 8; t >= 0; t--) {
          const u = (t / 8) * (Math.PI / 2);
          prof.push(new THREE.Vector2(r0 + (rk - r0) * Math.sin(u), x1 - inset - ry * (1 - Math.cos(u))));
        }
        const g = new THREE.LatheGeometry(prof, 48);
        g.rotateZ(-Math.PI / 2);
        g.deleteAttribute('uv');
        (k === NL - 1 ? outerL : inner).push(g);
      }
      const nuc = new THREE.SphereGeometry(1, 20, 14);
      nuc.scale(0.16, L.R * 0.42, L.R * 0.6);
      const a = rnd() * Math.PI * 2;
      nuc.translate((x0 + x1) / 2 + (rnd() - 0.5) * 0.2, 0, 0);
      nuc.translate(0, Math.cos(a) * L.R * 2.2, Math.sin(a) * L.R * 2.2);
      nuc.deleteAttribute('uv');
      nuclei.push(nuc);
    }
    return { inner: mergeGeometries(inner)!, outer: mergeGeometries(outerL)!, nuclei: mergeGeometries(nuclei)! };
  }, [L]);
  const myelinMats = useMemo(
    () => ({
      inner: new THREE.MeshPhysicalMaterial({ color: '#dfe7f2', transparent: true, opacity: 0.1, roughness: 0.3, side: THREE.DoubleSide, depthWrite: false }),
      outer: new THREE.MeshPhysicalMaterial({ color: '#eef3fa', transparent: true, opacity: 0.26, roughness: 0.15, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }),
      nuc: new THREE.MeshStandardMaterial({ color: '#8b6cf0', roughness: 0.6, emissive: '#2a1c60', emissiveIntensity: 0.5 }),
    }),
    [],
  );
  useEffect(() => {
    for (const m of Object.values(myelinMats)) {
      m.clippingPlanes = clipping;
      m.needsUpdate = true;
    }
  }, [myelinMats, clipping]);

  /* ---------------- interior: microtubules, neurofilaments, mitochondria, transport vesicles */
  const interior = useMemo(() => {
    const rnd = seeded(29);
    const rIn = (L.my ? L.R * 0.8 : L.R) * 0.78;
    const tracks: { y: number; z: number }[] = [];
    const nT = L.my ? 10 : 26;
    while (tracks.length < nT) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * rIn;
      const y = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (tracks.every((t) => Math.hypot(t.y - y, t.z - z) > rIn * 0.18)) tracks.push({ y, z });
    }
    const mtR = 0.0135 * (L.my ? 0.6 : 1);
    const segs: { x0: number; x1: number; y: number; z: number }[] = [];
    for (const t of tracks) {
      let x = -LEN / 2 + rnd() * 2;
      while (x < LEN / 2) {
        const len = 3 + rnd() * 6;
        segs.push({ x0: x, x1: Math.min(LEN / 2, x + len), y: t.y, z: t.z });
        x += len + 0.15 + rnd() * 0.5;
      }
    }
    const mt = new THREE.InstancedMesh(new THREE.CylinderGeometry(mtR, mtR, 1, 7, 1, true).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#6fd6c8', roughness: 0.5, emissive: '#0d3a36', emissiveIntensity: 0.7 }), segs.length);
    const m4 = new THREE.Matrix4();
    segs.forEach((s, i) => {
      m4.makeScale(s.x1 - s.x0, 1, 1).setPosition((s.x0 + s.x1) / 2, s.y, s.z);
      mt.setMatrixAt(i, m4);
    });
    // neurofilaments: thin wavy lines
    const nf: number[] = [];
    const nNF = L.my ? 22 : 60;
    for (let k = 0; k < nNF; k++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * rIn * 1.05;
      const ph = rnd() * 6.28;
      let px = -LEN / 2;
      let py = Math.cos(a) * r;
      let pz = Math.sin(a) * r;
      for (let x = -LEN / 2 + 0.25; x <= LEN / 2; x += 0.25) {
        const y = Math.cos(a) * r + Math.sin(x * 1.7 + ph) * rIn * 0.04;
        const z = Math.sin(a) * r + Math.cos(x * 1.3 + ph) * rIn * 0.04;
        nf.push(px, py, pz, x, y, z);
        px = x;
        py = y;
        pz = z;
      }
    }
    const nfGeo = new THREE.BufferGeometry();
    nfGeo.setAttribute('position', new THREE.Float32BufferAttribute(nf, 3));
    // mitochondria (with cristae folds as a ribbed scale)
    const mitoGeo = new THREE.CapsuleGeometry(1, 1, 6, 14);
    {
      const p = mitoGeo.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        const k = 1 + 0.06 * Math.sin(y * 22);
        p.setX(i, p.getX(i) * k);
        p.setZ(i, p.getZ(i) * k);
      }
      mitoGeo.computeVertexNormals();
      mitoGeo.rotateZ(Math.PI / 2);
    }
    const nM = L.my ? 14 : 30;
    const mito = new THREE.InstancedMesh(mitoGeo, new THREE.MeshStandardMaterial({ color: '#e0508f', roughness: 0.55, emissive: '#3a0c22', emissiveIntensity: 0.6 }), nM);
    const sR = L.my ? 0.55 : 1;
    let mitoAnchor = new THREE.Vector3();
    let bestMito = Infinity;
    for (let i = 0; i < nM; i++) {
      const a = rnd() * Math.PI * 2;
      const r = rIn * (0.55 + rnd() * 0.35);
      const rad = 0.075 * sR * (0.8 + rnd() * 0.4);
      const len = (0.35 + rnd() * 0.5) * sR;
      const p = new THREE.Vector3(-LEN / 2 + 0.6 + rnd() * (LEN - 1.2), Math.cos(a) * r, Math.sin(a) * r);
      // mitochondria are elongated along the axon (geometry axis already along x)
      m4.compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 6.28, (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.4)), new THREE.Vector3(rad + len / 2, rad, rad));
      mito.setMatrixAt(i, m4);
      const score = Math.abs(p.x - 3) + (p.z > -0.05 * L.R ? 50 : 0) + (p.y > 0 ? 5 : 0);
      if (score < bestMito) {
        bestMito = score;
        mitoAnchor = p.clone().add(new THREE.Vector3(0, -rad, 0));
      }
    }
    let mtAnchor = new THREE.Vector3();
    {
      let best = -Infinity;
      for (const t of tracks) {
        const score = t.y - (t.z > -0.05 * L.R ? 50 : 0);
        if (score > best) {
          best = score;
          mtAnchor = new THREE.Vector3(-2, t.y + mtR, t.z);
        }
      }
    }
    // transport vesicles on microtubules
    const nV = L.my ? 30 : 80;
    const ves = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshStandardMaterial({ color: '#4a86e8', roughness: 0.3, emissive: '#10306a', emissiveIntensity: 0.8 }), nV);
    const vData = Array.from({ length: nV }, () => {
      const t = tracks[Math.floor(rnd() * tracks.length)];
      const antero = rnd() < 0.6;
      return { t, x: -LEN / 2 + rnd() * LEN, v: (antero ? 1 : -0.7) * (0.25 + rnd() * 0.25) * sR, r: (antero ? 0.038 : 0.06) * sR, off: rnd() * 6.28 };
    });
    return { mt, nfGeo, mito, ves, vData, mtR, mtAnchor, mitoAnchor };
  }, [L]);
  const nfMat = useMemo(() => new THREE.LineBasicMaterial({ color: '#3a6f86', transparent: true, opacity: 0.55 }), []);
  useEffect(() => {
    for (const m of [interior.mt.material, interior.mito.material, interior.ves.material, nfMat] as THREE.Material[]) {
      m.clippingPlanes = clipping;
      m.needsUpdate = true;
    }
  }, [interior, nfMat, clipping]);

  /* ---------------- ion clouds (concentration gradients, illustrative) */
  const dotTex = useMemo(() => glyphTexture('dot'), []);
  const clouds = useMemo(() => {
    const rnd = seeded(41);
    const pos: number[] = [];
    const col: number[] = [];
    const seed: number[] = [];
    const na = new THREE.Color('#ffb547');
    const k = new THREE.Color('#b18cff');
    const add = (rMin: number, rMax: number, count: number, fracNa: number, dim: number) => {
      for (let i = 0; i < count; i++) {
        const a = rnd() * Math.PI * 2;
        const r = Math.sqrt(rMin * rMin + rnd() * (rMax * rMax - rMin * rMin));
        const x = -LEN / 2 + rnd() * LEN;
        pos.push(x, Math.cos(a) * r, Math.sin(a) * r);
        const cc = rnd() < fracNa ? na : k;
        col.push(cc.r * dim, cc.g * dim, cc.b * dim);
        seed.push(rnd() * 100);
      }
    };
    // squid axon: [Na⁺] 440 out / 50 in, [K⁺] 20 out / 400 in  →  fractions of drawn cations
    add(L.outerR * 1.12, L.outerR * 1.12 + (L.my ? 1.1 : 1.6), L.my ? 1600 : 2200, 440 / 460, 0.3);
    add(0, (L.my ? L.R * 0.8 : L.R) * 0.9, L.my ? 500 : 1300, 50 / 450, 0.4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uSize: { value: L.my ? 0.04 : 0.06 }, uTex: { value: dotTex }, uAmp: { value: L.my ? 0.025 : 0.05 } },
      vertexShader: /* glsl */ `
        #include <common>
        #include <clipping_planes_pars_vertex>
        attribute vec3 aCol; attribute float aSeed;
        uniform float uTime; uniform float uSize; uniform float uAmp;
        varying vec3 vCol;
        void main() {
          vec3 p = position + uAmp * vec3(sin(uTime * 1.3 + aSeed * 1.7), sin(uTime * 1.7 + aSeed * 2.3), sin(uTime * 1.1 + aSeed * 3.1));
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = uSize * (600.0 / -mvPosition.z);
          vCol = aCol;
          #include <clipping_planes_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <clipping_planes_pars_fragment>
        uniform sampler2D uTex; varying vec3 vCol;
        void main() {
          #include <clipping_planes_fragment>
          vec4 t = texture2D(uTex, gl_PointCoord);
          gl_FragColor = vec4(vCol * t.a, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      clipping: true,
    });
    return { g, mat };
  }, [L, dotTex]);
  useEffect(() => {
    clouds.mat.clippingPlanes = clipping;
    clouds.mat.needsUpdate = true;
  }, [clouds, clipping]);

  /* ---------------- flux particles through open channels */
  const P = 1600;
  const flux = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(P * 3).fill(1e4);
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(P * 3), 3));
    return { g, life: new Float32Array(P), vel: new Float32Array(P * 3), next: 0 };
  }, []);
  const fluxMat = useMemo(() => new THREE.PointsMaterial({ vertexColors: true, size: L.my ? 0.07 : 0.13, map: dotTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), [dotTex, L.my]);
  useEffect(() => {
    fluxMat.clippingPlanes = clipping;
    fluxMat.needsUpdate = true;
  }, [fluxMat, clipping]);

  /* ---------------- local-circuit current arrows */
  const B = L.my ? 60 : 46;
  const RING = 4;
  const arrows = useMemo(() => {
    const geo = arrowGeometry();
    const inside = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#3ee0f0', transparent: true, opacity: 0.9, depthWrite: false }), B);
    const outside = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#8b6cf0', transparent: true, opacity: 0.75, depthWrite: false }), B * RING);
    inside.frustumCulled = outside.frustumCulled = false;
    inside.renderOrder = 5;
    let gSum = 0;
    for (let i = 0; i < c0.Gax.length; i++) gSum += c0.Gax[i];
    return { inside, outside, ref: { peak: 0, floor: (gSum / Math.max(1, c0.Gax.length)) * 2.5 } };
  }, [B, c0]);
  useEffect(() => {
    for (const m of [arrows.inside.material, arrows.outside.material] as THREE.Material[]) {
      m.clippingPlanes = clipping;
      m.needsUpdate = true;
    }
  }, [arrows, clipping]);

  /* ---------------- membrane charge (± ∝ C_m·|V|) */
  const charges = useMemo(() => {
    const sites: { x: number; a: number; comp: number; cm: number; rOut: number; rIn: number }[] = [];
    const addSite = (x: number, a: number) => {
      const comp = Math.round(L.compAt(x));
      const cm = c0.cap[comp] / c0.area[comp];
      const isIn = c0.kind[comp] === COMP_INTERNODE;
      const r = L.radiusAt(x);
      sites.push({ x, a, comp, cm, rOut: isIn ? L.outerR * 1.06 : r + 0.16 * L.S, rIn: r * 0.84 });
    };
    if (!L.my) {
      const step = 0.5;
      for (let x = -LEN / 2 + step / 2; x < LEN / 2; x += step) for (let j = 0; j < 12; j++) addSite(x, ((j + (x / step) * 0.5) / 12) * Math.PI * 2);
    } else {
      // internodes: sparse sites (they will stay nearly empty: C_m ≈ 0.005 µF/cm²)
      for (const [x0, x1] of L.runs) for (let x = x0 + 0.15; x < x1 - 0.1; x += 0.3) for (let j = 0; j < 6; j++) addSite(x, ((j + 0.5) / 6) * Math.PI * 2);
      // nodes: dense sites
      for (const i of L.nodeIdx) {
        const hw = (L.edges[i + 1] - L.edges[i]) / 2;
        for (const f of [-0.6, 0, 0.6]) for (let j = 0; j < 10; j++) addSite(L.xs[i] + f * hw, ((j + (f > 0 ? 0.5 : 0)) / 10) * Math.PI * 2);
      }
    }
    const mk = () => {
      const g = new THREE.BufferGeometry();
      const pos = new Float32Array(sites.length * 2 * 3);
      sites.forEach((s, i) => {
        pos.set([s.x, Math.cos(s.a) * s.rOut, Math.sin(s.a) * s.rOut], i * 6);
        pos.set([s.x, Math.cos(s.a) * s.rIn, Math.sin(s.a) * s.rIn], i * 6 + 3);
      });
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(sites.length * 6), 3));
      return g;
    };
    const plusTex = glyphTexture('plus');
    const minusTex = glyphTexture('minus');
    const sz = L.my ? 0.1 : 0.2;
    const mPlus = new THREE.PointsMaterial({ vertexColors: true, size: sz, map: plusTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const mMinus = new THREE.PointsMaterial({ vertexColors: true, size: sz, map: minusTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    return { sites, plus: mk(), minus: mk(), mPlus, mMinus };
  }, [L, c0]);
  useEffect(() => {
    for (const m of [charges.mPlus, charges.mMinus]) {
      m.clippingPlanes = clipping;
      m.needsUpdate = true;
    }
  }, [charges, clipping]);

  /* ---------------- space–time surface V(x, t) */
  const NT = 110;
  const surfZ0 = -(L.outerR + 2.2);
  const surfDZ = 0.085;
  const surfY0 = L.outerR + 0.4; // a backdrop behind and above the axon
  const surfH = 0.05;
  const surface = useMemo(() => {
    const nx = n;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(nx * NT * 3);
    const col = new Float32Array(nx * NT * 3);
    const hist = new Float32Array(nx * NT).fill(-65);
    const idx: number[] = [];
    for (let r = 0; r < NT - 1; r++)
      for (let i = 0; i < nx - 1; i++) {
        const a = r * nx + i;
        const b = a + nx;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    const front = new THREE.BufferGeometry();
    front.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nx * 3), 3));
    const frontLine = new THREE.Line(front, new THREE.LineBasicMaterial({ color: '#ffffff' }));
    frontLine.frustumCulled = false;
    // frame: baseline and voltage ticks
    const fr: number[] = [];
    const x0 = -LEN / 2;
    const x1 = LEN / 2;
    const zb = surfZ0 - (NT - 1) * surfDZ;
    for (const v of [-80, -40, 0, 40]) {
      const y = surfY0 + (v + 85) * surfH;
      fr.push(x0 - 0.3, y, surfZ0, x0 - 0.3, y, zb);
    }
    fr.push(x0 - 0.3, surfY0, surfZ0, x0 - 0.3, surfY0 + 130 * surfH, surfZ0);
    fr.push(x0, surfY0, surfZ0, x1, surfY0, surfZ0, x0, surfY0, zb, x1, surfY0, zb, x0, surfY0, surfZ0, x0, surfY0, zb, x1, surfY0, surfZ0, x1, surfY0, zb);
    const frame = new THREE.BufferGeometry();
    frame.setAttribute('position', new THREE.Float32BufferAttribute(fr, 3));
    return { g, pos, col, hist, front, frontLine, frame, lastT: -1 };
  }, [n, surfZ0, surfY0, surfH]);

  /* ---------------- electrodes */
  const eColors = ['#0aa8bb', '#8b6cf0', '#d0860a'];
  const readouts = useMemo(
    () =>
      electrodes.map((_, k) => {
        const cv = document.createElement('canvas');
        cv.width = 320;
        cv.height = 64;
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false }));
        spr.renderOrder = 21;
        const h = 0.03;
        spr.scale.set(h * 5, h, 1);
        return { cv, tex, spr, color: eColors[k], last: '' };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [electrodes.join(','), L.my],
  );
  const stimGlow = useRef<THREE.MeshStandardMaterial>(null);
  const stimRing = useRef<THREE.Mesh>(null);
  const readT = useRef(0);

  /* ---------------- labels */
  const labels = useMemo(() => {
    const out: { sprite: THREE.Sprite; line: THREE.BufferGeometry; inner: boolean }[] = [];
    const h = 0.032;
    const add = (text: string, color: string, anchor: THREE.Vector3, off: THREE.Vector3, inner = false) => {
      const s = textSprite(text, color, h, true);
      const p = anchor.clone().add(off);
      s.position.copy(p);
      s.center.set(0.5, off.y >= 0 ? 0 : 1); // text sits beyond the end of its leader line
      const lg = new THREE.BufferGeometry().setFromPoints([anchor, p]);
      out.push({ sprite: s, line: lg, inner });
    };
    const pick = (ch: Channels, x: number) => {
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < ch.count; i++) {
        const d = Math.abs(ch.pos[i * 3] - x) + Math.abs(ch.nrm[i * 3 + 1] - 0.85) * 3 + Math.abs(ch.nrm[i * 3 + 2] - 0.5) * 3;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      return new THREE.Vector3(ch.pos[best * 3], ch.pos[best * 3 + 1], ch.pos[best * 3 + 2]);
    };
    const up = (k: number) => new THREE.Vector3(0, k, 0);
    if (chans.na.count) add('Voltage-gated Na⁺ channel', '#ffcf7a', pick(chans.na, L.my ? L.xs[L.nodeIdx[2]] : -9.5), new THREE.Vector3(-0.6, L.my ? 1.2 : 2.1, 0.4));
    if (chans.k.count) add('Delayed-rectifier K⁺ channel', '#cbb4ff', pick(chans.k, L.my ? L.xs[L.nodeIdx[6]] : -4.5), new THREE.Vector3(0.4, L.my ? 1.9 : 2.6, 0.3));
    if (L.my) {
      const run = L.runs[10];
      add('Myelin sheath (6 lamellae shown)', '#e8eef6', new THREE.Vector3((run[0] + run[1]) / 2, L.outerR, 0), up(1.3));
      const nd = L.nodeIdx[13];
      add('Node of Ranvier', '#3ee0f0', new THREE.Vector3(L.xs[nd], -L.R * 0.8, 0.1), up(-1.1));
      const run2 = L.runs[15];
      add('Paranodal loops', '#e8eef6', new THREE.Vector3(run2[0] + 0.08, L.R * 1.5, 0.2), new THREE.Vector3(0.2, 1.9, 0.2));
    } else {
      let bp = proteins.pump[0];
      let bd = Infinity;
      for (const p of proteins.pump) {
        const d = Math.abs(p.x - 1.5) + Math.abs(Math.cos(p.a) - 0.85) * 3 + Math.abs(Math.sin(p.a) - 0.5) * 3;
        if (d < bd) {
          bd = d;
          bp = p;
        }
      }
      if (bp) add('Na⁺/K⁺-ATPase (not in HH model)', '#6fdc8f', new THREE.Vector3(bp.x, Math.cos(bp.a) * bp.r, Math.sin(bp.a) * bp.r), new THREE.Vector3(0.6, 2.0, 0.2));
      add('Lipid bilayer (axolemma)', '#bfe9f5', new THREE.Vector3(6, -L.R * 0.94, L.R * 0.34), new THREE.Vector3(0, -1.7, 0.3));
    }
    add('Microtubule', '#6fd6c8', interior.mtAnchor, new THREE.Vector3(-0.4, L.R * 1.4 + 0.6, 0.6), true);
    add('Mitochondrion', '#ff8fbf', interior.mitoAnchor, new THREE.Vector3(0.5, -L.R - 1.3, 0.7), true);
    add('Axoplasm: K⁺-rich', '#cbb4ff', new THREE.Vector3(9, 0.2 * L.R, -0.3 * L.R), new THREE.Vector3(0.3, L.R + 1.6, 0.8), true);
    if (L.my) add('Extracellular fluid: Na⁺-rich', '#ffcf7a', new THREE.Vector3(13.2, -L.outerR * 1.9, 0.6), up(-1.1));
    else add('Extracellular fluid: Na⁺-rich', '#ffcf7a', new THREE.Vector3(12, L.outerR * 1.9, -0.6), up(1.4));
    return out;
  }, [L, chans, interior, proteins]);
  const surfLabels = useMemo(() => {
    const h = 0.026;
    const zb = surfZ0 - (NT - 1) * surfDZ;
    const mk = (t: string, col: string, p: [number, number, number], hh = h) => {
      const s = textSprite(t, col, hh);
      s.position.set(...p);
      return s;
    };
    return [
      mk('V(x, t) — space–time record', '#9fdcf0', [0, surfY0 + 130 * surfH + 0.6, zb], h * 1.15),
      mk('now', '#cfe8f5', [LEN / 2 + 0.9, surfY0, surfZ0]),
      mk('past ↑', '#7f9fb5', [LEN / 2 + 1.1, surfY0, zb]),
      ...[-80, -40, 0, 40].map((v) => mk(`${v > 0 ? '+' : ''}${v} mV`, '#7f9fb5', [-LEN / 2 - 1.6, surfY0 + (v + 85) * surfH, surfZ0], h * 0.8)),
    ];
  }, [L.my, surfZ0, surfY0, surfH]);
  const lineMat = useMemo(() => new THREE.LineBasicMaterial({ color: '#5f8fa8', transparent: true, opacity: 0.7, depthTest: false }), []);

  /* ---------------- per-frame model → picture */
  const tmp = useMemo(() => new THREE.Color(), []);
  const naCol = useMemo(() => new THREE.Color('#ffb547'), []);
  const kCol = useMemo(() => new THREE.Color('#b18cff'), []);
  const plusCol = useMemo(() => new THREE.Color('#f0566b'), []);
  const minusCol = useMemo(() => new THREE.Color('#4a86e8'), []);
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const flip = useMemo(() => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI), []);
  const ident = useMemo(() => new THREE.Quaternion(), []);
  const v3 = useMemo(() => new THREE.Vector3(), []);
  const s3 = useMemo(() => new THREE.Vector3(), []);
  const timeRef = useRef(0);

  useFrame((state, dtRaw) => {
    const c = cable.current;
    if (!c) return;
    const dt = Math.min(dtRaw, 0.05);
    timeRef.current += dt;
    // level of detail: proteins are sub-pixel when the camera is far from the membrane
    const cp = state.camera.position;
    const far = Math.hypot(cp.y, cp.z) - L.outerR > (L.my ? 3.2 : 7) || Math.abs(cp.x) > LEN / 2 + 6;
    for (const ch of [chans.na, chans.k]) {
      const g = ch.lods[far ? 1 : 0];
      if (ch.mesh.geometry !== g) ch.mesh.geometry = g;
    }
    // texture
    const d = vTex.image.data as Float32Array;
    for (let i = 0; i < n; i++) {
      d[i * 4] = c.V[i];
      d[i * 4 + 1] = c.m[i] ** 3 * c.h[i];
      d[i * 4 + 2] = c.h[i];
      d[i * 4 + 3] = c.nn[i] ** 4;
    }
    vTex.needsUpdate = true;

    // channel states
    const ease = Math.min(1, dt * 14);
    for (const ch of [chans.na, chans.k]) {
      const blockFrac = ch.kind === 'na' ? block.na : block.k;
      const oa = ch.open.array as Float32Array;
      const ia = ch.inact.array as Float32Array;
      const ba = ch.blk.array as Float32Array;
      for (let i = 0; i < ch.count; i++) {
        const ci = ch.comp[i];
        if (ch.block[i] < blockFrac) ch.state[i] = 3;
        else if (ch.state[i] === 3) ch.dwell[i] = 0;
        ch.dwell[i] -= dt;
        if (ch.state[i] !== 3 && ch.dwell[i] <= 0) {
          const u = Math.random();
          if (ch.kind === 'na') {
            const h = c.h[ci];
            const po = c.m[ci] ** 3 * h;
            ch.state[i] = u < po ? 1 : u > h ? 2 : 0;
          } else ch.state[i] = u < c.nn[ci] ** 4 ? 1 : 0;
          ch.dwell[i] = 0.03 + -Math.log(1 - Math.random()) * 0.09;
        }
        const st = ch.state[i];
        oa[i] += ((st === 1 ? 1 : 0) - oa[i]) * ease;
        ia[i] += ((st === 2 ? 1 : 0) - ia[i]) * ease;
        ba[i] += ((st === 3 ? 1 : 0) - ba[i]) * ease;
      }
      ch.open.needsUpdate = true;
      ch.inact.needsUpdate = true;
      ch.blk.needsUpdate = true;
    }

    // flux particles
    if (view.ions) {
      const pos = flux.g.getAttribute('position') as THREE.BufferAttribute;
      const col = flux.g.getAttribute('color') as THREE.BufferAttribute;
      const pa = pos.array as Float32Array;
      const ca = col.array as Float32Array;
      const kRate = L.my ? 0.012 : 0.03;
      const life = 0.6;
      for (let i = 0; i < n; i++) {
        if (c.kind[i] === COMP_INTERNODE) continue;
        const cur = c.currents(i);
        for (const ch of [chans.na, chans.k]) {
          const I = ch.kind === 'na' ? cur.INa : cur.IK;
          const list = ch.byComp[i];
          if (!list.length) continue;
          const rate = Math.abs(I) * dt * kRate;
          let m = Math.floor(rate) + (Math.random() < rate - Math.floor(rate) ? 1 : 0);
          while (m-- > 0) {
            let pick = -1;
            for (let t = 0; t < 4; t++) {
              const j = list[(Math.random() * list.length) | 0];
              if (ch.state[j] === 1) {
                pick = j;
                break;
              }
            }
            if (pick < 0) continue;
            const inward = I < 0;
            const k = flux.next++ % P;
            const nx = ch.nrm[pick * 3 + 1];
            const nz = ch.nrm[pick * 3 + 2];
            const st = (inward ? 0.32 : -0.2) * L.S;
            pa[k * 3] = ch.pos[pick * 3] + (Math.random() - 0.5) * 0.02;
            pa[k * 3 + 1] = ch.pos[pick * 3 + 1] + nx * st;
            pa[k * 3 + 2] = ch.pos[pick * 3 + 2] + nz * st;
            const sp = ((inward ? -1 : 1) * 0.55 * L.S) / life;
            flux.vel[k * 3] = (Math.random() - 0.5) * 0.08 * L.S;
            flux.vel[k * 3 + 1] = nx * sp;
            flux.vel[k * 3 + 2] = nz * sp;
            flux.life[k] = life;
            const cc = ch.kind === 'na' ? naCol : kCol;
            ca[k * 3] = cc.r;
            ca[k * 3 + 1] = cc.g;
            ca[k * 3 + 2] = cc.b;
          }
        }
      }
      for (let k = 0; k < P; k++) {
        if (flux.life[k] <= 0) {
          pa[k * 3 + 1] = 1e4;
          continue;
        }
        flux.life[k] -= dt;
        pa[k * 3] += flux.vel[k * 3] * dt;
        pa[k * 3 + 1] += flux.vel[k * 3 + 1] * dt;
        pa[k * 3 + 2] += flux.vel[k * 3 + 2] * dt;
        const f = flux.life[k] < 0.15 ? 0.85 : 1;
        ca[k * 3] *= f;
        ca[k * 3 + 1] *= f;
        ca[k * 3 + 2] *= f;
      }
      pos.needsUpdate = true;
      col.needsUpdate = true;
    }

    // local-circuit current arrows
    if (view.currents) {
      let mx = 0;
      const vals = new Float32Array(B);
      for (let b = 0; b < B; b++) {
        const xb = -LEN / 2 + ((b + 0.5) / B) * LEN;
        const i = Math.min(n - 2, Math.max(0, Math.floor(L.compAt(xb))));
        const I = c.Gax[i] * (c.V[i] - c.V[i + 1]); // µA, + = towards +x
        vals[b] = I;
        mx = Math.max(mx, Math.abs(I));
      }
      const ref = arrows.ref;
      ref.peak = Math.max(ref.peak * Math.pow(0.6, dt), mx, ref.floor);
      const step = LEN / B;
      for (let b = 0; b < B; b++) {
        const xb = -LEN / 2 + ((b + 0.5) / B) * LEN;
        const a = Math.min(1, Math.abs(vals[b]) / ref.peak);
        const len = a < 0.05 ? 0.0001 : step * (0.35 + 1.25 * a);
        const w = (L.my ? 0.5 : 1) * (0.55 + 0.6 * a);
        const dir = vals[b] >= 0 ? ident : flip;
        v3.set(xb - (vals[b] >= 0 ? len / 2 : -len / 2), 0, 0);
        m4.compose(v3, dir, s3.set(len, w, w));
        arrows.inside.setMatrixAt(b, m4);
        const odir = vals[b] >= 0 ? flip : ident;
        for (let r = 0; r < RING; r++) {
          const ang = (r / RING) * Math.PI * 2 + Math.PI / 4;
          const rr = L.outerR * 1.35 + (L.my ? 0.35 : 0.55);
          v3.set(xb + (vals[b] >= 0 ? len / 2 : -len / 2), Math.cos(ang) * rr, Math.sin(ang) * rr);
          m4.compose(v3, odir, s3.set(len, w * 0.8, w * 0.8));
          arrows.outside.setMatrixAt(b * RING + r, m4);
        }
      }
      arrows.inside.instanceMatrix.needsUpdate = true;
      arrows.outside.instanceMatrix.needsUpdate = true;
    }

    // membrane charge
    if (view.charges) {
      const pc = charges.plus.getAttribute('color') as THREE.BufferAttribute;
      const mc = charges.minus.getAttribute('color') as THREE.BufferAttribute;
      const pa = pc.array as Float32Array;
      const ma = mc.array as Float32Array;
      charges.sites.forEach((s, i) => {
        const v = c.V[s.comp];
        const mag = Math.min(1, (s.cm * Math.abs(v)) / 70);
        const show = mag > 0.04 ? mag : 0;
        const outerPlus = v < 0;
        const o = i * 6;
        // outer site
        pa[o] = outerPlus ? plusCol.r * show : 0;
        pa[o + 1] = outerPlus ? plusCol.g * show : 0;
        pa[o + 2] = outerPlus ? plusCol.b * show : 0;
        ma[o] = outerPlus ? 0 : minusCol.r * show;
        ma[o + 1] = outerPlus ? 0 : minusCol.g * show;
        ma[o + 2] = outerPlus ? 0 : minusCol.b * show;
        // inner site (opposite sign)
        pa[o + 3] = outerPlus ? 0 : plusCol.r * show;
        pa[o + 4] = outerPlus ? 0 : plusCol.g * show;
        pa[o + 5] = outerPlus ? 0 : plusCol.b * show;
        ma[o + 3] = outerPlus ? minusCol.r * show : 0;
        ma[o + 4] = outerPlus ? minusCol.g * show : 0;
        ma[o + 5] = outerPlus ? minusCol.b * show : 0;
      });
      pc.needsUpdate = true;
      mc.needsUpdate = true;
    }

    // space–time surface
    if (view.surface) {
      const sf = surface;
      const rowDt = (L.my ? 8 : 25) / NT;
      if (c.t < sf.lastT) {
        sf.lastT = -1;
        sf.hist.fill(-65);
      }
      let changed = false;
      if (sf.lastT < 0) {
        sf.lastT = c.t;
        changed = true;
      }
      let rows = 0;
      while (c.t - sf.lastT >= rowDt && rows < NT) {
        sf.lastT += rowDt;
        rows++;
      }
      if (rows > 0) {
        sf.hist.copyWithin(n * rows, 0, n * (NT - rows));
        for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) sf.hist[r * n + i] = c.V[i];
        changed = true;
      }
      if (changed) {
        for (let r = 0; r < NT; r++)
          for (let i = 0; i < n; i++) {
            const k = r * n + i;
            const v = sf.hist[k];
            sf.pos[k * 3] = L.xs[i];
            sf.pos[k * 3 + 1] = surfY0 + (Math.max(-85, Math.min(50, v)) + 85) * surfH;
            sf.pos[k * 3 + 2] = surfZ0 - r * surfDZ;
            voltageColor(v, tmp);
            // grid: iso-time lines every 10 rows, iso-distance lines every ~10 % of the axon
            const grid = r % 10 === 0 || i % Math.max(2, Math.round(n / 10)) === 0 ? 0.62 : 1;
            const fade = (1 - (r / NT) * 0.55) * grid;
            sf.col[k * 3] = tmp.r * fade;
            sf.col[k * 3 + 1] = tmp.g * fade;
            sf.col[k * 3 + 2] = tmp.b * fade;
          }
        sf.g.getAttribute('position').needsUpdate = true;
        sf.g.getAttribute('color').needsUpdate = true;
        sf.g.computeVertexNormals();
        sf.g.computeBoundingSphere();
      }
      // live front row = current V(x)
      const fp = sf.front.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) fp.setXYZ(i, L.xs[i], surfY0 + (Math.max(-85, Math.min(50, c.V[i])) + 85) * surfH + 0.02, surfZ0 + 0.01);
      fp.needsUpdate = true;
    }

    // interior vesicle transport (illustrative)
    if (view.interior && view.cutaway) {
      const t = timeRef.current;
      interior.vData.forEach((vd, i) => {
        vd.x += vd.v * dt;
        if (vd.x > LEN / 2) vd.x -= LEN;
        if (vd.x < -LEN / 2) vd.x += LEN;
        const wob = Math.sin(t * 3 + vd.off) * interior.mtR;
        m4.compose(v3.set(vd.x, vd.t.y + interior.mtR + vd.r + wob, vd.t.z), q.identity(), s3.set(vd.r, vd.r, vd.r));
        interior.ves.setMatrixAt(i, m4);
      });
      interior.ves.instanceMatrix.needsUpdate = true;
    }
    clouds.mat.uniforms.uTime.value = timeRef.current;

    // stimulus electrode glow
    const on = c.stimCurrent(c.t) !== 0;
    if (stimGlow.current) stimGlow.current.emissiveIntensity = on ? 6 : 0.4;
    if (stimRing.current) {
      const s = stimRing.current.scale.x;
      const ns = on ? Math.min(4, s + dt * 10) : Math.max(1, s - dt * 3);
      stimRing.current.scale.setScalar(ns);
      (stimRing.current.material as THREE.MeshBasicMaterial).opacity = on ? 0.85 : Math.max(0, (ns - 1) / 3) * 0.6;
    }

    // electrode readouts
    readT.current -= dt;
    if (readT.current <= 0) {
      readT.current = 0.12;
      readouts.forEach((r, k) => {
        const v = c.V[electrodes[k]];
        const txt = `E${k + 1}  ${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} mV`;
        if (txt === r.last) return;
        r.last = txt;
        const g = r.cv.getContext('2d')!;
        g.clearRect(0, 0, 320, 64);
        g.fillStyle = 'rgba(6,10,18,0.82)';
        g.beginPath();
        g.roundRect(2, 4, 316, 56, 10);
        g.fill();
        g.strokeStyle = r.color;
        g.lineWidth = 3;
        g.stroke();
        g.font = '400 27px "IBM Plex Mono", monospace';
        g.fillStyle = '#e6f4fa';
        g.textBaseline = 'middle';
        g.fillText(txt, 16, 33);
        r.tex.needsUpdate = true;
      });
    }
  });

  /* ---------------- hover */
  const onMembraneHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const c = cable.current;
    const cp = Math.round(L.compAt(e.point.x));
    const cur = c.currents(cp);
    const isIn = c.kind[cp] === COMP_INTERNODE;
    axonHover.current =
      `${isIn ? 'Myelinated internode' : L.my ? 'Node of Ranvier' : 'Axolemma'} · x = ${(c.x[cp] / 1000).toFixed(2)} mm\n` +
      `V = ${c.V[cp].toFixed(1)} mV` +
      (isIn ? ' · passive membrane, C_m = 0.005 µF/cm²' : ` · m ${c.m[cp].toFixed(2)} · h ${c.h[cp].toFixed(2)} · n ${c.nn[cp].toFixed(2)}\nI_Na ${cur.INa.toFixed(1)} · I_K ${cur.IK.toFixed(1)} µA/cm²`);
  };
  const onChannelHover = (ch: Channels) => (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const i = e.instanceId;
    if (i == null) return;
    const c = cable.current;
    const ci = ch.comp[i];
    const st = ['closed', 'OPEN', 'inactivated (h-gate / IFM particle in pore)', ch.kind === 'na' ? 'blocked (TTX bound)' : 'blocked (TEA bound)'][ch.state[i]];
    axonHover.current =
      ch.kind === 'na'
        ? `Voltage-gated Na⁺ channel — ${st}\nCompartment: P(open) = m³h = ${(c.m[ci] ** 3 * c.h[ci]).toFixed(3)} · P(inactivated) = 1−h = ${(1 - c.h[ci]).toFixed(2)}\nV = ${c.V[ci].toFixed(1)} mV`
        : `Delayed-rectifier K⁺ channel — ${st}\nCompartment: P(open) = n⁴ = ${(c.nn[ci] ** 4).toFixed(3)}\nV = ${c.V[ci].toFixed(1)} mV`;
  };
  const clearHover = () => {
    axonHover.current = null;
  };

  const stimX = L.xs[c0.stimIndex];
  const elecH = L.my ? 2.4 : 3.4;
  const tipR = (i: number) => (L.my && c0.kind[i] !== COMP_INTERNODE ? L.radiusAt(L.xs[i]) : L.outerR) + 0.02;

  return (
    <>
      <color attach="background" args={['#04060a']} />
      <fog attach="fog" args={['#04060a', 30, 75]} />
      <ambientLight intensity={0.45} />
      <hemisphereLight args={['#9fd8ff', '#1a0f2a', 0.5]} />
      <directionalLight position={[5, 10, 8]} intensity={1.3} />
      <pointLight position={[-10, -6, 8]} intensity={80} distance={60} color="#3ee0f0" />
      <pointLight position={[10, 4, -6]} intensity={50} distance={50} color="#8b6cf0" />

      {/* membrane: outer leaflet, inner leaflet, cut faces, end caps */}
      <mesh geometry={geos.outer} material={mats.outer} raycast={memRaycast} onPointerMove={onMembraneHover} onPointerOut={clearHover} renderOrder={1} />
      <mesh geometry={geos.inner} material={mats.inner} />
      {view.cutaway && <mesh geometry={geos.cut} material={mats.cut} />}
      <mesh geometry={geos.caps} material={mats.cut} />

      {view.channels && (
        <>
          <primitive object={chans.na.mesh} onPointerMove={onChannelHover(chans.na)} onPointerOut={clearHover} />
          <primitive object={chans.k.mesh} onPointerMove={onChannelHover(chans.k)} onPointerOut={clearHover} />
          <primitive object={pumpMesh} />
        </>
      )}

      {myelin && (
        <>
          <mesh geometry={myelin.inner} material={myelinMats.inner} renderOrder={3} />
          <mesh geometry={myelin.outer} material={myelinMats.outer} renderOrder={4} />
          <mesh geometry={myelin.nuclei} material={myelinMats.nuc} />
        </>
      )}

      {view.interior && view.cutaway && (
        <>
          <primitive object={interior.mt} />
          <lineSegments geometry={interior.nfGeo} material={nfMat} />
          <primitive object={interior.mito} />
          <primitive object={interior.ves} />
        </>
      )}

      {view.clouds && <points geometry={clouds.g} material={clouds.mat} />}
      {view.ions && <points geometry={flux.g} material={fluxMat} />}
      {view.currents && (
        <>
          <primitive object={arrows.inside} />
          <primitive object={arrows.outside} />
        </>
      )}
      {view.charges && (
        <>
          <points geometry={charges.plus} material={charges.mPlus} />
          <points geometry={charges.minus} material={charges.mMinus} />
        </>
      )}

      {view.surface && (
        <group>
          <mesh geometry={surface.g}>
            <meshStandardMaterial vertexColors side={THREE.DoubleSide} roughness={0.55} emissive="#0a1a24" />
          </mesh>
          <primitive object={surface.frontLine} />
          <lineSegments geometry={surface.frame}>
            <lineBasicMaterial color="#284a5e" />
          </lineSegments>
          {surfLabels.map((s, i) => (
            <primitive key={i} object={s} />
          ))}
        </group>
      )}

      {view.labels &&
        labels
          .filter((l) => !l.inner || (view.cutaway && view.interior && cam !== 'overview' && cam !== 'surface'))
          .map((l, i) => (
            <group key={i}>
              <primitive object={l.sprite} />
              <lineSegments geometry={l.line} material={lineMat} renderOrder={19} />
            </group>
          ))}

      {/* stimulating electrode (from above) */}
      <group position={[stimX, tipR(c0.stimIndex), 0]}>
        <Pipette height={elecH} color="#f0566b" scale={L.my ? 0.6 : 1} />
        <mesh>
          <sphereGeometry args={[L.my ? 0.05 : 0.08, 16, 12]} />
          <meshStandardMaterial ref={stimGlow} color="#f0566b" emissive="#f0566b" emissiveIntensity={0.4} />
        </mesh>
        <mesh ref={stimRing} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <ringGeometry args={[L.my ? 0.1 : 0.2, L.my ? 0.13 : 0.26, 40]} />
          <meshBasicMaterial color="#f0566b" transparent opacity={0} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      </group>

      {/* recording electrodes (from below, tilted toward the viewer) */}
      {electrodes.map((e, k) => (
        <group key={k} position={[L.xs[e], 0, 0]} rotation={[-0.5, 0, 0]}>
          <group position={[0, -tipR(e), 0]} rotation={[Math.PI, 0, 0]}>
            <Pipette height={elecH} color={eColors[k]} scale={L.my ? 0.6 : 1} />
          </group>
          <primitive object={readouts[k].spr} position={[0, -tipR(e) - elecH * (L.my ? 0.6 : 1) - 0.9 * (L.my ? 0.6 : 1), 0]} />
        </group>
      ))}

      <gridHelper args={[70, 35, '#0f2a38', '#0a1822']} position={[0, -(L.outerR + 3.2), 0]} />
      <OrbitControls makeDefault enableDamping target={[0, 0, -2]} minDistance={0.6} maxDistance={70} />
      <CameraRig mode={cam} nonce={camNonce} L={L} electrodes={electrodes} cable={cable} surfaceZ={surfZ0 - (NT * surfDZ) / 2} surfaceY={surfY0} />
    </>
  );
}

/** glass micropipette with Ag/AgCl wire; tip at the local origin, body along +y */
function Pipette({ height, color, scale }: { height: number; color: string; scale: number }) {
  const h = height * scale;
  return (
    <group>
      <mesh position={[0, h / 2, 0]}>
        <cylinderGeometry args={[0.16 * scale, 0.012 * scale, h, 20, 1, true]} />
        <meshPhysicalMaterial color="#cfeaf7" transparent opacity={0.28} roughness={0.05} clearcoat={1} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh position={[0, h / 2 + 0.15 * scale, 0]}>
        <cylinderGeometry args={[0.014 * scale, 0.006 * scale, h * 0.9, 6]} />
        <meshStandardMaterial color="#c9ced6" metalness={0.9} roughness={0.25} />
      </mesh>
      <mesh position={[0, h + 0.35 * scale, 0]}>
        <cylinderGeometry args={[0.22 * scale, 0.2 * scale, 0.7 * scale, 20]} />
        <meshStandardMaterial color="#1b2733" metalness={0.6} roughness={0.35} />
      </mesh>
      <mesh position={[0, h + 0.05 * scale, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.2 * scale, 0.035 * scale, 8, 28]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} />
      </mesh>
    </group>
  );
}

function CameraRig({
  mode,
  nonce,
  L,
  electrodes,
  cable,
  surfaceZ,
  surfaceY,
}: {
  mode: AxonCam;
  nonce: number;
  L: Layout;
  electrodes: number[];
  cable: { readonly current: Cable };
  surfaceZ: number;
  surfaceY: number;
}) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as OrbitImpl | null;
  const anim = useRef<{ fp: THREE.Vector3; ft: THREE.Vector3; tp: THREE.Vector3; tt: THREE.Vector3; k: number } | null>(null);
  const follow = useRef(0);

  useEffect(() => {
    if (!controls) return;
    const xe = L.xs[electrodes[1]];
    const R = L.R;
    let tp: THREE.Vector3;
    let tt: THREE.Vector3;
    switch (mode) {
      case 'membrane':
        tt = new THREE.Vector3(xe, R * 0.85, R * 0.45);
        tp = L.my ? new THREE.Vector3(xe + 0.45, R + 0.55, R + 0.75) : new THREE.Vector3(xe + 1.3, R + 1.2, R + 1.9);
        break;
      case 'inside':
        tt = new THREE.Vector3(xe, 0, -0.1 * R);
        tp = L.my ? new THREE.Vector3(xe + 1.0, 0.35, 1.25) : new THREE.Vector3(xe + 2.6, 0.7, 2.9);
        break;
      case 'node': {
        tt = new THREE.Vector3(xe, 0, 0);
        tp = new THREE.Vector3(xe + 1.6, 1.0, 2.4);
        break;
      }
      case 'surface':
        tt = new THREE.Vector3(0, surfaceY + 2.5, surfaceZ);
        tp = new THREE.Vector3(-9, surfaceY + 17, surfaceZ + 15);
        break;
      case 'follow':
        tt = new THREE.Vector3(L.xs[electrodes[0]], 0, 0);
        tp = tt.clone().add(L.my ? new THREE.Vector3(2.2, 1.6, 3.4) : new THREE.Vector3(4, 3, 7));
        follow.current = tt.x;
        break;
      default:
        tt = new THREE.Vector3(0, 0.6, -3.5);
        tp = L.my ? new THREE.Vector3(3, 7.5, 19) : new THREE.Vector3(3, 8.5, 22);
    }
    anim.current = { fp: camera.position.clone(), ft: controls.target.clone(), tp, tt, k: 0 };
  }, [mode, nonce, controls, camera, L, electrodes]);

  useFrame((_, dt) => {
    if (!controls) return;
    const a = anim.current;
    if (a) {
      a.k = Math.min(1, a.k + dt / 1.1);
      const e = a.k < 0.5 ? 2 * a.k * a.k : 1 - Math.pow(-2 * a.k + 2, 2) / 2;
      camera.position.lerpVectors(a.fp, a.tp, e);
      controls.target.lerpVectors(a.ft, a.tt, e);
      controls.update();
      if (a.k >= 1) anim.current = null;
      return;
    }
    if (mode === 'follow') {
      // track the most depolarised point of the axon (the travelling spike)
      const c = cable.current;
      let best = -1;
      let bv = -30;
      for (let i = 0; i < c.n; i++)
        if (c.V[i] > bv) {
          bv = c.V[i];
          best = i;
        }
      if (best >= 0) {
        const x = L.xs[best];
        const dx = (x - follow.current) * Math.min(1, dt * 4);
        follow.current += dx;
        controls.target.x += dx;
        camera.position.x += dx;
        controls.update();
      }
    }
  });
  return null;
}
