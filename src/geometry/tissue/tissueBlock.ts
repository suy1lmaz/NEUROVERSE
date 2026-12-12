import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CORTICAL_LAYERS, TissueClassId } from '../../data/tissue';
import { RNG } from '../../sim/util/rng';
import { Morphology, buildMorphology, stellate } from '../neuron/morphology';
import { blob, sweep } from '../tube';

/**
 * A block of neocortex (≈ 0.7 × 0.7 mm surface, 1.6 mm deep, plus white matter).
 * 1 scene unit = 10 µm, y = 0 at the white-matter border, y = THICKNESS at the pia.
 *
 * MODEL STATUS: illustrative. Laminar proportions, cell classes and relative sizes follow
 * textbook neocortex; positions and morphologies are generated. Cell density is far
 * lower than real tissue (otherwise the block would be opaque).
 */

export const WIDTH = 70;
export const THICKNESS = 160;
export const WM_DEPTH = 24;

export interface TissueCell {
  index: number;
  cls: TissueClassId;
  soma: THREE.Vector3;
  layer: string;
}

export interface TissuePart {
  cls: TissueClassId;
  geometry: THREE.BufferGeometry;
  /** triangle index ranges → cell index (for picking) */
  ranges: { start: number; end: number; cell: number }[];
}

export interface TissueData {
  parts: TissuePart[];
  cells: TissueCell[];
  somata: { pos: THREE.Vector3; r: number }[];
  myelin: THREE.BufferGeometry;
  endfeet: THREE.BufferGeometry;
  rbc: { pos: THREE.Vector3; dir: THREE.Vector3 }[];
  stats: Record<string, number>;
}

const depthToY = (f: number) => THICKNESS * (1 - f);
const layerOfY = (y: number) => {
  const f = 1 - y / THICKNESS;
  return CORTICAL_LAYERS.find((l) => f >= l.top && f < l.bottom)?.id ?? (y < 0 ? 'WM' : 'L1');
};

function tubeLow(pts: THREE.Vector3[], r0: number, r1: number, radial = 5) {
  if (pts.length < 2) return null;
  const g = sweep(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), {
    segments: Math.max(2, Math.min(24, pts.length + 1)),
    radial: r0 > 0.3 ? radial + 2 : radial,
    radius: (t) => r0 + (r1 - r0) * t,
    caps: false,
  });
  g.deleteAttribute('uv');
  return g;
}

/** Convert a neuron morphology to a single low-detail geometry, transformed into place. */
function morphGeometry(m: Morphology, mat: THREE.Matrix4): THREE.BufferGeometry | null {
  const list: THREE.BufferGeometry[] = [];
  for (const b of m.branches) {
    const g = tubeLow(b.pts, b.r0, b.r1);
    if (g) list.push(g);
  }
  const s = blob([m.soma.center.x, m.soma.center.y, m.soma.center.z], m.soma.radii, (n) => (m.soma.shape === 'pyramid' ? 1 - 0.4 * Math.max(0, n.y) ** 1.5 : 1), undefined, 14);
  s.deleteAttribute('uv');
  list.push(s);
  const merged = mergeGeometries(list);
  if (!merged) return null;
  merged.applyMatrix4(mat);
  return merged;
}

class PartBuilder {
  list: THREE.BufferGeometry[] = [];
  ranges: { start: number; end: number; cell: number }[] = [];
  tri = 0;
  add(g: THREE.BufferGeometry | null, cell: number) {
    if (!g) return;
    const n = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    this.list.push(g);
    this.ranges.push({ start: this.tri, end: this.tri + n, cell });
    this.tri += n;
  }
  build(cls: TissueClassId): TissuePart | null {
    if (!this.list.length) return null;
    const g = mergeGeometries(this.list.map((x) => (x.index ? x : x)), false);
    if (!g) return null;
    g.computeBoundingSphere();
    return { cls, geometry: g, ranges: this.ranges };
  }
}

