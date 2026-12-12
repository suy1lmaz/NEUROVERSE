import { MeshData, sampleGrid, smoothMesh, surfaceNets } from '../surfaceNets';
import { LOBE_IDS, lobeAt, makeCerebellum, makeHemisphere } from './cortexShape';

export interface HemisphereResult {
  side: 'left' | 'right';
  positions: Float32Array;
  /** per-vertex shading factor from sulcal depth (1 = gyral crown, lower = deep sulcus) */
  shade: Float32Array;
  lobeIndices: Uint32Array[]; // per LOBE_IDS
  centroids: [number, number, number][];
}

export interface BrainMeshResult {
  hemispheres: HemisphereResult[];
  cerebellum: { positions: Float32Array; indices: Uint32Array; shade: Float32Array };
  ms: number;
}

function orientOutward(m: MeshData) {
  // signed volume > 0 ⇔ triangles wind counter-clockwise seen from outside
  const P = m.positions;
  const I = m.indices;
  let vol = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3;
    const b = I[t + 1] * 3;
    const c = I[t + 2] * 3;
    vol +=
      P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) -
      P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) +
      P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  if (vol < 0) {
    for (let t = 0; t < I.length; t += 3) {
      const tmp = I[t + 1];
      I[t + 1] = I[t + 2];
      I[t + 2] = tmp;
    }
  }
}

/**
 * Sulcal depth shading: how far a vertex lies inside the smooth "hull" (coarse field).
 * Analogous to the sulcal-depth / curvature maps used to display cortical surfaces.
 */
function sulcalShade(P: Float32Array, hull: (x: number, y: number, z: number) => number, maxDepth: number) {
  const n = P.length / 3;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const d = Math.max(0, Math.min(1, -hull(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]) / maxDepth));
    out[i] = 1 - 0.62 * Math.pow(d, 0.75);
  }
  return out;
}

function buildHemisphere(side: 'left' | 'right', step: number, post: (p: number) => void): HemisphereResult {
  const s = side === 'right' ? 1 : -1;
  const h = makeHemisphere(side === 'right' ? 11 : 29);
  const xmin = side === 'right' ? 0 : -7.4;
  const xmax = side === 'right' ? 7.4 : 0;
  const grid = sampleGrid(
    // the grid is in world space; the hemisphere model is written in right-hemisphere coordinates
    (x, y, z, c, nx, ny) => h.detail(s * x, y, z, c, s * nx, ny),
    [xmin, -4.6, -11.3],
    [xmax, 7.9, 7.9],
    step,
    (x, y, z) => h.coarse(s * x, y, z),
    1.9,
    0.06,
  );
  post(0.5);
  const mesh = surfaceNets(grid);
  smoothMesh(mesh, 2, 0.45);
  orientOutward(mesh);

  const P = mesh.positions;
  const I = mesh.indices;
  const buckets: number[][] = LOBE_IDS.map(() => []);
  const sums = LOBE_IDS.map(() => [0, 0, 0, 0]);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3;
    const b = I[t + 1] * 3;
    const c = I[t + 2] * 3;
    const cx = (P[a] + P[b] + P[c]) / 3;
    const cy = (P[a + 1] + P[b + 1] + P[c + 1]) / 3;
    const cz = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
    const lobe = lobeAt(s * cx, cy, cz);
    buckets[lobe].push(I[t], I[t + 1], I[t + 2]);
    // centroid of the lateral (visible) surface only
    if (s * cx > 2.2) {
      const acc = sums[lobe];
      acc[0] += cx;
      acc[1] += cy;
      acc[2] += cz;
      acc[3]++;
    }
  }
  return {
    side,
    shade: sulcalShade(P, (x, y, z) => h.coarse(s * x, y, z), 1.3),
    positions: P,
    lobeIndices: buckets.map((b) => new Uint32Array(b)),
    centroids: sums.map(([x, y, z, n]) => (n ? [x / n, y / n, z / n] : [0, 0, 0]) as [number, number, number]),
  };
}

export function buildCerebellum(step: number) {
  const cb = makeCerebellum(5);
  const cg = sampleGrid(cb.detail, [-5.4, -6.0, -9.8], [5.4, -1.0, -3.2], step * 0.95, cb.coarse, 0.9, 0.06);
  const cm = surfaceNets(cg);
  smoothMesh(cm, 1, 0.4);
  orientOutward(cm);
  return { positions: cm.positions, indices: cm.indices, shade: sulcalShade(cm.positions, cb.coarse, 0.45) };
}

export type BuildPart = 'left' | 'right' | 'cerebellum';

/** Build one part (used by the parallel workers). */
export function buildPart(part: BuildPart, step: number) {
  if (part === 'cerebellum') {
    const c = buildCerebellum(step);
    return { data: c, transfer: [c.positions.buffer, c.indices.buffer, c.shade.buffer] as Transferable[] };
  }
  const h = buildHemisphere(part, step, () => {});
  return { data: h, transfer: [h.positions.buffer, h.shade.buffer, ...h.lobeIndices.map((l) => l.buffer)] as Transferable[] };
}

export function buildBrain(step: number, progress: (p: number) => void): { result: BrainMeshResult; transfer: Transferable[] } {
  const t0 = performance.now();
  const right = buildHemisphere('right', step, (p) => progress(p * 0.4));
  progress(0.42);
  const left = buildHemisphere('left', step, (p) => progress(0.42 + p * 0.4));
  progress(0.85);
  const cm = buildCerebellum(step);
  const result: BrainMeshResult = {
    hemispheres: [left, right],
    cerebellum: cm,
    ms: performance.now() - t0,
  };
  const transfer: Transferable[] = [cm.positions.buffer, cm.indices.buffer];
  for (const hmi of result.hemispheres) {
    transfer.push(hmi.positions.buffer);
    for (const li of hmi.lobeIndices) transfer.push(li.buffer);
  }
  return { result, transfer };
}
