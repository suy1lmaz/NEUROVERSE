import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PartId } from '../../data/neurons';
import { blob, profile, sweep } from '../tube';
import { Morphology } from './morphology';

export interface NeuronMeshes {
  parts: Partial<Record<PartId, THREE.BufferGeometry>>;
  boutons: { pos: THREE.Vector3; r: number }[];
  spines: { pos: THREE.Vector3; dir: THREE.Vector3; s: number }[];
  muscle?: { pos: THREE.Vector3; r: number; len: number };
}

function branchGeo(pts: THREE.Vector3[], r0: number, r1: number) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const radial = r0 > 0.35 ? 12 : r0 > 0.15 ? 8 : 6;
  return sweep(curve, { segments: Math.min(80, Math.max(4, pts.length * 2)), radial, radius: (t) => r0 + (r1 - r0) * t, caps: true });
}

function somaGeo(m: Morphology) {
  const { center, radii, shape } = m.soma;
  // directions of processes leaving the soma (to give it bumps where they emerge)
  const exits = m.branches
    .filter((b) => b.pts[0].distanceTo(center) < Math.max(...radii) * 1.6)
    .map((b) => b.pts[Math.min(1, b.pts.length - 1)].clone().sub(center).normalize());
  const deform = (n: THREE.Vector3) => {
    let d = 1;
    if (shape === 'pyramid') d *= 1 - 0.42 * Math.max(0, n.y) ** 1.5 + 0.1 * Math.max(0, -n.y);
    if (shape === 'flask') d *= 1 - 0.3 * Math.max(0, n.y) ** 2;
    if (shape === 'multipolar' || shape === 'pyramid' || shape === 'flask')
      for (const e of exits) d += 0.22 * Math.exp(-((1 - n.dot(e)) / 0.06));
    return d;
  };
  return blob([center.x, center.y, center.z], radii, deform, undefined, 56);
}

export function buildNeuronMeshes(m: Morphology): NeuronMeshes {
  const groups: Partial<Record<PartId, THREE.BufferGeometry[]>> = {};
  const push = (p: PartId, g: THREE.BufferGeometry) => (groups[p] ??= []).push(g);

  for (const b of m.branches) push(b.part, branchGeo(b.pts, b.r0, b.r1));
  push('soma', somaGeo(m));
  push('nucleus', blob([m.nucleus.center.x, m.nucleus.center.y, m.nucleus.center.z], [m.nucleus.r, m.nucleus.r, m.nucleus.r], (n) => 1 + 0.04 * n.x * n.y, undefined, 32));
  for (const s of m.myelin) {
    const curve = new THREE.CatmullRomCurve3(s.pts, false, 'centripetal');
    push('myelin', sweep(curve, { segments: 24, radial: 14, radius: profile([0.55, 0.95, 1, 1, 1, 1, 0.95, 0.55].map((v) => v * s.r)) }));
  }
  for (const n of m.nodes) {
    const a = n.pos.clone().addScaledVector(n.dir, -0.22);
    const b = n.pos.clone().addScaledVector(n.dir, 0.22);
    push('nodes', sweep(new THREE.LineCurve3(a, b), { segments: 2, radial: 12, radius: () => n.r * 1.25 }));
  }
  let muscle: NeuronMeshes['muscle'];
  for (const t of m.targets) {
    if (t.kind === 'soma') push('targets', blob([t.pos.x, t.pos.y, t.pos.z], [t.r, t.r * 1.1, t.r], (n) => 1 - 0.25 * Math.max(0, n.y) ** 2, undefined, 24));
    else {
      const dir = t.dir!.clone().normalize();
      const a = t.pos.clone().addScaledVector(dir, -t.len! / 2);
      const b = t.pos.clone().addScaledVector(dir, t.len! / 2);
      push('targets', sweep(new THREE.LineCurve3(a, b), { segments: 60, radial: 24, radius: () => t.r, bump: (u) => 1 + 0.02 * Math.sin(u * 220) }));
      muscle = { pos: t.pos, r: t.r, len: t.len! };
    }
  }
  const parts: NeuronMeshes['parts'] = {};
  for (const [k, list] of Object.entries(groups)) {
    const merged = mergeGeometries(list!.map((g) => (g.index ? g : g)), false);
    if (merged) {
      merged.computeBoundingSphere();
      parts[k as PartId] = merged;
    }
  }
  return { parts, boutons: m.boutons, spines: m.spines, muscle };
}

/** Unit "mushroom spine" geometry (neck + head) pointing along +Y. */
export function spineGeometry() {
  const neck = new THREE.CylinderGeometry(0.035, 0.045, 0.32, 6, 1, true);
  neck.translate(0, 0.16, 0);
  const head = new THREE.SphereGeometry(0.1, 10, 8);
  head.translate(0, 0.38, 0);
  neck.deleteAttribute('uv');
  head.deleteAttribute('uv');
  return mergeGeometries([neck.toNonIndexed(), head.toNonIndexed()])!;
}
