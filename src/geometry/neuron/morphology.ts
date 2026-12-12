import * as THREE from 'three';
import { RNG } from '../../sim/util/rng';
import type { NeuronTypeId } from '../../state/appStore';
import type { PartId } from '../../data/neurons';

/**
 * Stochastic neuron morphology generators.
 *
 * MODEL STATUS: simplified / illustrative geometry. Layouts follow the characteristic
 * architecture of each cell class (e.g. planar Purkinje espalier, pseudounipolar T-junction),
 * daughter radii at branch points follow Rall's 3/2 power rule for equal daughters
 * (r_d = r_p · 2^(−2/3)), but trees are generated, not reconstructed from data.
 *
 * Units: 1 scene unit = 10 µm.
 */

const RALL = Math.pow(2, -2 / 3); // ≈ 0.63

export interface Branch {
  pts: THREE.Vector3[];
  r0: number;
  r1: number;
  part: 'dendrites' | 'axon' | 'terminals' | 'receptorEndings' | 'ais' | 'hillock';
  spiny?: boolean;
  /** internode covered by myelin (a node of Ranvier follows at its end) */
  myelinated?: boolean;
}

export interface Morphology {
  type: NeuronTypeId;
  branches: Branch[];
  myelin: { pts: THREE.Vector3[]; r: number }[];
  nodes: { pos: THREE.Vector3; dir: THREE.Vector3; r: number }[];
  boutons: { pos: THREE.Vector3; r: number }[];
  spines: { pos: THREE.Vector3; dir: THREE.Vector3; s: number }[];
  soma: { center: THREE.Vector3; radii: [number, number, number]; shape: 'pyramid' | 'round' | 'flask' | 'multipolar' };
  nucleus: { center: THREE.Vector3; r: number };
  targets: { kind: 'soma' | 'muscle'; pos: THREE.Vector3; r: number; dir?: THREE.Vector3; len?: number }[];
  /** ordered signal routes for the illustrative "fire" animation */
  routes: { pts: THREE.Vector3[]; saltatory: number[] /* indices of node points */; delay: number }[];
  /** a few dendritic input paths (distal → soma) */
  inputs: THREE.Vector3[][];
  bounds: THREE.Box3;
}

class Builder {
  rng: RNG;
  m: Morphology;
  constructor(type: NeuronTypeId, seed: number) {
    this.rng = new RNG(seed);
    this.m = {
      type,
      branches: [],
      myelin: [],
      nodes: [],
      boutons: [],
      spines: [],
      soma: { center: new THREE.Vector3(), radii: [1, 1, 1], shape: 'round' },
      nucleus: { center: new THREE.Vector3(), r: 0.5 },
      targets: [],
      routes: [],
      inputs: [],
      bounds: new THREE.Box3(),
    };
  }

  randUnit(): THREE.Vector3 {
    const v = new THREE.Vector3(this.rng.gauss(), this.rng.gauss(), this.rng.gauss());
    return v.normalize();
  }

  /** a tortuous path from p along dir */
  path(p: THREE.Vector3, dir: THREE.Vector3, len: number, opts: { steps?: number; jitter?: number; tropism?: THREE.Vector3; tropK?: number; plane?: THREE.Vector3 } = {}) {
    const steps = opts.steps ?? Math.max(3, Math.round(len / 1.2));
    const pts = [p.clone()];
    const d = dir.clone().normalize();
    const cur = p.clone();
    const seg = len / steps;
    for (let i = 0; i < steps; i++) {
      const j = this.randUnit().multiplyScalar(opts.jitter ?? 0.25);
      d.add(j);
      if (opts.tropism) d.addScaledVector(opts.tropism, opts.tropK ?? 0.1);
      if (opts.plane) d.addScaledVector(opts.plane, -d.dot(opts.plane) * 0.9);
      d.normalize();
      cur.addScaledVector(d, seg);
      pts.push(cur.clone());
    }
    return { pts, end: cur.clone(), dir: d.clone() };
  }