export function buildTissue(seed = 7): TissueData {
  const rng = new RNG(seed);
  const cells: TissueCell[] = [];
  const builders = new Map<TissueClassId, PartBuilder>();
  const pb = (c: TissueClassId) => {
    if (!builders.has(c)) builders.set(c, new PartBuilder());
    return builders.get(c)!;
  };
  const inside = (r = 6) => (rng.uniform() - 0.5) * (WIDTH - r * 2);
  const place = (cls: TissueClassId, pos: THREE.Vector3) => {
    const c: TissueCell = { index: cells.length, cls, soma: pos.clone(), layer: layerOfY(pos.y) };
    cells.push(c);
    return c;
  };
  const xform = (pos: THREE.Vector3) => new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.uniform() * Math.PI * 2), new THREE.Vector3(1, 1, 1));

  /* ------------------------------------------------ neurons with full morphologies */
  const addPyramids = (cls: TissueClassId, n: number, fTop: number, fBot: number, scale: number, apicalTo: number, internodes: number) => {
    for (let i = 0; i < n; i++) {
      const f = fTop + (fBot - fTop) * rng.uniform();
      const pos = new THREE.Vector3(inside(), depthToY(f), inside());
      // apical dendrite runs from the soma up to its target layer (tuft ends just below)
      const apical = Math.max(6, depthToY(apicalTo) - pos.y - 8);
      const c = place(cls, pos);
      const m = buildMorphology('pyramidal', 1000 + cells.length * 13, { apical, scale, internodes, lean: true });
      pb(cls).add(morphGeometry(m, xform(pos)), c.index);
    }
  };
  addPyramids('pyr23', 16, 0.12, 0.42, 0.75, 0.02, 4);
  addPyramids('pyr5', 7, 0.58, 0.72, 1.35, 0.01, 6);
  addPyramids('pyr6', 10, 0.77, 0.95, 0.85, 0.47, 3);
  for (let i = 0; i < 12; i++) {
    const pos = new THREE.Vector3(inside(), depthToY(0.46 + 0.08 * rng.uniform()), inside());
    const c = place('stellate', pos);
    pb('stellate').add(morphGeometry(stellate(2000 + i * 7), xform(pos)), c.index);
  }
  for (let i = 0; i < 12; i++) {
    const pos = new THREE.Vector3(inside(), depthToY(0.12 + 0.82 * rng.uniform()), inside());
    const c = place('basket', pos);
    const m = buildMorphology('interneuron', 3000 + i * 11, { lean: true });
    pb('basket').add(morphGeometry(m, xform(pos)), c.index);
  }

  /* ------------------------------------------------ vasculature */
  const vessels = pb('vessels');
  const vesselPaths: THREE.Vector3[][] = [];
  const vesselCell = place('vessels', new THREE.Vector3(0, THICKNESS / 2, 0)).index;
  const grow = (start: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number) => {
    const pts = [start.clone()];
    const d = dir.clone();
    const p = start.clone();
    const steps = Math.max(3, Math.round(len / 3));
    for (let k = 0; k < steps; k++) {
      d.add(new THREE.Vector3(rng.gauss(), rng.gauss(), rng.gauss()).multiplyScalar(0.28)).normalize();
      p.addScaledVector(d, len / steps);
      p.x = THREE.MathUtils.clamp(p.x, -WIDTH / 2 + 1, WIDTH / 2 - 1);
      p.z = THREE.MathUtils.clamp(p.z, -WIDTH / 2 + 1, WIDTH / 2 - 1);
      p.y = THREE.MathUtils.clamp(p.y, -WM_DEPTH + 2, THICKNESS);
      pts.push(p.clone());
    }
    vessels.add(tubeLow(pts, r, r * 0.92, 7), vesselCell);
    vesselPaths.push(pts);
    if (depth > 0)
      for (let b = 0; b < 2; b++) {
        const nd = new THREE.Vector3(rng.gauss(), rng.gauss() * 0.6, rng.gauss()).normalize();
        grow(pts[Math.floor(pts.length * (0.4 + 0.5 * rng.uniform()))], nd, len * 0.75, Math.max(0.3, r * 0.72), depth - 1);
      }
  };
  // penetrating arterioles from the pia, each feeding capillary trees
  for (let a = 0; a < 4; a++) {
    const top = new THREE.Vector3(inside(10), THICKNESS + 2, inside(10));
    const trunk: THREE.Vector3[] = [top.clone()];
    const p = top.clone();
    for (let k = 0; k < 18; k++) {
      p.add(new THREE.Vector3(rng.gauss() * 0.6, -THICKNESS / 16, rng.gauss() * 0.6));
      trunk.push(p.clone());
    }
    vessels.add(tubeLow(trunk, 1.1, 0.6, 10), vesselCell);
    vesselPaths.push(trunk);
    for (let k = 2; k < trunk.length - 1; k += 2) grow(trunk[k], new THREE.Vector3(rng.gauss(), -0.2, rng.gauss()).normalize(), 22, 0.42, 2);
  }
  // pial arteries running over the surface
  for (let a = 0; a < 3; a++) {
    const z = inside(8);
    const pts = Array.from({ length: 12 }, (_, i) => new THREE.Vector3(-WIDTH / 2 + (i / 11) * WIDTH, THICKNESS + 2.2 + Math.sin(i + a) * 0.6, z + Math.sin(i * 0.7 + a) * 4));
    vessels.add(tubeLow(pts, 1.6, 1.6, 12), vesselCell);
    vesselPaths.push(pts);
  }
  // red blood cells inside capillaries (illustrative markers along vessel paths)
  const rbc: TissueData['rbc'] = [];
  for (const path of vesselPaths)
    for (let k = 1; k < path.length; k += 2)
      if (rng.uniform() < 0.5) rbc.push({ pos: path[k].clone(), dir: path[k].clone().sub(path[k - 1]).normalize() });

  /* ------------------------------------------------ glia */
  const nearestVessel = (p: THREE.Vector3) => {
    let best = p;
    let bd = Infinity;
    for (const path of vesselPaths)
      for (const q of path) {
        const d = q.distanceToSquared(p);
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
    return { point: best, dist: Math.sqrt(bd) };
  };
  const endfeetList: THREE.BufferGeometry[] = [];
  const bushy = (b: PartBuilder, cell: number, pos: THREE.Vector3, n: number, len: number, r: number, depth: number, jitter: number) => {
    for (let k = 0; k < n; k++) {
      const dir = new THREE.Vector3(rng.gauss(), rng.gauss(), rng.gauss()).normalize();
      const branch = (p0: THREE.Vector3, d0: THREE.Vector3, L: number, rr: number, dd: number) => {
        const pts = [p0.clone()];
        const d = d0.clone();
        const p = p0.clone();
        for (let s = 0; s < 4; s++) {
          d.add(new THREE.Vector3(rng.gauss(), rng.gauss(), rng.gauss()).multiplyScalar(jitter)).normalize();
          p.addScaledVector(d, L / 4);
          pts.push(p.clone());
        }
        b.add(tubeLow(pts, rr, rr * 0.6, 4), cell);
        if (dd > 0) for (let q = 0; q < 2; q++) branch(p, d.clone().add(new THREE.Vector3(rng.gauss(), rng.gauss(), rng.gauss()).multiplyScalar(0.8)).normalize(), L * 0.65, rr * 0.7, dd - 1);
      };
      branch(pos, dir, len, r, depth);
    }
  };
  for (let i = 0; i < 26; i++) {
    const pos = new THREE.Vector3(inside(), depthToY(0.04 + 0.92 * rng.uniform()), inside());
    const c = place('astrocyte', pos);
    const b = pb('astrocyte');
    const s = blob([pos.x, pos.y, pos.z], [0.6, 0.6, 0.6], undefined, undefined, 10);
    s.deleteAttribute('uv');
    b.add(s, c.index);
    bushy(b, c.index, pos, 12, 4.5, 0.16, 2, 0.45);
    // endfoot process to the nearest vessel
    const v = nearestVessel(pos);
    if (v.dist < 30) {
      const mid = pos.clone().lerp(v.point, 0.5).add(new THREE.Vector3(rng.gauss(), rng.gauss(), rng.gauss()).multiplyScalar(1.5));
      b.add(tubeLow([pos, mid, v.point], 0.22, 0.3, 5), c.index);
      const foot = blob([v.point.x, v.point.y, v.point.z], [0.9, 0.9, 0.9], (n) => 1 + 0.1 * n.y, undefined, 10);
      foot.deleteAttribute('uv');
      endfeetList.push(foot);
    }
  }
  for (let i = 0; i < 22; i++) {
    const pos = new THREE.Vector3(inside(), rng.uniform() < 0.4 ? -WM_DEPTH * 0.9 * rng.uniform() : depthToY(0.5 + 0.48 * rng.uniform()), inside());
    const c = place('microglia', pos);
    const b = pb('microglia');
    const s = blob([pos.x, pos.y, pos.z], [0.55, 0.38, 0.45], undefined, undefined, 10);
    s.deleteAttribute('uv');
    b.add(s, c.index);
    bushy(b, c.index, pos, 5, 4.0, 0.08, 3, 0.6);
  }
  // oligodendrocytes: processes ending on myelin segments of vertical axons
  const myelinList: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 24; i++) {
    const inWM = rng.uniform() < 0.5;
    const pos = new THREE.Vector3(inside(), inWM ? -WM_DEPTH * 0.85 * rng.uniform() : depthToY(0.6 + 0.38 * rng.uniform()), inside());
    const c = place('oligodendrocyte', pos);
    const b = pb('oligodendrocyte');
    const s = blob([pos.x, pos.y, pos.z], [0.5, 0.5, 0.5], undefined, undefined, 10);
    s.deleteAttribute('uv');
    b.add(s, c.index);
    for (let k = 0; k < 5; k++) {
      const target = pos.clone().add(new THREE.Vector3(rng.gauss() * 3.5, rng.gauss() * 2.5, rng.gauss() * 3.5));
      b.add(tubeLow([pos, pos.clone().lerp(target, 0.5).add(new THREE.Vector3(0, 0.6, 0)), target], 0.08, 0.06, 4), c.index);
      // myelin internode: horizontal in white matter, vertical in grey matter
      const axis = inWM ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const seg = new THREE.CapsuleGeometry(0.32, 6, 4, 10);
      if (inWM) seg.rotateZ(Math.PI / 2);
      seg.translate(target.x + axis.x * 0.1, target.y, target.z);
      seg.deleteAttribute('uv');
      myelinList.push(seg.toNonIndexed());
    }
  }

  /* ------------------------------------------------ white matter */
  const wm = pb('whiteMatter');
  const wmCell = place('whiteMatter', new THREE.Vector3(0, -WM_DEPTH / 2, 0)).index;
  for (let i = 0; i < 140; i++) {
    const y = -2 - rng.uniform() * (WM_DEPTH - 4);
    const z = inside(1);
    const pts = Array.from({ length: 8 }, (_, k) => new THREE.Vector3(-WIDTH / 2 + (k / 7) * WIDTH, y + Math.sin(k * 0.9 + i) * 0.6, z + Math.cos(k * 0.7 + i) * 0.8));
    wm.add(tubeLow(pts, 0.45, 0.45, 6), wmCell);
  }
  // descending axons of pyramidal cells entering the white matter
  for (let i = 0; i < 40; i++) {
    const x = inside(1);
    const z = inside(1);
    const pts = [new THREE.Vector3(x, depthToY(0.7), z), new THREE.Vector3(x + rng.gauss(), depthToY(0.9), z + rng.gauss()), new THREE.Vector3(x + rng.gauss() * 2, -3, z + rng.gauss() * 2), new THREE.Vector3(x + 6, -8, z)];
    wm.add(tubeLow(pts, 0.25, 0.3, 5), wmCell);
  }

  /* ------------------------------------------------ background somata (density by layer) */
  const somata: TissueData['somata'] = [];
  const dens: Record<string, [number, number]> = { L1: [40, 0.5], L2: [420, 0.7], L3: [520, 0.85], L4: [650, 0.6], L5: [300, 1.1], L6: [420, 0.8] };
  for (const L of CORTICAL_LAYERS) {
    const [n, r] = dens[L.id];
    for (let k = 0; k < n; k++)
      somata.push({ pos: new THREE.Vector3(inside(1), depthToY(L.top + (L.bottom - L.top) * rng.uniform()), inside(1)), r: r * (0.75 + 0.5 * rng.uniform()) });
  }

  const parts = [...builders.entries()].map(([cls, b]) => b.build(cls)).filter((x): x is TissuePart => !!x);
  const myelin = mergeGeometries(myelinList) ?? new THREE.BufferGeometry();
  const endfeet = mergeGeometries(endfeetList) ?? new THREE.BufferGeometry();
  const stats: Record<string, number> = {};
  for (const c of cells) stats[c.cls] = (stats[c.cls] ?? 0) + 1;
  stats.somata = somata.length;
  return { parts, cells, somata, myelin, endfeet, rbc, stats };
}

/** Find which cell a picked triangle belongs to. */
export function cellOfTriangle(part: TissuePart, tri: number): number {
  let lo = 0;
  let hi = part.ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = part.ranges[mid];
    if (tri < r.start) hi = mid - 1;
    else if (tri >= r.end) lo = mid + 1;
    else return r.cell;
  }
  return -1;
}
