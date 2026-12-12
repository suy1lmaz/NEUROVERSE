import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { blob, curveOf, profile, sweep } from '../tube';
import { hemisphereCoarse } from './cortexShape';

/**
 * Additional anatomy: ventricular system, cranial nerves, optic & olfactory systems,
 * small nuclei, glands, spinal cord, cerebral arteries and venous sinuses.
 * Scene coordinates: cm, +x right, +y superior, +z anterior (MNI x, z, y / 10).
 * MODEL STATUS: illustrative geometry placed from approximate MNI-152 landmarks.
 */

type P3 = [number, number, number];

const mirror = (g: THREE.BufferGeometry) => {
  const m = g.clone();
  m.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  const idx = m.getIndex();
  if (idx) {
    const a = idx.array as Uint16Array | Uint32Array;
    for (let i = 0; i < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]];
    idx.needsUpdate = true;
  }
  m.computeVertexNormals();
  return m;
};
const both = (g: THREE.BufferGeometry) => mergeGeometries([g, mirror(g)])!;
const merge = (list: THREE.BufferGeometry[]) => mergeGeometries(list)!;
const tube = (pts: P3[], r: number | number[], radial = 12, segments = 60) =>
  sweep(curveOf(pts), { segments, radial, radius: Array.isArray(r) ? profile(r) : () => r });

/* ---------------------------------------------------------------- ventricles */

export function ventricles() {
  const lateral = both(
    sweep(
      curveOf([
        [0.75, 1.15, 2.7], // frontal (anterior) horn
        [0.95, 1.75, 1.6],
        [1.1, 2.0, 0.3], // body
        [1.25, 2.0, -1.4],
        [1.75, 1.75, -2.9],
        [2.4, 1.25, -3.6], // atrium (trigone)
        [2.95, 0.3, -3.2],
        [3.15, -0.8, -2.2], // temporal (inferior) horn
        [3.0, -1.45, -1.0],
      ]),
      {
        segments: 120,
        radial: 20,
        radius: profile([0.32, 0.42, 0.45, 0.42, 0.45, 0.55, 0.32, 0.25, 0.15]),
        aspect: profile([0.9, 0.55, 0.38, 0.38, 0.5, 0.7, 0.6, 0.55, 0.5]),
        up: new THREE.Vector3(1, 0, 0),
      },
    ),
  );
  const occipitalHorn = both(tube([[2.4, 1.25, -3.6], [2.1, 1.15, -4.7], [1.6, 1.05, -5.7]], [0.45, 0.3, 0.08], 14, 24));
  const third = blob([0, 0.35, -1.25], [0.11, 0.95, 1.5], (n) => 1 - 0.25 * Math.max(0, n.y) * Math.max(0, -n.z));
  const foramina = both(tube([[0.75, 1.55, 0.2], [0.35, 1.2, -0.05], [0.05, 1.0, -0.15]], 0.1, 8, 12));
  const aqueduct = tube([[0, -0.15, -2.35], [0, -0.9, -2.6], [0, -1.75, -2.85]], [0.12, 0.08, 0.12], 10, 24);
  const fourth = blob([0, -2.75, -3.25], [0.85, 0.95, 0.38], (n) => 1 - 0.45 * Math.abs(n.y) ** 2, new THREE.Euler(0.35, 0, 0));
  return merge([lateral, occipitalHorn, third, foramina, aqueduct, fourth]);
}

/* ---------------------------------------------------------------- spinal cord */

export function spinalCord() {
  return sweep(curveOf([[0, -6.0, -3.35], [0, -7.5, -3.55], [0, -9.8, -3.75]]), {
    segments: 40,
    radial: 28,
    radius: profile([0.6, 0.52, 0.5]),
    aspect: profile([0.78, 0.75, 0.75]),
    // anterior median fissure
    bump: (_t, a) => 1 - 0.12 * Math.exp(-(((a - Math.PI / 2) / 0.12) ** 2)),
    up: new THREE.Vector3(1, 0, 0),
  });
}

/* ---------------------------------------------------------------- optic & olfactory */

export function opticSystem() {
  const nerve = tube([[1.5, -1.55, 4.3], [1.1, -1.45, 2.6], [0.45, -1.35, 1.05]], [0.22, 0.2, 0.18], 12, 30);
  const tract = tube([[0.45, -1.3, 0.55], [1.15, -1.15, -0.55], [1.75, -0.75, -1.8], [1.95, -0.25, -2.75]], [0.17, 0.16, 0.15, 0.13], 10, 40);
  const lgn = blob([1.95, -0.1, -2.9], [0.3, 0.22, 0.32]);
  const chiasm = blob([0, -1.3, 0.75], [0.7, 0.14, 0.38], (n) => 1 + 0.25 * Math.abs(n.x) * Math.abs(n.z));
  return merge([both(nerve), both(tract), both(lgn), chiasm]);
}