  /**
   * Recursive bifurcating tree. Returns terminal tips.
   */
  tree(
    p: THREE.Vector3,
    dir: THREE.Vector3,
    o: {
      len: number;
      r: number;
      depth: number;
      angle: number;
      lenDecay?: number;
      part: Branch['part'];
      spiny?: boolean;
      jitter?: number;
      tropism?: THREE.Vector3;
      tropK?: number;
      plane?: THREE.Vector3;
      minR?: number;
    },
    tips: { pos: THREE.Vector3; path: THREE.Vector3[] }[] = [],
    trail: THREE.Vector3[] = [],
  ) {
    const len = o.len * (0.75 + 0.5 * this.rng.uniform());
    const { pts, end, dir: d } = this.path(p, dir, len, o);
    const r1 = Math.max(o.minR ?? 0.05, o.r * 0.88);
    this.m.branches.push({ pts, r0: o.r, r1, part: o.part, spiny: o.spiny });
    const myTrail = [...trail, ...pts];
    if (o.depth <= 0) {
      tips.push({ pos: end, path: myTrail });
      return tips;
    }
    const rc = Math.max(o.minR ?? 0.05, r1 * RALL);
    // branching plane: random perpendicular (or within the given plane)
    let perp = new THREE.Vector3().crossVectors(d, o.plane ?? this.randUnit()).normalize();
    if (perp.lengthSq() < 1e-6) perp = this.randUnit();
    const a = o.angle * (0.7 + 0.6 * this.rng.uniform());
    for (const s of [-1, 1]) {
      const cd = d.clone().applyAxisAngle(o.plane ? o.plane : perp, s * a * (0.6 + 0.4 * this.rng.uniform()));
      this.tree(end, cd, { ...o, len: o.len * (o.lenDecay ?? 0.8), r: rc, depth: o.depth - 1 }, tips, myTrail);
    }
    return tips;
  }

  /** Myelinated axon segment: internodes with nodes between; returns path and node indices. */
  myelinated(p: THREE.Vector3, dir: THREE.Vector3, n: number, internode: number, r: number, opts: { jitter?: number; tropism?: THREE.Vector3; tropK?: number } = {}) {
    const route: THREE.Vector3[] = [p.clone()];
    const nodeIdx: number[] = [];
    let cur = p.clone();
    let d = dir.clone().normalize();
    for (let k = 0; k < n; k++) {
      const { pts, end, dir: nd } = this.path(cur, d, internode, { steps: 6, jitter: opts.jitter ?? 0.06, tropism: opts.tropism, tropK: opts.tropK });
      this.m.branches.push({ pts, r0: r, r1: r, part: 'axon', myelinated: true });
      this.m.myelin.push({ pts: pts.slice(1, -1).length >= 2 ? trimPath(pts, 0.25) : pts, r: r * 1.9 });
      route.push(...pts.slice(1));
      this.m.nodes.push({ pos: end.clone(), dir: nd.clone(), r: r * 1.15 });
      nodeIdx.push(route.length - 1);
      cur = end;
      d = nd;
    }
    return { route, nodeIdx, end: cur, dir: d };
  }

  boutonsOnTips(tips: { pos: THREE.Vector3 }[], r: number) {
    for (const t of tips) this.m.boutons.push({ pos: t.pos.clone(), r: r * (0.8 + 0.4 * this.rng.uniform()) });
  }

  enPassant(every = 3, r = 0.28) {
    for (const b of this.m.branches) {
      if (b.part !== 'terminals') continue;
      for (let i = every; i < b.pts.length - 1; i += every) this.m.boutons.push({ pos: b.pts[i].clone(), r: r * 0.75 });
    }
  }

  addSpines(density = 0.7) {
    for (const b of this.m.branches) {
      if (!b.spiny) continue;
      for (let i = 1; i < b.pts.length; i++) {
        const a = b.pts[i - 1];
        const c = b.pts[i];
        const segLen = a.distanceTo(c);
        const n = Math.floor(segLen * density + this.rng.uniform());
        const t = new THREE.Vector3().subVectors(c, a).normalize();
        for (let k = 0; k < n; k++) {
          const u = this.rng.uniform();
          const pos = a.clone().lerp(c, u);
          let dir = this.randUnit();
          dir.addScaledVector(t, -dir.dot(t)).normalize();
          const rr = b.r0 + (b.r1 - b.r0) * ((i - 1 + u) / (b.pts.length - 1));
          pos.addScaledVector(dir, rr * 0.8);
          this.m.spines.push({ pos, dir, s: 0.8 + 0.5 * this.rng.uniform() });
        }
      }
    }
  }

