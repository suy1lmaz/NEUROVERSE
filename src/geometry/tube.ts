import * as THREE from 'three';

/**
 * Sweep a cross-section along a curve with a variable radius (and optional
 * anisotropic, superelliptic cross-section). Uses parallel-transport frames, so there
 * is no twisting where Frenet frames would flip.
 */
export function sweep(
  curve: THREE.Curve<THREE.Vector3>,
  opts: {
    segments?: number;
    radial?: number;
    radius: (t: number) => number;
    /** cross-section aspect: width multiplier along the frame's binormal */
    aspect?: (t: number) => number;
    /** superellipse exponent (2 = ellipse, larger = boxier) */
    exponent?: number;
    /** radial perturbation (t, angle) → multiplier */
    bump?: (t: number, a: number) => number;
    caps?: boolean;
    /** fixed "up" hint for the first frame (keeps flat sections oriented) */
    up?: THREE.Vector3;
  },
): THREE.BufferGeometry {
  const segs = opts.segments ?? 64;
  const rad = opts.radial ?? 16;
  const ex = opts.exponent ?? 2;
  const pts: THREE.Vector3[] = [];
  const tans: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    pts.push(curve.getPointAt(t));
    tans.push(curve.getTangentAt(t).normalize());
  }
  // parallel transport frames
  const normals: THREE.Vector3[] = [];
  const binormals: THREE.Vector3[] = [];
  let n = new THREE.Vector3();
  const up = opts.up ?? new THREE.Vector3(0, 1, 0);
  n.copy(up).sub(tans[0].clone().multiplyScalar(up.dot(tans[0])));
  if (n.lengthSq() < 1e-6) n.set(1, 0, 0).sub(tans[0].clone().multiplyScalar(tans[0].x));
  n.normalize();
  for (let i = 0; i <= segs; i++) {
    if (i > 0) {
      const axis = new THREE.Vector3().crossVectors(tans[i - 1], tans[i]);
      const s = axis.length();
      if (s > 1e-8) {
        axis.normalize();
        const ang = Math.acos(Math.max(-1, Math.min(1, tans[i - 1].dot(tans[i]))));
        n = n.clone().applyAxisAngle(axis, ang);
      }
    }
    normals.push(n.clone());
    binormals.push(new THREE.Vector3().crossVectors(tans[i], n).normalize());
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const se = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 2 / ex);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const r = opts.radius(t);
    const asp = opts.aspect ? opts.aspect(t) : 1;
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * Math.PI * 2;
      const b = opts.bump ? opts.bump(t, a) : 1;
      const cx = se(Math.cos(a)) * r * b;
      const cy = se(Math.sin(a)) * r * b * asp;
      const p = pts[i].clone().addScaledVector(normals[i], cx).addScaledVector(binormals[i], cy);
      positions.push(p.x, p.y, p.z);
      uvs.push(t, j / rad);
    }
  }
  for (let i = 0; i < segs; i++)
    for (let j = 0; j < rad; j++) {
      const a = i * (rad + 1) + j;
      const b = (i + 1) * (rad + 1) + j;
      // wound so that face normals point away from the curve (outward)
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  if (opts.caps !== false) {
    for (const [i, flip] of [
      [0, true],
      [segs, false],
    ] as const) {
      const c = positions.length / 3;
      positions.push(pts[i].x, pts[i].y, pts[i].z);
      uvs.push(i / segs, 0);
      for (let j = 0; j < rad; j++) {
        const a = i * (rad + 1) + j;
        if (flip) index.push(c, a + 1, a);
        else index.push(c, a, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export const curveOf = (pts: [number, number, number][], tension = 0.5) =>
  new THREE.CatmullRomCurve3(
    pts.map((p) => new THREE.Vector3(...p)),
    false,
    'catmullrom',
    tension,
  );

/** Piecewise-linear interpolation of control values over t ∈ [0,1]. */
export function profile(values: number[]): (t: number) => number {
  return (t: number) => {
    const f = Math.max(0, Math.min(1, t)) * (values.length - 1);
    const i = Math.min(values.length - 2, Math.floor(f));
    const u = f - i;
    const s = u * u * (3 - 2 * u);
    return values[i] + (values[i + 1] - values[i]) * s;
  };
}

/** Ellipsoid with radial deformation — for compact nuclei (thalamus, amygdala, …). */
export function blob(
  center: [number, number, number],
  radii: [number, number, number],
  deform?: (n: THREE.Vector3) => number,
  rot?: THREE.Euler,
  detail = 48,
): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, detail, Math.round(detail * 0.75));
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = deform ? deform(v.clone()) : 1;
    v.set(v.x * radii[0] * d, v.y * radii[1] * d, v.z * radii[2] * d);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(rot));
  g.translate(...center);
  g.computeVertexNormals();
  return g;
}