export function olfactorySystem() {
  const bulb = blob([0.62, -1.78, 5.55], [0.24, 0.16, 0.62]);
  const tractG = tube([[0.62, -1.76, 4.95], [0.75, -1.72, 3.6], [0.95, -1.6, 2.4]], [0.1, 0.09, 0.12], 8, 24);
  return both(merge([bulb, tractG]));
}

export function pituitary() {
  return merge([
    blob([0, -2.45, 0.45], [0.48, 0.33, 0.4], (n) => 1 + 0.06 * n.z), // adenohypophysis + neurohypophysis
  ]);
}

export function pineal() {
  return blob([0, 0.55, -3.3], [0.16, 0.14, 0.26], (n) => 1 - 0.2 * Math.max(0, -n.z));
}

export function redNucleus() {
  return both(blob([0.38, -0.75, -1.95], [0.27, 0.25, 0.3]));
}

export function subthalamic() {
  return both(blob([1.05, -0.45, -1.3], [0.36, 0.14, 0.24], undefined, new THREE.Euler(0, 0.5, -0.3)));
}

export function mammillaryBodies() {
  return both(blob([0.22, -1.35, -0.95], [0.21, 0.19, 0.21]));
}

/* ---------------------------------------------------------------- cranial nerves */

export interface NerveDef {
  id: string;
  name: string;
  pts: P3[];
  r: number;
  info: string;
}

export const CRANIAL_NERVES: NerveDef[] = [
  { id: 'III', name: 'CN III — oculomotor', pts: [[0.28, -1.0, -1.35], [0.6, -1.35, -0.4], [0.95, -1.5, 0.9], [1.25, -1.55, 2.2]], r: 0.09, info: 'Most eye movements, eyelid elevation, pupillary constriction (parasympathetic).' },
  { id: 'IV', name: 'CN IV — trochlear', pts: [[0.32, -0.9, -3.05], [1.05, -1.0, -2.6], [1.35, -1.25, -1.2], [1.4, -1.5, 1.6]], r: 0.04, info: 'Superior oblique muscle; the only nerve exiting the dorsal brainstem.' },
  { id: 'V', name: 'CN V — trigeminal', pts: [[1.2, -2.55, -2.1], [1.9, -2.45, -1.6], [2.55, -2.35, -0.9]], r: 0.2, info: 'Facial sensation (V1, V2, V3) and muscles of mastication.' },
  { id: 'VI', name: 'CN VI — abducens', pts: [[0.3, -3.65, -1.25], [0.6, -2.9, -0.4], [0.95, -2.1, 0.9]], r: 0.05, info: 'Lateral rectus muscle (abduction of the eye).' },
  { id: 'VII', name: 'CN VII — facial', pts: [[1.0, -3.55, -2.35], [1.7, -3.5, -2.15], [2.45, -3.4, -2.0]], r: 0.08, info: 'Facial expression muscles, taste (anterior ⅔ tongue), lacrimal & salivary glands.' },
  { id: 'VIII', name: 'CN VIII — vestibulocochlear', pts: [[1.1, -3.7, -2.6], [1.8, -3.68, -2.45], [2.5, -3.62, -2.3]], r: 0.1, info: 'Hearing (cochlear) and balance (vestibular).' },
  { id: 'IX', name: 'CN IX — glossopharyngeal', pts: [[0.8, -4.25, -2.9], [1.5, -4.5, -2.7], [2.1, -4.85, -2.45]], r: 0.06, info: 'Taste (posterior ⅓ tongue), pharyngeal sensation, carotid sinus baroreceptors.' },
  { id: 'X', name: 'CN X — vagus', pts: [[0.78, -4.5, -2.95], [1.5, -4.75, -2.75], [2.05, -5.3, -2.5], [2.1, -6.4, -2.3]], r: 0.09, info: 'Parasympathetic supply to heart, lungs and gut; larynx and pharynx muscles.' },
  { id: 'XI', name: 'CN XI — accessory', pts: [[0.6, -6.6, -3.3], [0.85, -5.6, -3.1], [1.3, -4.9, -2.85], [2.0, -5.0, -2.6]], r: 0.06, info: 'Sternocleidomastoid and trapezius muscles.' },
  { id: 'XII', name: 'CN XII — hypoglossal', pts: [[0.4, -4.75, -2.35], [0.95, -5.25, -1.8], [1.35, -5.6, -0.9]], r: 0.07, info: 'Intrinsic and extrinsic tongue muscles.' },
];