  finish() {
    const b = this.m.bounds;
    b.makeEmpty();
    for (const br of this.m.branches) for (const p of br.pts) b.expandByPoint(p);
    for (const t of this.m.targets) b.expandByPoint(t.pos);
    return this.m;
  }
}

function trimPath(pts: THREE.Vector3[], gap: number) {
  // shorten both ends slightly so nodes show between internodes
  const out = pts.map((p) => p.clone());
  const s = out[0].clone().lerp(out[1], Math.min(0.9, gap / Math.max(1e-6, out[0].distanceTo(out[1]))));
  const n = out.length;
  const e = out[n - 1].clone().lerp(out[n - 2], Math.min(0.9, gap / Math.max(1e-6, out[n - 1].distanceTo(out[n - 2]))));
  out[0] = s;
  out[n - 1] = e;
  return out;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/* ---------------------------------------------------------------- cell classes */

export interface MorphOptions {
  /** apical dendrite length (scene units, 10 µm) — set by the cell's laminar position */
  apical?: number;
  /** overall size factor for soma and dendrite radii */
  scale?: number;
  /** number of myelinated internodes on the main axon */
  internodes?: number;
  /** omit target cells and recurrent detail (used in dense tissue) */
  lean?: boolean;
}

function pyramidal(seed: number, o: MorphOptions = {}): Morphology {
  const B = new Builder('pyramidal', seed);
  const m = B.m;
  const sc = o.scale ?? 1;
  m.soma = { center: V(0, 0, 0), radii: [1.15 * sc, 1.5 * sc, 1.15 * sc], shape: 'pyramid' };
  m.nucleus = { center: V(0, -0.1, 0), r: 0.55 * sc };
  const up = V(0, 1, 0);
  // apical trunk
  const apical = o.apical ?? 46;
  const trunk = B.path(V(0, 1.3 * sc, 0), up, apical, { steps: Math.max(8, Math.round(apical / 1.5)), jitter: 0.05, tropism: up, tropK: 0.25 });
  m.branches.push({ pts: trunk.pts, r0: 0.6 * sc, r1: 0.28, part: 'dendrites', spiny: true });
  // oblique dendrites
  for (let i = 4; i < trunk.pts.length - 4; i += 3) {
    const side = B.randUnit().setY(0).normalize();
    const dir = side.multiplyScalar(1).add(V(0, 0.5, 0)).normalize();
    B.tree(trunk.pts[i], dir, { len: 7, r: 0.22, depth: 1, angle: 0.5, part: 'dendrites', spiny: true, jitter: 0.2, minR: 0.08 });
  }
  // apical tuft
  for (let k = 0; k < 3; k++) {
    const dir = B.randUnit().setY(0).normalize().multiplyScalar(0.8).add(V(0, 1, 0)).normalize();
    B.tree(trunk.end, dir, { len: 8, r: 0.22, depth: 3, angle: 0.55, part: 'dendrites', spiny: true, jitter: 0.2, tropism: up, tropK: 0.05, minR: 0.07 });
  }
  // basal dendrites
  for (let k = 0; k < 6; k++) {
    const ang = (k / 6) * Math.PI * 2 + B.rng.uniform() * 0.5;
    const dir = V(Math.cos(ang), -0.35 - 0.3 * B.rng.uniform(), Math.sin(ang)).normalize();
    B.tree(V(0, -0.5, 0).addScaledVector(dir, 0.9 * sc), dir, { len: 6.5 * sc, r: 0.4 * sc, depth: 3, angle: 0.55, part: 'dendrites', spiny: true, jitter: 0.25, minR: 0.07 });
  }
  // input paths for animation: a tuft tip and a basal tip back to soma
  m.inputs.push([...trunk.pts].reverse());
  // axon
  axonStart(B, V(0, -1.4 * sc, 0), V(0, -1, 0));
  const my = B.myelinated(V(0, -1.4 * sc - 3.8, 0), V(0, -1, 0), o.internodes ?? 5, 7, 0.22, { jitter: 0.04 });
  // recurrent collaterals from nodes 1 & 3
  const routes: Morphology['routes'] = [];
  for (const ni of [1, 3].filter((k) => k < m.nodes.length)) {
    const node = m.nodes[ni];
    const dir = B.randUnit().setY(0.6).normalize();
    const tips = B.tree(node.pos, dir, { len: 7, r: 0.09, depth: 3, angle: 0.6, part: 'terminals', jitter: 0.3, tropism: V(0, 1, 0), tropK: 0.05, minR: 0.05 });
    B.boutonsOnTips(tips, 0.32);
    for (const t of tips.slice(0, 4)) routes.push({ pts: t.path, saltatory: [], delay: 0 });
  }
  // terminal arbor at the end of the (truncated) main axon
  const tips = B.tree(my.end, my.dir, { len: 5, r: 0.12, depth: o.lean ? 2 : 4, angle: 0.65, part: 'terminals', jitter: 0.3, minR: 0.05 });
  B.boutonsOnTips(tips, 0.34);
  B.enPassant(3);
  m.routes.push({ pts: [V(0, -1.4, 0), V(0, -2.4, 0), V(0, -5.2, 0), ...my.route], saltatory: my.nodeIdx.map((i) => i + 3), delay: 0 });
  for (const t of tips) m.routes.push({ pts: t.path, saltatory: [], delay: 1 });
  for (const r of routes) m.routes.push({ ...r, delay: 0.5 });
  if (!o.lean) B.addSpines(0.9);
  return B.finish();
}

function axonStart(B: Builder, from: THREE.Vector3, dir: THREE.Vector3, r = 0.22) {
  const hillEnd = from.clone().addScaledVector(dir, 1.0);
  B.m.branches.push({ pts: [from.clone(), from.clone().addScaledVector(dir, 0.5), hillEnd], r0: r * 2.4, r1: r * 1.05, part: 'hillock' });
  const aisEnd = hillEnd.clone().addScaledVector(dir, 2.8);
  B.m.branches.push({ pts: [hillEnd, hillEnd.clone().lerp(aisEnd, 0.5), aisEnd], r0: r, r1: r, part: 'ais' });
  return aisEnd;
}

function purkinje(seed: number): Morphology {
  const B = new Builder('purkinje', seed);
  const m = B.m;
  m.soma = { center: V(0, 0, 0), radii: [1.4, 1.6, 1.4], shape: 'flask' };
  m.nucleus = { center: V(0, -0.15, 0), r: 0.6 };
  const plane = V(0, 0, 1); // tree lies in the x-y plane (sagittal plane of the folium)
  const primary = B.path(V(0, 1.5, 0), V(0, 1, 0), 4, { steps: 4, jitter: 0.05 });
  m.branches.push({ pts: primary.pts, r0: 0.75, r1: 0.6, part: 'dendrites' });
  for (const s of [-1, 1]) {
    const dir = V(s * 0.9, 0.6, 0).normalize();
    B.tree(primary.end, dir, {
      len: 4.2,
      r: 0.45,
      depth: 6,
      angle: 0.6,
      lenDecay: 0.86,
      part: 'dendrites',
      spiny: true,
      jitter: 0.18,
      plane,
      tropism: V(0, 1, 0),
      tropK: 0.12,
      minR: 0.06,
    });
  }
  m.inputs.push([...primary.pts].reverse());
  // flatten everything into the plane a bit more
  for (const b of m.branches) for (const p of b.pts) p.z *= 0.25;
  axonStart(B, V(0, -1.6, 0), V(0, -1, 0));
  const my = B.myelinated(V(0, -5.4, 0), V(0.05, -1, 0), 4, 6, 0.2);
  // recurrent collateral
  const col = B.tree(m.nodes[0].pos, V(1, 0.8, 0).normalize(), { len: 5, r: 0.08, depth: 2, angle: 0.6, part: 'terminals', jitter: 0.3, minR: 0.05 });
  B.boutonsOnTips(col, 0.3);
  // terminals onto a deep cerebellar nucleus neuron
  const target = my.end.clone().add(V(0, -3.2, 0));
  m.targets.push({ kind: 'soma', pos: target, r: 1.6 });
  const tips = B.tree(my.end, my.dir, { len: 2.2, r: 0.11, depth: 3, angle: 0.8, part: 'terminals', jitter: 0.25, minR: 0.05 });
  for (const t of tips) {
    const toward = target.clone().sub(t.pos).normalize();
    t.pos.copy(target.clone().addScaledVector(toward, -1.75));
  }
  B.boutonsOnTips(tips, 0.36);
  m.routes.push({ pts: [V(0, -1.6, 0), V(0, -2.6, 0), V(0, -5.4, 0), ...my.route], saltatory: my.nodeIdx.map((i) => i + 3), delay: 0 });
  for (const t of col) m.routes.push({ pts: t.path, saltatory: [], delay: 0.3 });
  B.addSpines(1.1);
  return B.finish();
}

function interneuron(seed: number, o: MorphOptions = {}): Morphology {
  const B = new Builder('interneuron', seed);
  const m = B.m;
  m.soma = { center: V(0, 0, 0), radii: [0.85, 0.95, 0.85], shape: 'round' };
  m.nucleus = { center: V(0, 0, 0), r: 0.45 };
  for (let k = 0; k < 5; k++) {
    const dir = B.randUnit();
    B.tree(dir.clone().multiplyScalar(0.8), dir, { len: 5, r: 0.28, depth: 2, angle: 0.5, part: 'dendrites', jitter: 0.2, minR: 0.08 });
  }
  const first = B.m.branches[0];
  m.inputs.push([...first.pts].reverse());
  const aisEnd = axonStart(B, V(0, -0.9, 0), V(0.2, -1, 0).normalize(), 0.15);
  // dense local axonal arbor (unmyelinated); its first segment is the main axon
  const firstAxonBranch = m.branches.length;
  const tips = B.tree(aisEnd, V(0.3, -1, 0.1).normalize(), { len: 4.5, r: 0.13, depth: 5, angle: 0.75, lenDecay: 0.85, part: 'terminals', jitter: 0.35, minR: 0.045 });
  m.branches[firstAxonBranch].part = 'axon';
  // pericellular baskets around target pyramidal somata (omitted in dense tissue views)
  const targets = o.lean ? [] : [V(9, -4, 3), V(-8, -6, -2), V(3, -11, -5), V(-4, 2, 8)];
  const routes: Morphology['routes'] = [];
  targets.forEach((tp, ti) => {
    m.targets.push({ kind: 'soma', pos: tp, r: 1.3 });
    const from = tips[(ti * 7) % tips.length];
    const conn = B.path(from.pos, tp.clone().sub(from.pos).normalize(), from.pos.distanceTo(tp) - 1.6, { jitter: 0.12, tropism: tp.clone().sub(from.pos).normalize(), tropK: 0.3 });
    m.branches.push({ pts: conn.pts, r0: 0.06, r1: 0.06, part: 'terminals' });
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const ring: THREE.Vector3[] = [];
      for (let s = 0; s <= 6; s++) {
        const th = a + s * 0.25;
        const lat = -0.6 + s * 0.2;
        ring.push(tp.clone().add(V(Math.cos(th) * 1.5 * Math.cos(lat), Math.sin(lat) * 1.5, Math.sin(th) * 1.5 * Math.cos(lat))));
      }
      m.branches.push({ pts: [conn.end, ...ring], r0: 0.05, r1: 0.045, part: 'terminals' });
      for (let s = 2; s <= 6; s += 2) m.boutons.push({ pos: ring[s].clone(), r: 0.26 });
    }
    routes.push({ pts: [...from.path, ...conn.pts], saltatory: [], delay: 0 });
  });
  B.boutonsOnTips(tips, 0.28);
  B.enPassant(2, 0.3);
  for (const t of tips.filter((_, i) => i % 3 === 0)) routes.push({ pts: t.path, saltatory: [], delay: 0 });
  m.routes.push(...routes);
  return B.finish();
}

