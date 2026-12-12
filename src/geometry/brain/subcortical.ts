import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { blob, curveOf, profile, sweep } from '../tube';

/**
 * Deep structures, built from anatomically shaped sweeps and deformed ellipsoids.
 * Positions follow approximate MNI-152 coordinates (scene: x = right, y = up, z = anterior, cm).
 * MODEL STATUS: illustrative geometry — shapes and placement are approximate.
 */

export interface StructurePart {
  geometry: THREE.BufferGeometry;
  /** sub-part label for tooltips, e.g. "caudate nucleus" */
  label: string;
}

const mirrorX = (g: THREE.BufferGeometry) => {
  const m = g.clone();
  m.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  // fix winding after mirroring
  const idx = m.getIndex();
  if (idx) {
    const a = idx.array as Uint16Array | Uint32Array;
    for (let i = 0; i < a.length; i += 3) {
      const t = a[i + 1];
      a[i + 1] = a[i + 2];
      a[i + 2] = t;
    }
    idx.needsUpdate = true;
  }
  m.computeVertexNormals();
  return m;
};

const bilateral = (make: () => THREE.BufferGeometry) => {
  const r = make();
  return mergeGeometries([r, mirrorX(r)])!;
};

/* ---------------------------------------------------------------- structures */

function thalamus() {
  return bilateral(() =>
    blob([1.05, 0.75, -1.7], [0.85, 0.95, 1.65], (n) => {
      // narrower anterior tubercle, bulging posterior pulvinar
      const ant = Math.max(0, n.z);
      const post = Math.max(0, -n.z);
      return 1 - 0.28 * ant * ant + 0.08 * post * post * (n.x > 0 ? 1 : 0.6);
    }),
  );
}

function hypothalamus() {
  // single midline structure forming the floor/walls of the 3rd ventricle, with mammillary bodies
  const body = blob([0, -0.95, -0.35], [0.75, 0.55, 0.85], (n) => 1 - 0.15 * Math.max(0, n.y));
  const mam = bilateral(() => blob([0.22, -1.35, -0.95], [0.2, 0.18, 0.2]));
  const stalk = sweep(curveOf([[0, -1.3, 0.1], [0, -1.8, 0.35], [0, -2.2, 0.45]]), { radius: profile([0.22, 0.12, 0.1]), segments: 16, radial: 10 });
  return mergeGeometries([body, mam, stalk])!;
}

function hippocampus() {
  return bilateral(() => {
    const c = curveOf([
      [2.55, -2.05, -0.75],
      [2.85, -1.75, -1.7],
      [2.85, -1.35, -2.7],
      [2.45, -0.6, -3.55],
      [1.85, 0.35, -3.75],
    ]);
    return sweep(c, {
      segments: 90,
      radial: 22,
      radius: profile([0.62, 0.55, 0.42, 0.32, 0.24, 0.16]),
      aspect: profile([0.75, 0.7, 0.65, 0.6, 0.6]),
      // pes hippocampi: digitations on the head
      bump: (t, a) => 1 + (t < 0.25 ? 0.09 * (1 - t / 0.25) * Math.max(0, Math.sin(a * 4)) : 0),
      up: new THREE.Vector3(0.6, 1, 0),
    });
  });
}

function amygdala() {
  return bilateral(() =>
    blob([2.25, -1.75, -0.05], [0.68, 0.62, 0.82], (n) => 1 + 0.08 * n.x * n.y - 0.1 * Math.max(0, -n.z) * n.y, new THREE.Euler(0.25, 0.15, 0)),
  );
}

export interface BasalGangliaParts {
  caudate: THREE.BufferGeometry;
  putamen: THREE.BufferGeometry;
  pallidus: THREE.BufferGeometry;
  nigra: THREE.BufferGeometry;
}