export function cranialNerves() {
  return merge(CRANIAL_NERVES.map((n) => both(tube(n.pts, [n.r * 1.1, n.r, n.r * 0.85], 8, 30))));
}

/* ---------------------------------------------------------------- vasculature */

/** Project a point onto the cortical surface along +x (lateral) by marching the hemisphere SDF. */
function onLateralSurface(z: number, y: number, offset = 0.07): THREE.Vector3 {
  for (let x = 7.8; x > 0.3; x -= 0.02) {
    if (hemisphereCoarse(x, y, z) < 0) return new THREE.Vector3(x + offset, y, z);
  }
  return new THREE.Vector3(5, y, z);
}
function onMedialSurface(z: number, y: number): THREE.Vector3 {
  return new THREE.Vector3(0.17, y, z);
}
function onTop(z: number, x: number, offset = 0.07): THREE.Vector3 {
  for (let y = 8.5; y > -2; y -= 0.02) if (hemisphereCoarse(x, y, z) < 0) return new THREE.Vector3(x, y + offset, z);
  return new THREE.Vector3(x, 7, z);
}

function surfaceVessel(pathZY: [number, number][], r: [number, number], wobble = 0.12, seed = 1) {
  const pts: THREE.Vector3[] = [];
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5);
  const dense: [number, number][] = [];
  for (let i = 0; i < pathZY.length - 1; i++) {
    const [z0, y0] = pathZY[i];
    const [z1, y1] = pathZY[i + 1];
    const n = Math.max(2, Math.round(Math.hypot(z1 - z0, y1 - y0) / 0.35));
    for (let k = 0; k < n; k++) {
      const u = k / n;
      dense.push([z0 + (z1 - z0) * u + rnd() * wobble, y0 + (y1 - y0) * u + rnd() * wobble]);
    }
  }
  dense.push(pathZY[pathZY.length - 1]);
  for (const [z, y] of dense) pts.push(onLateralSurface(z, y));
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  return sweep(c, { segments: pts.length * 3, radial: 8, radius: (t) => r[0] + (r[1] - r[0]) * t });
}

export function arteries() {
  const list: THREE.BufferGeometry[] = [];
  // circle of Willis & feeding vessels
  const ica = tube([[1.35, -3.2, 0.6], [1.3, -2.3, 0.9], [1.2, -1.55, 0.6]], [0.2, 0.18, 0.17], 12, 24);
  const a1 = tube([[1.2, -1.55, 0.6], [0.7, -1.45, 1.2], [0.12, -1.35, 1.45]], [0.12, 0.11, 0.1], 10, 24);
  const pcomm = tube([[1.2, -1.55, 0.6], [1.0, -1.45, -0.4], [0.75, -1.35, -1.25]], 0.06, 8, 24);
  const p1 = tube([[0, -1.3, -1.05], [0.45, -1.3, -1.15], [0.75, -1.35, -1.25]], 0.11, 10, 16);
  const pca = tube([[0.75, -1.35, -1.25], [1.35, -1.1, -2.2], [1.6, -0.7, -3.6], [1.3, -0.35, -5.6], [0.9, 0.1, -7.6], [0.55, 0.55, -9.4]], [0.11, 0.1, 0.09, 0.08, 0.06, 0.04], 10, 80);
  const vertebral = tube([[0.7, -7.5, -2.6], [0.55, -6.0, -1.6], [0.3, -4.9, -0.95], [0.02, -4.5, -0.85]], [0.14, 0.13, 0.13, 0.13], 10, 40);
  list.push(both(ica), both(a1), both(pcomm), both(p1), both(pca), both(vertebral));
  list.push(tube([[0, -4.5, -0.85], [0, -3.0, -0.72], [0, -1.3, -1.05]], 0.17, 12, 30)); // basilar
  list.push(tube([[-0.12, -1.35, 1.45], [0.12, -1.35, 1.45]], 0.05, 8, 4)); // ACom
  // ACA: around the genu and along the medial surface (pericallosal & callosomarginal)
  const aca = (dx: number) =>
    tube(
      [
        [0.15 * dx, -1.35, 1.45],
        [0.22 * dx, -0.2, 2.9],
        [0.22 * dx, 1.4, 3.4],
        [0.22 * dx, 2.7, 2.2],
        [0.22 * dx, 3.05, 0.3],
        [0.22 * dx, 3.0, -2.0],
        [0.22 * dx, 2.3, -3.9],
      ],
      [0.1, 0.09, 0.08, 0.075, 0.07, 0.06, 0.05],
      10,
      90,
    );
  list.push(aca(1), aca(-1));
  const callosomarginal = (dx: number) => {
    const pts = [
      [1.4, 3.4],
      [3.0, 4.6],
      [1.2, 5.6],
      [-1.0, 5.9],
      [-3.0, 6.3],
    ].map(([z, y]) => onMedialSurface(z, y).setX(0.2 * dx));
    return sweep(new THREE.CatmullRomCurve3([new THREE.Vector3(0.22 * dx, 1.4, 3.4), ...pts]), { segments: 60, radial: 8, radius: (t) => 0.06 - 0.025 * t });
  };
  list.push(callosomarginal(1), callosomarginal(-1));
  // MCA: M1 through the Sylvian cistern, then branches over the lateral convexity
  const m1 = tube([[1.2, -1.55, 0.6], [2.4, -1.2, 0.8], [3.8, -0.8, 0.6], [4.9, -0.3, 0.0]], [0.15, 0.14, 0.13, 0.12], 10, 40);
  list.push(both(m1));
  const mcaBranches: [number, number][][] = [
    [[0.0, -0.3], [1.2, 1.4], [2.6, 3.2], [3.4, 5.0]], // orbitofrontal / prefrontal
    [[-0.4, 0.0], [0.2, 2.2], [0.3, 4.4], [-0.2, 6.2]], // precentral
    [[-0.9, 0.2], [-1.5, 2.4], [-2.1, 4.6], [-2.8, 6.6]], // central (Rolandic)
    [[-1.6, 0.4], [-3.0, 2.4], [-3.9, 4.4], [-4.6, 6.2]], // anterior parietal
    [[-2.4, 0.6], [-4.4, 1.8], [-5.8, 3.4], [-6.6, 4.8]], // posterior parietal
    [[-2.8, 0.4], [-5.0, 0.6], [-6.8, 1.2], [-8.2, 1.8]], // angular
    [[-1.4, -0.4], [-3.4, -1.0], [-5.4, -1.2], [-6.8, -0.6]], // posterior temporal
    [[0.0, -0.6], [-0.8, -1.6], [-2.2, -2.4], [-3.6, -2.7]], // anterior temporal
  ];
  mcaBranches.forEach((b, i) => {
    const g = surfaceVessel([[0.4, -0.3], ...b], [0.09, 0.035], 0.1, 11 + i);
    list.push(g, mirror(g));
  });
  return merge(list);
}

