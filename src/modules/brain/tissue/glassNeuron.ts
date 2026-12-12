import * as THREE from 'three';
import type { NeuronTypeId } from '../../../state/appStore';

/**
 * Stylised neurons for the tissue fly-in: a soma that flows into a few thick, tapering
 * processes which branch and thin to points — the look of a micrograph rendering rather
 * than a reconstruction. Per-vertex `aPath` (path distance from the soma, scene units)
 * lets the shader run a pulse outward along every process when the cell fires.
 * Scale: 1 scene unit ≈ 10 µm (shapes are schematic; see the Models guide).
 */
export interface GlassNeuron {
  geometry: THREE.BufferGeometry;
  somaR: number;
  nucleus: THREE.Vector3;
  nucleusR: number;
  maxPath: number;
}

interface Proc {
  dir: THREE.Vector3;
  len: number;
  r0: number;
  depth: number;
  branches: number;
  kind: number; // 1 dendrite, 2 axon
  wobble: number;
  taper: number;
  planar?: boolean;
  /** optional fixed children at the end (T-junction of the sensory neuron) */
  endSplit?: Proc[];
}

interface Acc {
  pos: number[];
  nrm: number[];
  path: number[];
  kind: number[];
  idx: number[];
  maxPath: number;
}

function rng(seed: number) {
  let s = Math.max(1, Math.floor(seed)) % 2147483647;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function addTube(A: Acc, pts: THREE.Vector3[], radii: number[], paths: number[], kind: number, radial: number) {
  const n = pts.length;
  if (n < 2) return;
  const T: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    T.push(b.clone().sub(a).normalize());
  }
  // parallel-transport frame
  let N = new THREE.Vector3(0, 1, 0);
  if (Math.abs(N.dot(T[0])) > 0.9) N.set(1, 0, 0);
  N.sub(T[0].clone().multiplyScalar(N.dot(T[0]))).normalize();
  const base = A.pos.length / 3;
  const B = new THREE.Vector3();
  const dir = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    N.sub(T[i].clone().multiplyScalar(N.dot(T[i]))).normalize();
    B.crossVectors(T[i], N);
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      dir.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
      A.pos.push(pts[i].x + dir.x * radii[i], pts[i].y + dir.y * radii[i], pts[i].z + dir.z * radii[i]);
      A.nrm.push(dir.x, dir.y, dir.z);
      A.path.push(paths[i]);
      A.kind.push(kind);
    }
    A.maxPath = Math.max(A.maxPath, paths[i]);
  }
  for (let i = 0; i < n - 1; i++)
    for (let k = 0; k < radial; k++) {
      const a = base + i * radial + k;
      const b = base + i * radial + ((k + 1) % radial);
      const c = a + radial;
      const d = b + radial;
      A.idx.push(a, c, b, b, c, d);
    }
}

function grow(A: Acc, R: () => number, start: THREE.Vector3, p: Proc, pathStart: number) {
  const n = Math.max(6, Math.round(p.len / 0.55));
  const pts: THREE.Vector3[] = [];
  const radii: number[] = [];
  const paths: number[] = [];
  const d = p.dir.clone().normalize();
  const pos = start.clone();
  const step = p.len / n;
  const jitter = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(pos.clone());
    radii.push(Math.max(0.025, p.r0 * Math.pow(1 - t, p.taper) + 0.02));
    paths.push(pathStart + t * p.len);
    jitter.set(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(p.wobble);
    if (p.planar) jitter.z *= 0.15;
    d.add(jitter).normalize();
    if (p.planar) {
      d.z *= 0.6;
      d.normalize();
    }
    pos.addScaledVector(d, step);
  }
  const radial = p.r0 > 0.35 ? 10 : 8;
  addTube(A, pts, radii, paths, p.kind, radial);
  if (p.endSplit) for (const c of p.endSplit) grow(A, R, pts[n - 1], c, paths[n - 1]);
  if (p.depth <= 0) return;
  for (let b = 0; b < p.branches; b++) {
    const k = Math.min(n - 2, Math.max(2, Math.round(n * (0.3 + R() * 0.5))));
    const t = new THREE.Vector3().subVectors(pts[k + 1], pts[k]).normalize();
    const axis = new THREE.Vector3(R() - 0.5, R() - 0.5, p.planar ? 0 : R() - 0.5).cross(t).normalize();
    if (p.planar) axis.set(0, 0, 1);
    const cd = t.clone().applyAxisAngle(axis, (R() < 0.5 ? -1 : 1) * (0.42 + R() * 0.5));
    grow(
      A,
      R,
      pts[k],
      { ...p, dir: cd, len: p.len * (0.48 + R() * 0.3), r0: radii[k] * 0.82, depth: p.depth - 1, endSplit: undefined },
      paths[k],
    );
  }
}