function basalGanglia(): BasalGangliaParts {
  const caudate = bilateral(() =>
    sweep(
      curveOf([
        [1.3, 1.1, 2.3],
        [1.45, 1.75, 1.0],
        [1.65, 2.05, -0.6],
        [1.95, 1.9, -2.3],
        [2.55, 1.2, -3.4],
        [3.0, 0.1, -3.1],
        [3.0, -0.8, -2.0],
        [2.75, -1.25, -0.9],
      ]),
      {
        segments: 110,
        radial: 18,
        radius: profile([0.72, 0.6, 0.42, 0.3, 0.22, 0.16, 0.12, 0.09]),
        aspect: profile([1.2, 1.0, 0.85, 0.8, 0.8]),
      },
    ),
  );
  const putamen = bilateral(() =>
    blob([2.55, 0.35, 0.15], [0.55, 1.15, 1.95], (n) => 1 - 0.18 * Math.max(0, -n.x) - 0.08 * n.y * n.y, new THREE.Euler(0.1, 0.12, -0.12)),
  );
  const pallidus = bilateral(() =>
    blob([1.9, 0.05, -0.25], [0.34, 0.72, 1.0], (n) => 1 - 0.25 * Math.max(0, -n.x), new THREE.Euler(0.05, 0.15, -0.25)),
  );
  // substantia nigra — midbrain component of the basal-ganglia circuit
  const nigra = bilateral(() => blob([0.85, -0.95, -1.75], [0.22, 0.15, 0.55], undefined, new THREE.Euler(0.2, 0.5, 0)));
  return { caudate, putamen, pallidus, nigra };
}

function corpusCallosum() {
  const c = curveOf([
    [0, -0.1, 1.6], // rostrum
    [0, 0.55, 2.6], // genu
    [0, 1.75, 2.35],
    [0, 2.35, 0.8], // body
    [0, 2.35, -1.4],
    [0, 2.0, -3.1],
    [0, 1.05, -3.95], // splenium
    [0, 0.55, -3.6],
  ]);
  return sweep(c, {
    segments: 140,
    radial: 28,
    // cross-section: wide laterally (fanning into the hemispheres), thin dorso-ventrally
    radius: profile([0.75, 1.3, 1.5, 1.65, 1.65, 1.6, 1.45, 0.9]),
    aspect: profile([0.45, 0.42, 0.25, 0.2, 0.2, 0.24, 0.55, 0.6]),
    exponent: 3.2,
    up: new THREE.Vector3(1, 0, 0),
  });
}

function brainstem() {
  const c = curveOf([
    [0, -0.3, -1.85], // upper midbrain
    [0, -1.3, -2.0],
    [0, -2.5, -2.1], // pons
    [0, -3.6, -2.45],
    [0, -4.7, -2.9], // medulla
    [0, -6.1, -3.35],
  ]);
  const stem = sweep(c, {
    segments: 90,
    radial: 32,
    radius: profile([1.0, 1.0, 1.32, 1.25, 0.8, 0.62]),
    aspect: profile([0.85, 0.85, 0.82, 0.8, 0.82, 0.85]),
    // pons bulges anteriorly; cerebral peduncles diverge superiorly
    bump: (t, a) => 1 + (t > 0.3 && t < 0.62 ? 0.12 * Math.sin(((t - 0.3) / 0.32) * Math.PI) * Math.max(0, Math.cos(a)) : 0),
    up: new THREE.Vector3(0, 0, 1),
  });
  // cerebral peduncles
  const ped = bilateral(() =>
    sweep(curveOf([[0.4, -0.5, -1.6], [0.9, 0.25, -1.3], [1.35, 0.75, -1.15]]), { radius: profile([0.55, 0.42, 0.3]), segments: 20, radial: 14 }),
  );
  // middle cerebellar peduncles connecting pons ↔ cerebellum
  const mcp = bilateral(() =>
    sweep(curveOf([[0.7, -2.6, -2.6], [1.4, -2.9, -3.4], [1.9, -3.1, -4.1]]), { radius: profile([0.5, 0.45, 0.4]), segments: 20, radial: 14 }),
  );
  return mergeGeometries([stem, ped, mcp])!;
}

/* ---------------------------------------------------------------- pathways */

export interface PathwayDef {
  id: string;
  name: string;
  color: string;
  bilateral: boolean;
  pts: [number, number, number][];
  radius: number;
  /** propagation direction for the animated pulses: +1 along pts order */
  dir: 1 | -1;
  description: string;
  transmitter?: string;
}

