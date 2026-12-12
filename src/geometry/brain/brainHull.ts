import * as THREE from 'three';
import { hemisphereCoarse } from './cortexShape';

/**
 * Cheap signed distance to the outer brain hull (both hemispheres + cerebellum), used by
 * the atlas camera: it keeps the camera above the cortex while zooming and finds the
 * surface point a dive flies to. Sulci are carved *inside* the coarse hemisphere field,
 * so a small positive clearance from this hull is clear of the real surface.
 */
export interface BrainHull {
  sdf: (p: THREE.Vector3) => number;
  /** which part is nearest: 'cortex' or 'cerebellum' */
  partAt: (p: THREE.Vector3) => 'cortex' | 'cerebellum';
  normal: (p: THREE.Vector3, out?: THREE.Vector3) => THREE.Vector3;
  /** march from `from` along `dir` until leaving the hull; returns the surface point */
  surfaceAlong: (from: THREE.Vector3, dir: THREE.Vector3) => THREE.Vector3;
}

function ellipsoid(p: THREE.Vector3, c: THREE.Vector3, r: THREE.Vector3) {
  const x = (p.x - c.x) / r.x;
  const y = (p.y - c.y) / r.y;
  const z = (p.z - c.z) / r.z;
  return (Math.sqrt(x * x + y * y + z * z) - 1) * Math.min(r.x, r.y, r.z);
}

export function makeBrainHull(cerebellumBox?: THREE.Box3): BrainHull {
  const cc = new THREE.Vector3(0, -3.4, -7.2);
  const cr = new THREE.Vector3(5.0, 2.6, 3.2);
  if (cerebellumBox && !cerebellumBox.isEmpty()) {
    cerebellumBox.getCenter(cc);
    cerebellumBox.getSize(cr).multiplyScalar(0.5 * 0.97);
  }
  const hemi = (p: THREE.Vector3) => Math.min(hemisphereCoarse(p.x, p.y, p.z), hemisphereCoarse(-p.x, p.y, p.z));
  const cereb = (p: THREE.Vector3) => ellipsoid(p, cc, cr);
  const sdf = (p: THREE.Vector3) => Math.min(hemi(p), cereb(p));
  const h = 0.04;
  const q = new THREE.Vector3();
  const normal = (p: THREE.Vector3, out = new THREE.Vector3()) => {
    const dx = sdf(q.set(p.x + h, p.y, p.z)) - sdf(q.set(p.x - h, p.y, p.z));
    const dy = sdf(q.set(p.x, p.y + h, p.z)) - sdf(q.set(p.x, p.y - h, p.z));
    const dz = sdf(q.set(p.x, p.y, p.z + h)) - sdf(q.set(p.x, p.y, p.z - h));
    out.set(dx, dy, dz);
    return out.lengthSq() > 1e-12 ? out.normalize() : out.set(0, 1, 0);
  };
  const surfaceAlong = (from: THREE.Vector3, dir: THREE.Vector3) => {
    const d = dir.clone().normalize();
    const p = from.clone();
    for (let i = 0; i < 400 && sdf(p) < 0; i++) p.addScaledVector(d, 0.05);
    return p;
  };
  return { sdf, partAt: (p) => (cereb(p) < hemi(p) ? 'cerebellum' : 'cortex'), normal, surfaceAlong };
}
