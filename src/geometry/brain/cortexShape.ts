import { Noise3, sdEllipsoid, smax, smin, smoothstep } from '../noise';

/**
 * Signed-distance model of one cerebral hemisphere and the cerebellum.
 *
 * MODEL STATUS: procedurally sculpted anatomy (illustrative geometry). Proportions and the
 * positions of the major landmarks follow approximate MNI-152 coordinates; gyral patterns
 * of tertiary folds are generated, not taken from a specific brain.
 *
 * Scene axes (1 unit = 1 cm): +x = right, +y = superior, +z = anterior.
 * MNI (x, y, z) mm ↦ scene (x/10, z/10, y/10).
 * Functions below are written for the RIGHT hemisphere (x > 0); the left uses x → −x.
 */

type Pt = [number, number];

/* ---------------------------------------------------------------- sulcal landmarks */

interface Sulcus {
  name: string;
  pts: Pt[];
  depth: number;
  width: number;
}

/** lateral view: (z, y) */
const LATERAL_SULCI: Sulcus[] = [
  { name: 'lateral (Sylvian) fissure', pts: [[2.6, -0.7], [0.5, -0.1], [-2.0, 0.6], [-4.0, 1.3], [-5.2, 2.5]], depth: 1.3, width: 0.2 },
  { name: 'central sulcus', pts: [[-3.8, 7.6], [-3.0, 6.2], [-2.3, 5.3], [-2.1, 4.6], [-1.5, 3.4], [-0.8, 2.0]], depth: 1.05, width: 0.15 },
  { name: 'precentral sulcus', pts: [[-1.8, 7.4], [-1.0, 6.0], [-0.4, 4.6], [0.2, 3.3], [0.8, 1.9]], depth: 0.75, width: 0.14 },
  { name: 'postcentral sulcus', pts: [[-5.6, 7.0], [-4.9, 5.7], [-4.2, 4.3], [-3.6, 2.9]], depth: 0.75, width: 0.14 },
  { name: 'inferior frontal sulcus', pts: [[5.7, 2.3], [4.2, 2.6], [2.4, 3.0], [0.6, 3.2]], depth: 0.7, width: 0.14 },
  { name: 'superior temporal sulcus', pts: [[2.6, -2.1], [0.4, -1.8], [-2.4, -1.2], [-4.6, -0.3], [-6.0, 1.2]], depth: 0.85, width: 0.15 },
  { name: 'inferior temporal sulcus', pts: [[1.6, -3.1], [-1.2, -2.8], [-4.0, -2.3], [-6.2, -1.4]], depth: 0.55, width: 0.13 },
  { name: 'intraparietal sulcus', pts: [[-3.7, 4.6], [-5.0, 5.0], [-6.4, 4.7], [-7.8, 3.8]], depth: 0.85, width: 0.15 },
  { name: 'lateral occipital sulcus', pts: [[-8.2, 1.9], [-9.2, 1.4], [-10.2, 1.0]], depth: 0.5, width: 0.13 },
];

/** dorsal view: (z, x) */
const DORSAL_SULCI: Sulcus[] = [
  { name: 'superior frontal sulcus', pts: [[6.2, 2.0], [4.0, 2.2], [1.8, 2.3], [-0.6, 2.4]], depth: 0.75, width: 0.14 },
  { name: 'central sulcus (dorsal)', pts: [[-3.9, 0.3], [-3.6, 1.4], [-3.1, 2.4], [-2.8, 3.4]], depth: 1.0, width: 0.15 },
  { name: 'precentral (dorsal)', pts: [[-1.9, 0.6], [-1.6, 1.6], [-1.3, 2.6]], depth: 0.6, width: 0.13 },
  { name: 'postcentral (dorsal)', pts: [[-5.8, 0.6], [-5.4, 1.6], [-5.0, 2.6]], depth: 0.6, width: 0.13 },
  { name: 'intraparietal (dorsal)', pts: [[-4.4, 3.0], [-6.2, 2.6], [-8.2, 2.4]], depth: 0.7, width: 0.14 },
];