function motor(seed: number): Morphology {
  const B = new Builder('motor', seed);
  const m = B.m;
  m.soma = { center: V(0, 0, 0), radii: [2.4, 2.2, 2.4], shape: 'multipolar' };
  m.nucleus = { center: V(0, 0.1, 0), r: 0.9 };
  for (let k = 0; k < 8; k++) {
    const dir = B.randUnit();
    if (dir.y < -0.6) dir.y = -dir.y; // keep the axon pole free
    B.tree(dir.clone().multiplyScalar(2.1), dir, { len: 8, r: 0.6, depth: 4, angle: 0.5, part: 'dendrites', jitter: 0.18, minR: 0.08, lenDecay: 0.85 });
  }
  m.inputs.push([...m.branches[0].pts].reverse());
  axonStart(B, V(0, -2.2, 0), V(0, -1, 0), 0.38);
  const my = B.myelinated(V(0, -6.0, 0), V(0.25, -1, 0), 6, 9, 0.38, { tropism: V(1, -0.2, 0).normalize(), tropK: 0.06, jitter: 0.03 });
  // recurrent collateral → Renshaw cell
  const renshaw = m.nodes[0].pos.clone().add(V(-6, 3, 2));
  m.targets.push({ kind: 'soma', pos: renshaw, r: 1.0 });
  const col = B.path(m.nodes[0].pos, renshaw.clone().sub(m.nodes[0].pos).normalize(), m.nodes[0].pos.distanceTo(renshaw) - 1.2, { jitter: 0.12 });
  m.branches.push({ pts: col.pts, r0: 0.12, r1: 0.1, part: 'terminals' });
  m.boutons.push({ pos: col.end.clone(), r: 0.4 });
  // neuromuscular junction on a muscle fibre
  const fibreDir = my.dir.clone().normalize();
  const fibrePos = my.end.clone().addScaledVector(fibreDir, 3.2);
  m.targets.push({ kind: 'muscle', pos: fibrePos, r: 1.6, dir: new THREE.Vector3(0, 0, 1), len: 26 });
  const tips = B.tree(my.end, fibreDir, { len: 2.0, r: 0.22, depth: 3, angle: 0.7, part: 'terminals', jitter: 0.25, minR: 0.07 });
  for (const t of tips) {
    const toFibre = fibrePos.clone().sub(t.pos);
    toFibre.z = 0;
    t.pos.add(toFibre.multiplyScalar(0.25));
  }
  B.boutonsOnTips(tips, 0.5);
  m.routes.push({ pts: [V(0, -2.2, 0), V(0, -3.2, 0), V(0, -6.0, 0), ...my.route], saltatory: my.nodeIdx.map((i) => i + 3), delay: 0 });
  for (const t of tips) m.routes.push({ pts: t.path, saltatory: [], delay: 1 });
  m.routes.push({ pts: col.pts, saltatory: [], delay: 0.15 });
  return B.finish();
}

