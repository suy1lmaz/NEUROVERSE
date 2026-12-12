import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RNG } from '../../sim/util/rng';
import { buildMorphology } from '../neuron/morphology';
import { sweep } from '../tube';

/**
 * Geometry for the 3D cortical-column view of the network: a subset of network neurons
 * drawn with full (low-detail) morphologies inside a cylinder. Each vertex carries the
 * display slot of its cell (aCell) and its type (aType: 0 = E, 1 = I) so a shader can
 * colour every cell by its live spike state.
 *
 * MODEL STATUS: illustrative arrangement. The network dynamics are the Brunel model;
 * this layout maps its neurons into a column-like space for visualisation only.
 */

export const COL_R = 22;
export const COL_H = 64;

export interface ColumnGeometry {
  geometry: THREE.BufferGeometry;
  ranges: { start: number; end: number; slot: number }[];
  soma: THREE.Vector3[];
  /** where outgoing axons leave (below soma) and incoming synapses land (dendrites) */
  axonOut: THREE.Vector3[];
  dendIn: THREE.Vector3[];
  slots: { exc: boolean }[];
}

let cache: { key: string; g: ColumnGeometry } | null = null;

export function buildColumnGeometry(nE: number, nI: number): ColumnGeometry {
  const key = `${nE}|${nI}`;
  if (cache?.key === key) return cache.g;
  const rng = new RNG(42);
  const list: THREE.BufferGeometry[] = [];
  const ranges: ColumnGeometry['ranges'] = [];
  const soma: THREE.Vector3[] = [];
  const axonOut: THREE.Vector3[] = [];
  const dendIn: THREE.Vector3[] = [];
  const slots: ColumnGeometry['slots'] = [];
  let tri = 0;
  const S = 0.34; // morphology units (10 µm) → column units

  const addCell = (exc: boolean, slot: number) => {
    const ang = rng.uniform() * Math.PI * 2;
    const rad = COL_R * Math.sqrt(rng.uniform()) * 0.92;
    // excitatory: half in layer 2/3, half in layer 5; inhibitory throughout
    const y = exc ? (slot % 2 === 0 ? 36 + rng.uniform() * 12 : 12 + rng.uniform() * 12) : 8 + rng.uniform() * 44;
    const pos = new THREE.Vector3(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
    const apical = Math.max(8, (COL_H - y - 3) / S);
    const m = exc
      ? buildMorphology('pyramidal', 500 + slot * 17, { apical, scale: y < 25 ? 1.2 : 0.85, internodes: 3, lean: true })
      : buildMorphology('interneuron', 900 + slot * 23, { lean: true });
    const parts: THREE.BufferGeometry[] = [];
    for (const b of m.branches) {
      if (b.pts.length < 2) continue;
      const g = sweep(new THREE.CatmullRomCurve3(b.pts, false, 'centripetal'), {
        segments: Math.max(2, Math.min(14, b.pts.length)),
        radial: b.r0 > 0.3 ? 5 : 3,
        radius: (t) => b.r0 + (b.r1 - b.r0) * t,
        caps: false,
      });
      g.deleteAttribute('uv');
      parts.push(g);
    }
    const s = new THREE.SphereGeometry(Math.max(...m.soma.radii), 10, 8);
    s.deleteAttribute('uv');
    parts.push(s);
    const merged = mergeGeometries(parts)!;
    const mat = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.uniform() * 6.28), new THREE.Vector3(S, S, S));
    merged.applyMatrix4(mat);
    const n = merged.getAttribute('position').count;
    merged.setAttribute('aCell', new THREE.BufferAttribute(new Float32Array(n).fill(slot), 1));
    merged.setAttribute('aType', new THREE.BufferAttribute(new Float32Array(n).fill(exc ? 0 : 1), 1));
    const t = merged.index!.count / 3;
    ranges.push({ start: tri, end: tri + t, slot });
    tri += t;
    list.push(merged);
    soma.push(pos);
    axonOut.push(pos.clone().add(new THREE.Vector3(0, -2.2, 0)));
    dendIn.push(exc ? pos.clone().add(new THREE.Vector3((rng.uniform() - 0.5) * 3, 2 + rng.uniform() * 6, (rng.uniform() - 0.5) * 3)) : pos.clone());
    slots.push({ exc });
  };
  for (let k = 0; k < nE + nI; k++) addCell(k < nE, k);
  const geometry = mergeGeometries(list)!;
  geometry.computeBoundingSphere();
  const g = { geometry, ranges, soma, axonOut, dendIn, slots };
  cache = { key, g };
  return g;
}