/** medial view: (z, y) */
const MEDIAL_SULCI: Sulcus[] = [
  { name: 'cingulate sulcus', pts: [[4.2, -0.2], [4.6, 1.8], [3.6, 3.7], [1.4, 4.5], [-1.2, 4.7], [-3.0, 5.0], [-3.6, 6.6]], depth: 0.85, width: 0.15 },
  { name: 'parieto-occipital sulcus', pts: [[-6.6, 0.8], [-7.2, 2.4], [-7.8, 3.8], [-8.3, 5.2]], depth: 1.05, width: 0.16 },
  { name: 'calcarine sulcus', pts: [[-6.6, 0.8], [-8.0, 0.6], [-9.2, 0.7], [-10.3, 0.9]], depth: 1.0, width: 0.15 },
  { name: 'callosal sulcus', pts: [[3.0, 0.4], [2.0, 2.2], [0, 2.8], [-2.4, 2.6], [-4.0, 1.4]], depth: 0.4, width: 0.18 },
];

/* ---------------------------------------------------------------- 2D groove maps */

interface Map2D {
  a0: number;
  b0: number;
  step: number;
  na: number;
  nb: number;
  v: Float32Array;
}

function catmull(pts: Pt[], samplesPerSeg = 40): Pt[] {
  const out: Pt[] = [];
  const P = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = P(i - 1);
    const p1 = P(i);
    const p2 = P(i + 1);
    const p3 = P(i + 2);
    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (k: 0 | 1) =>
        0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([f(0), f(1)]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function buildMap(sulci: Sulcus[], a0: number, a1: number, b0: number, b1: number, step = 0.04): Map2D {
  const na = Math.ceil((a1 - a0) / step) + 1;
  const nb = Math.ceil((b1 - b0) / step) + 1;
  const v = new Float32Array(na * nb);
  for (const s of sulci) {
    const curve = catmull(s.pts);
    const r = s.width * 3;
    const rc = Math.ceil(r / step);
    const n = curve.length;
    for (let ci = 0; ci < n; ci++) {
      const [a, b] = curve[ci];
      // taper the groove at both ends
      const u = ci / (n - 1);
      const taper = smoothstep(0, 0.12, u) * smoothstep(1, 0.88, u);
      const ia = Math.round((a - a0) / step);
      const ib = Math.round((b - b0) / step);
      for (let db = -rc; db <= rc; db++)
        for (let da = -rc; da <= rc; da++) {
          const x = ia + da;
          const y = ib + db;
          if (x < 0 || y < 0 || x >= na || y >= nb) continue;
          const d = Math.hypot(a0 + x * step - a, b0 + y * step - b);
          const g = s.depth * taper * Math.exp(-((d / s.width) ** 2));
          const o = y * na + x;
          if (g > v[o]) v[o] = g;
        }
    }
  }
  return { a0, b0, step, na, nb, v };
}

function sample(m: Map2D, a: number, b: number): number {
  const fx = (a - m.a0) / m.step;
  const fy = (b - m.b0) / m.step;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  if (x < 0 || y < 0 || x >= m.na - 1 || y >= m.nb - 1) return 0;
  const tx = fx - x;
  const ty = fy - y;
  const o = y * m.na + x;
  const v = m.v;
  return (v[o] * (1 - tx) + v[o + 1] * tx) * (1 - ty) + (v[o + m.na] * (1 - tx) + v[o + m.na + 1] * tx) * ty;
}

/* ---------------------------------------------------------------- hemisphere SDF */

export function hemisphereCoarse(x: number, y: number, z: number): number {
  const main = sdEllipsoid(x - 3.4, y - 2.3, z + 1.6, 3.45, 5.0, 8.2);
  const front = sdEllipsoid(x - 3.0, y - 2.1, z - 2.8, 3.0, 4.3, 4.3);
  const occ = sdEllipsoid(x - 2.8, y - 1.6, z + 6.8, 2.6, 3.4, 3.7);
  // temporal lobe, long axis tilted so the posterior end rises
  const a = 0.2;
  const dy = y + 1.6;
  const dz = z + 1.4;
  const lz = dz * Math.cos(a) - dy * Math.sin(a);
  const ly = dy * Math.cos(a) + dz * Math.sin(a);
  const temp = sdEllipsoid(x - 4.7, ly, lz, 2.1, 2.1, 4.3);
  let d = smin(main, front, 1.2);
  d = smin(d, occ, 1.2);
  d = smin(d, temp, 0.6);
  // Sylvian cistern between temporal pole and frontal operculum
  const wy = y + 0.25 - 0.22 * (1.2 - z);
  const wedge = sdEllipsoid(x - 5.9, wy, z - 1.6, 2.4, 0.3, 2.6);
  d = smax(d, -wedge, 0.25);
  // medial surface (interhemispheric fissure)
  d = smax(d, 0.22 - x, 0.25);
  // flat orbital surface of the frontal lobe
  const b = smoothstep(1.0, 3.0, z);
  d = smax(d, -(y + 1.7) * b - 10 * (1 - b), 0.4);
  // notch for diencephalon / brainstem between the temporal lobes
  d = smax(d, -sdEllipsoid(x, y + 2.6, z + 2.2, 1.9, 2.1, 3.0), 0.4);
  // tentorial surface above the cerebellum
  d = smax(d, -sdEllipsoid(x, y + 4.0, z + 6.6, 5.6, 2.8, 4.0), 0.4);
  return d;
}

export interface CortexBuilder {
  /** c = coarse value at the point, (nx, ny) = outward normal of the coarse field */
  detail: (x: number, y: number, z: number, c: number, nx: number, ny: number) => number;
  coarse: (x: number, y: number, z: number) => number;
}

export function makeHemisphere(seed: number): CortexBuilder {
  const lateral = buildMap(LATERAL_SULCI, -11.5, 8, -5, 8.5);
  const dorsal = buildMap(DORSAL_SULCI, -11.5, 8, 0, 7.5);
  const medial = buildMap(MEDIAL_SULCI, -11.5, 8, -5, 8.5);
  const n1 = new Noise3(seed);
  const n2 = new Noise3(seed + 17);
  const detail = (x: number, y: number, z: number, base: number, nx: number, ny: number) => {

    const wd = smoothstep(0.5, 0.85, ny);
    const wl = smoothstep(0.05, 0.5, nx) * (1 - 0.75 * wd);
    const wm = smoothstep(0.45, 0.85, -nx);
    const explicitGroove = Math.max(wl * sample(lateral, z, y), wd * sample(dorsal, z, x), wm * sample(medial, z, y));

    // tertiary folding: zero-crossings of anisotropic gradient noise become sulci
    const fFront = smoothstep(-0.5, 1.5, z); // frontal gyri run antero-posteriorly
    const fCentral = smoothstep(-5.5, -4.0, z) * (1 - smoothstep(-1.5, 0.0, z)); // perirolandic gyri run vertically
    const fTemp = (1 - smoothstep(-1.0, 0.6, y)) * smoothstep(-7, -5, z); // temporal gyri run AP
    const sz = 1 - 0.5 * Math.max(fFront, fTemp);
    const sy = 1 - 0.45 * fCentral;
    const f = 0.78;
    const nv = n1.noise(x * f, y * f * sy, z * f * sz);
    // rounded gyral crowns: broad smooth profile around each zero-crossing
    const ridge = 1 - smoothstep(0.0, 0.26, Math.abs(nv));
    const fine = 1 - smoothstep(0.0, 0.14, Math.abs(n2.noise(x * 1.4, y * 1.4, z * 1.4)));
    const tertiary = (0.55 * ridge * ridge * (3 - 2 * ridge) + 0.14 * fine) * (1 - smoothstep(0.2, 0.8, explicitGroove));
    // where the tertiary sulci lie on the medial wall near the corpus callosum, keep them shallow
    return base + explicitGroove + tertiary * (0.4 + 0.6 * (1 - wm * 0.5));
  };
  return { detail, coarse: hemisphereCoarse };
}

/* ---------------------------------------------------------------- lobe labelling */

export const LOBE_IDS = ['prefrontal', 'frontal', 'parietal', 'temporal', 'occipital'] as const;
export type LobeId = (typeof LOBE_IDS)[number];

function interp(pts: Pt[], v: number): number {
  // pts sorted by first coordinate ascending: returns second coordinate
  if (v <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (v <= pts[i][0]) {
      const t = (v - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
      return pts[i - 1][1] + t * (pts[i][1] - pts[i - 1][1]);
    }
  }
  return pts[pts.length - 1][1];
}

/** central sulcus: y → z */
const CENTRAL_YZ: Pt[] = [
  [2.0, -0.8],
  [3.4, -1.5],
  [4.6, -2.1],
  [5.3, -2.3],
  [6.2, -3.0],
  [7.6, -3.8],
];
/** Sylvian line: z → y (sorted by z) */
const SYLVIAN_ZY: Pt[] = [
  [-5.2, 2.5],
  [-4.0, 1.3],
  [-2.0, 0.6],
  [0.5, -0.1],
  [2.6, -0.7],
];

export const centralZ = (y: number) => interp(CENTRAL_YZ, y);
export const sylvianY = (z: number) => interp(SYLVIAN_ZY, z);

/** Assign a cortical point (right-hemisphere coordinates) to a lobe. */
export function lobeAt(x: number, y: number, z: number): number {
  const occBoundary = -7.3 - 0.16 * (y + 1.5);
  if (z < occBoundary) return 4; // occipital
  const sylv = interp(SYLVIAN_ZY, z);
  const lateralTemporal = y < sylv && z < 3.8 && z > -7.8;
  const basalTemporal = y < -0.9 && z > -7.0 && z < 3.0 && x > 0.9;
  if (lateralTemporal || basalTemporal) return 3;
  const cz = interp(CENTRAL_YZ, y);
  if (z > cz) {
    // premotor cortex extends ~2–3 cm anterior to the precentral sulcus
    return z > cz + 3.6 ? 0 : 1;
  }
  return 2; // parietal
}

/* ---------------------------------------------------------------- cerebellum */

export function makeCerebellum(seed: number) {
  const n = new Noise3(seed);
  const coarse = (x: number, y: number, z: number) => {
    const ax = Math.abs(x);
    const hem = sdEllipsoid(ax - 2.3, y + 3.55, z + 6.5, 2.75, 1.95, 2.75);
    const verm = sdEllipsoid(x, y + 3.35, z + 6.6, 1.15, 2.05, 2.65);
    let d = smin(hem, verm, 0.9);
    d = smax(d, -sdEllipsoid(x, y + 3.2, z + 3.5, 1.5, 1.3, 1.5), 0.3); // 4th ventricle / peduncles
    return d;
  };
  const detail = (x: number, y: number, z: number, base: number) => {
    // folia wrap the cerebellum as transverse lamellae, layered like onion shells around
    // the white-matter core near the cerebellar peduncles (cf. the arbor vitae in section)
    const ax = Math.abs(x);
    const cx = 0.9;
    const cy = -3.3;
    const cz = -4.4;
    const r = Math.sqrt((ax - cx) * (ax - cx) * 0.55 + (y - cy) * (y - cy) + (z - cz) * (z - cz));
    const wob = 0.35 * n.noise(x * 0.7, y * 0.7, z * 0.7);
    const folia = Math.pow(0.5 + 0.5 * Math.cos((r + wob) * 2 * Math.PI * 4.2), 6);
    // deeper fissures separating lobules
    const fissure = Math.pow(0.5 + 0.5 * Math.cos((r + wob * 0.6) * 2 * Math.PI * 0.85), 40);
    // horizontal fissure on the lateral/posterior surface
    const th = Math.atan2(y - cy, -(z - cz));
    const horizontal = Math.exp(-(((th + 0.15) / 0.05) ** 2)) * smoothstep(0.8, 1.6, ax);
    const vallecula = Math.exp(-((x / 0.3) ** 2)) * smoothstep(-0.2, 0.6, -th) * 0.45;
    return base + 0.12 * folia + 0.4 * fissure + 0.4 * horizontal + vallecula;
  };
  return { coarse, detail };
}