function sensory(seed: number): Morphology {
  const B = new Builder('sensory', seed);
  const m = B.m;
  m.soma = { center: V(0, 0, 0), radii: [2.1, 2.1, 2.1], shape: 'round' };
  m.nucleus = { center: V(0.2, 0.2, 0), r: 0.85 };
  // coiled initial segment (glomerulus)
  const coil: THREE.Vector3[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const a = t * Math.PI * 5;
    coil.push(V(Math.cos(a) * 0.7 * (1 - t * 0.4), -2.1 - t * 4, Math.sin(a) * 0.7 * (1 - t * 0.4)));
  }
  m.branches.push({ pts: [V(0, -1.9, 0), ...coil], r0: 0.3, r1: 0.26, part: 'axon' });
  const tj = V(0, -8.2, 0);
  m.branches.push({ pts: [coil[coil.length - 1], tj], r0: 0.26, r1: 0.26, part: 'axon' });
  // peripheral branch (to skin) — larger, myelinated
  const per = B.myelinated(tj, V(1, -0.1, 0), 5, 8, 0.28, { jitter: 0.04 });
  const endings = B.tree(per.end, per.dir, { len: 2.6, r: 0.14, depth: 4, angle: 0.7, part: 'receptorEndings', jitter: 0.35, minR: 0.04 });
  // central branch (into the dorsal horn) — myelinated, ends in boutons
  const cen = B.myelinated(tj, V(-1, -0.05, 0), 3, 7, 0.22, { jitter: 0.04 });
  const tips = B.tree(cen.end, cen.dir, { len: 2.6, r: 0.11, depth: 3, angle: 0.7, part: 'terminals', jitter: 0.3, minR: 0.05 });
  B.boutonsOnTips(tips, 0.32);
  m.targets.push({ kind: 'soma', pos: cen.end.clone().add(V(-4, -1.5, 0)), r: 1.2 });
  // signal flows periphery → T-junction → centre (and bypasses the soma)
  const inbound = [...per.route].reverse();
  for (const e of endings.slice(0, 6)) m.inputs.push([...e.path].reverse());
  m.routes.push({
    pts: [...inbound, ...cen.route.slice(1)],
    saltatory: [...per.nodeIdx.map((i) => inbound.length - 1 - i), ...cen.nodeIdx.map((i) => inbound.length - 1 + i)].filter((i) => i >= 0),
    delay: 0,
  });
  for (const t of tips) m.routes.push({ pts: t.path, saltatory: [], delay: 1 });
  return B.finish();
}