export const PATHWAYS: PathwayDef[] = [
  {
    id: 'corticospinal',
    name: 'Corticospinal tract',
    color: '#3ee0f0',
    bilateral: true,
    pts: [
      [2.3, 6.4, -2.0],
      [2.0, 3.6, -1.3],
      [1.7, 1.2, -0.9], // posterior limb of internal capsule
      [0.95, -0.6, -1.55], // cerebral peduncle
      [0.55, -2.5, -1.75], // basis pontis
      [0.35, -4.6, -2.45], // medullary pyramid
      [-0.25, -5.9, -3.05], // pyramidal decussation (crosses midline)
    ],
    radius: 0.09,
    dir: 1,
    description:
      'Upper motor neurons (layer 5 pyramidal cells, incl. Betz cells of primary motor cortex) project through the internal capsule, cerebral peduncle, pons and medullary pyramids. ~85–90 % of fibres cross at the pyramidal decussation (lateral corticospinal tract). Glutamatergic.',
    transmitter: 'glutamate',
  },
  {
    id: 'arcuate',
    name: 'Arcuate fasciculus (left)',
    color: '#a78bfa',
    bilateral: false,
    pts: [
      [-5.0, 2.1, 2.4], // Broca (inferior frontal gyrus)
      [-5.0, 3.0, 0.2],
      [-4.8, 3.6, -2.2],
      [-5.0, 2.4, -4.6],
      [-5.6, 0.4, -4.0], // Wernicke (posterior superior temporal)
    ],
    radius: 0.08,
    dir: -1,
    description:
      'Association fibre bundle linking posterior temporal (Wernicke) and inferior frontal (Broca) language areas, arching around the Sylvian fissure. Typically left-lateralised. The classic "Wernicke–Geschwind" model is now considered an oversimplification of a broader dorsal language stream.',
  },
  {
    id: 'optic',
    name: 'Optic radiation',
    color: '#60a5fa',
    bilateral: true,
    pts: [
      [1.9, -0.1, -2.9], // lateral geniculate nucleus
      [3.0, -0.6, -2.1], // Meyer's loop
      [3.3, 0.1, -4.0],
      [2.5, 0.6, -6.8],
      [1.0, 0.75, -9.3], // calcarine cortex (V1)
    ],
    radius: 0.08,
    dir: 1,
    description:
      'Geniculocalcarine tract from the lateral geniculate nucleus of the thalamus to primary visual cortex (V1) along the calcarine sulcus. Inferior fibres loop forward into the temporal lobe (Meyer\'s loop).',
    transmitter: 'glutamate',
  },
  {
    id: 'fornix',
    name: 'Fornix',
    color: '#2dd4bf',
    bilateral: true,
    pts: [
      [1.9, 0.35, -3.7], // hippocampal fimbria / crus
      [0.9, 1.6, -2.9],
      [0.3, 1.95, -1.3], // body under the corpus callosum
      [0.25, 1.2, 0.4], // column
      [0.22, -0.4, -0.3],
      [0.22, -1.3, -0.9], // mammillary body
    ],
    radius: 0.08,
    dir: 1,
    description:
      'Major output of the hippocampus, arching under the corpus callosum to the mammillary bodies (hypothalamus) and septal nuclei. Part of the Papez circuit implicated in episodic memory.',
  },
  {
    id: 'nigrostriatal',
    name: 'Nigrostriatal pathway',
    color: '#fb7185',
    bilateral: true,
    pts: [
      [0.85, -0.95, -1.75], // substantia nigra pars compacta
      [1.5, -0.4, -0.9],
      [2.2, 0.2, 0.0],
      [2.4, 0.5, 0.6], // putamen / caudate
    ],
    radius: 0.07,
    dir: 1,
    description:
      'Dopaminergic projection from the substantia nigra pars compacta to the dorsal striatum (caudate & putamen). Degeneration of these neurons underlies the motor symptoms of Parkinson\'s disease.',
    transmitter: 'dopamine',
  },
];

export function pathwayGeometry(p: PathwayDef) {
  const make = () => sweep(curveOf(p.pts), { segments: 120, radial: 8, radius: () => p.radius });
  return p.bilateral ? mergeGeometries([make(), mirrorX(make())])! : make();
}

/* ---------------------------------------------------------------- assembly */

export interface SubcorticalSet {
  thalamus: THREE.BufferGeometry;
  hypothalamus: THREE.BufferGeometry;
  hippocampus: THREE.BufferGeometry;
  amygdala: THREE.BufferGeometry;
  basalGanglia: BasalGangliaParts;
  corpusCallosum: THREE.BufferGeometry;
  brainstem: THREE.BufferGeometry;
}

let cached: SubcorticalSet | null = null;
export function buildSubcortical(): SubcorticalSet {
  if (cached) return cached;
  cached = {
    thalamus: thalamus(),
    hypothalamus: hypothalamus(),
    hippocampus: hippocampus(),
    amygdala: amygdala(),
    basalGanglia: basalGanglia(),
    corpusCallosum: corpusCallosum(),
    brainstem: brainstem(),
  };
  return cached;
}