function procsFor(type: NeuronTypeId, R: () => number): { somaR: number; stretchY: number; procs: Proc[] } {
  const around = (y: number, spread = 0.25) => {
    const a = R() * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a), y + (R() - 0.5) * spread, Math.sin(a)).normalize();
  };
  const sphere = () => new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize();
  switch (type) {
    case 'pyramidal': {
      const procs: Proc[] = [
        { dir: new THREE.Vector3((R() - 0.5) * 0.15, 1, (R() - 0.5) * 0.15), len: 22 + R() * 7, r0: 1.05, depth: 2, branches: 3, kind: 1, wobble: 0.1, taper: 0.7 },
        { dir: new THREE.Vector3((R() - 0.5) * 0.2, -1, (R() - 0.5) * 0.2), len: 22 + R() * 6, r0: 0.34, depth: 1, branches: 2, kind: 2, wobble: 0.08, taper: 0.4 },
      ];
      const nb = 4 + Math.floor(R() * 3);
      for (let i = 0; i < nb; i++) procs.push({ dir: around(-0.35, 0.5), len: 9 + R() * 6, r0: 0.62, depth: 1, branches: 2, kind: 1, wobble: 0.2, taper: 1.0 });
      return { somaR: 2.1, stretchY: 1.3, procs };
    }
    case 'interneuron': {
      const procs: Proc[] = [{ dir: sphere(), len: 15, r0: 0.22, depth: 2, branches: 3, kind: 2, wobble: 0.3, taper: 0.4 }];
      for (let i = 0; i < 7; i++) procs.push({ dir: sphere(), len: 7 + R() * 5, r0: 0.48, depth: 1, branches: 2, kind: 1, wobble: 0.28, taper: 1.0 });
      return { somaR: 1.5, stretchY: 1, procs };
    }
    case 'purkinje':
      return {
        somaR: 2.3,
        stretchY: 1.2,
        procs: [
          { dir: new THREE.Vector3(0, 1, 0), len: 9, r0: 0.95, depth: 4, branches: 2, kind: 1, wobble: 0.22, taper: 0.75, planar: true },
          { dir: new THREE.Vector3(0, -1, 0), len: 22, r0: 0.3, depth: 1, branches: 1, kind: 2, wobble: 0.08, taper: 0.4 },
        ],
      };
    case 'motor': {
      const procs: Proc[] = [{ dir: sphere(), len: 30, r0: 0.45, depth: 0, branches: 0, kind: 2, wobble: 0.06, taper: 0.3 }];
      for (let i = 0; i < 7; i++) procs.push({ dir: sphere(), len: 15 + R() * 7, r0: 0.75, depth: 2, branches: 2, kind: 1, wobble: 0.2, taper: 0.9 });
      return { somaR: 2.6, stretchY: 1, procs };
    }
    case 'sensory': {
      const side = new THREE.Vector3(1, (R() - 0.5) * 0.2, (R() - 0.5) * 0.3).normalize();
      const branch = (d: THREE.Vector3): Proc => ({ dir: d, len: 26, r0: 0.45, depth: 0, branches: 0, kind: 2, wobble: 0.05, taper: 0.25 });
      return {
        somaR: 2.4,
        stretchY: 1,
        procs: [{ dir: new THREE.Vector3(0, -1, 0), len: 4.5, r0: 0.5, depth: 0, branches: 0, kind: 2, wobble: 0.1, taper: 0.1, endSplit: [branch(side), branch(side.clone().negate())] }],
      };
    }
  }
}

export function buildGlassNeuron(type: NeuronTypeId, seed: number): GlassNeuron {
  const R = rng(seed * 7919 + 13);
  const { somaR, stretchY, procs } = procsFor(type, R);
  const A: Acc = { pos: [], nrm: [], path: [], kind: [], idx: [], maxPath: 0 };

  // soma: a sphere pulled out into a cone along each primary process, so they flow out of it
  const sg = new THREE.SphereGeometry(1, 30, 22);
  const sp = sg.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const dirs = procs.map((p) => ({ d: p.dir.clone().normalize(), s: Math.min(1.4, (p.r0 / (somaR * 0.4)) * 0.75) }));
  for (let i = 0; i < sp.count; i++) {
    v.fromBufferAttribute(sp, i);
    let bulge = 0;
    for (const { d, s } of dirs) bulge += s * Math.pow(Math.max(0, v.dot(d)), 7);
    const r = somaR * (1 + Math.min(1.1, bulge));
    sp.setXYZ(i, v.x * r, v.y * r * stretchY, v.z * r);
  }
  sg.computeVertexNormals();
  const sn = sg.attributes.normal as THREE.BufferAttribute;
  const base = 0;
  for (let i = 0; i < sp.count; i++) {
    A.pos.push(sp.getX(i), sp.getY(i), sp.getZ(i));
    A.nrm.push(sn.getX(i), sn.getY(i), sn.getZ(i));
    A.path.push(0);
    A.kind.push(0);
  }
  const si = sg.index!;
  for (let i = 0; i < si.count; i++) A.idx.push(base + si.getX(i));
  sg.dispose();

  for (const p of procs) {
    const start = p.dir.clone().normalize().multiplyScalar(somaR * 0.55);
    start.y *= stretchY;
    grow(A, R, start, p, 0);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(A.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(A.nrm, 3));
  g.setAttribute('aPath', new THREE.Float32BufferAttribute(A.path, 1));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(A.kind, 1));
  g.setIndex(A.idx);
  g.computeBoundingSphere();
  return { geometry: g, somaR, nucleus: new THREE.Vector3(0, somaR * 0.08, 0), nucleusR: somaR * 0.5, maxPath: A.maxPath };
}