export function veins() {
  const list: THREE.BufferGeometry[] = [];
  // superior sagittal sinus in the midline over the convexity
  const sss: THREE.Vector3[] = [];
  for (let z = 6.2; z >= -10.2; z -= 0.4) {
    const p = onTop(z, 0.25, 0.05);
    sss.push(new THREE.Vector3(0, Math.max(p.y, 0) + 0.12, z));
  }
  list.push(sweep(new THREE.CatmullRomCurve3(sss), { segments: 120, radial: 12, radius: profile([0.08, 0.15, 0.2, 0.26, 0.3]), aspect: () => 0.75 }));
  // transverse & sigmoid sinuses down to the jugular foramen
  const transverse = tube([[0, -0.2, -10.3], [2.6, -0.7, -9.6], [4.6, -1.5, -7.6], [5.0, -2.6, -5.6], [4.0, -3.8, -4.6], [3.2, -4.8, -3.4]], [0.28, 0.27, 0.25, 0.24, 0.22, 0.22], 12, 80);
  list.push(both(transverse));
  // straight sinus & great cerebral vein (of Galen)
  list.push(tube([[0, 0.6, -3.5], [0, 1.0, -4.6], [0, 0.4, -7.5], [0, -0.2, -10.3]], [0.12, 0.16, 0.2, 0.25], 10, 50));
  // superficial cortical veins draining upwards into the SSS
  const veinPaths: [number, number][][] = [
    [[1.0, 2.5], [1.6, 4.5], [1.2, 6.6]],
    [[-1.0, 2.4], [-1.6, 4.6], [-2.0, 6.8]],
    [[-3.4, 1.8], [-3.8, 4.0], [-4.0, 6.6]],
    [[-5.6, 1.2], [-5.6, 3.6], [-5.4, 6.0]],
    [[3.0, 1.0], [3.6, 3.0], [3.4, 5.6]],
    [[-2.0, -1.5], [-3.8, -1.0], [-5.6, -0.8], [-7.6, -1.0]], // vein of Labbé-like
  ];
  veinPaths.forEach((p, i) => {
    const g = surfaceVessel(p, [0.06, 0.09], 0.12, 41 + i);
    list.push(g, mirror(g));
  });
  return merge(list);
}