/** Layer-4 spiny stellate cell: star-shaped spiny dendrites, no apical dendrite, local ascending axon. */
export function stellate(seed: number): Morphology {
  const B = new Builder('pyramidal', seed);
  const m = B.m;
  m.soma = { center: V(0, 0, 0), radii: [0.75, 0.8, 0.75], shape: 'multipolar' };
  m.nucleus = { center: V(0, 0, 0), r: 0.4 };
  for (let k = 0; k < 7; k++) {
    const d = B.randUnit();
    d.y *= 0.6; // dendrites stay mostly within layer 4
    d.normalize();
    B.tree(d.clone().multiplyScalar(0.7), d, { len: 4.2, r: 0.26, depth: 2, angle: 0.55, part: 'dendrites', spiny: true, jitter: 0.25, minR: 0.06 });
  }
  const aisEnd = axonStart(B, V(0, -0.8, 0), V(0, -1, 0), 0.12);
  // axon turns upwards to layer 2/3 (the canonical L4 → L2/3 projection)
  const asc = B.path(aisEnd, V(0.2, 1, 0).normalize(), 22, { jitter: 0.12, tropism: V(0, 1, 0), tropK: 0.2 });
  m.branches.push({ pts: [aisEnd, ...asc.pts], r0: 0.1, r1: 0.08, part: 'axon' });
  const tips = B.tree(asc.end, V(0, 1, 0), { len: 4, r: 0.07, depth: 3, angle: 0.8, part: 'terminals', jitter: 0.3, minR: 0.04 });
  B.boutonsOnTips(tips, 0.25);
  return B.finish();
}

export function buildMorphology(type: NeuronTypeId, seed = 3, opts: MorphOptions = {}): Morphology {
  switch (type) {
    case 'pyramidal':
      return pyramidal(seed, opts);
    case 'purkinje':
      return purkinje(seed);
    case 'interneuron':
      return interneuron(seed, opts);
    case 'motor':
      return motor(seed);
    case 'sensory':
      return sensory(seed);
  }
}

/** Parts present in each morphology (sensory neurons have no dendrites, etc.). */
export function partsOf(m: Morphology): PartId[] {
  const s = new Set<PartId>(['soma', 'nucleus']);
  for (const b of m.branches) s.add(b.part);
  if (m.spines.length) s.add('spines');
  if (m.myelin.length) s.add('myelin');
  if (m.nodes.length) s.add('nodes');
  if (m.boutons.length) s.add('boutons');
  if (m.targets.length) s.add('targets');
  if (m.branches.some((b) => b.part === 'axon')) s.add('axon');
  const order: PartId[] = ['dendrites', 'spines', 'receptorEndings', 'soma', 'nucleus', 'hillock', 'ais', 'axon', 'myelin', 'nodes', 'terminals', 'boutons', 'targets'];
  return order.filter((p) => s.has(p));
}
