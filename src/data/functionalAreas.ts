import { centralZ, lobeAt, sylvianY } from '../geometry/brain/cortexShape';

/**
 * Functional / cytoarchitectonic cortical areas (Brodmann areas, BA).
 * Boundaries are approximations drawn from the same sulcal landmarks that shape the
 * procedural cortex — they indicate typical location, not individual anatomy
 * (real areal borders vary between people and do not follow sulci exactly).
 */

export interface FunctionalArea {
  id: string;
  name: string;
  ba: string;
  color: string;
  lateralized?: 'left' | 'right';
  function: string;
  details: string[];
}

export const FUNCTIONAL_AREAS: FunctionalArea[] = [
  {
    id: 'M1',
    name: 'Primary motor cortex',
    ba: 'BA 4',
    color: '#ff5d73',
    function: 'Executes voluntary movement of the opposite side of the body.',
    details: [
      'Somatotopic "motor homunculus": legs medially, face and hands laterally, with hands and mouth over-represented',
      'Giant layer-5 Betz cells project down the corticospinal tract',
      'Electrical stimulation evokes simple movements (Penfield)',
    ],
  },
  {
    id: 'S1',
    name: 'Primary somatosensory cortex',
    ba: 'BA 3, 1, 2',
    color: '#ffb547',
    function: 'Touch, pressure, vibration, proprioception, pain and temperature from the opposite side of the body.',
    details: ['Sensory homunculus mirrors the motor map across the central sulcus', 'BA 3b: touch; BA 3a: proprioception; BA 1/2: texture, size and shape'],
  },
  {
    id: 'PMC',
    name: 'Premotor cortex',
    ba: 'BA 6 (lateral)',
    color: '#ff8a5c',
    function: 'Plans and selects movements, especially those guided by external cues.',
    details: ['Contains mirror neurons (ventral premotor) active when performing or observing actions'],
  },
  {
    id: 'SMA',
    name: 'Supplementary motor area',
    ba: 'BA 6 (medial)',
    color: '#f472b6',
    function: 'Internally generated movement sequences and bimanual coordination.',
    details: ['Readiness potential (Bereitschaftspotential) arises here before voluntary movements'],
  },
  {
    id: 'FEF',
    name: 'Frontal eye field',
    ba: 'BA 8',
    color: '#e879f9',
    function: 'Voluntary saccades and visual attention.',
    details: ['Microstimulation evokes saccades and enhances visual processing of the corresponding location'],
  },
  {
    id: 'DLPFC',
    name: 'Dorsolateral prefrontal cortex',
    ba: 'BA 9, 46',
    color: '#60a5fa',
    function: 'Working memory, planning, cognitive control.',
    details: ['Neurons show persistent delay-period activity in working-memory tasks', 'Dopamine D1 signalling tunes its function'],
  },
  {
    id: 'OFC',
    name: 'Orbitofrontal cortex',
    ba: 'BA 11, 12, 47',
    color: '#38bdf8',
    function: 'Value, reward expectation and flexible decision making.',
    details: ['Damage impairs reversal learning and social judgement'],
  },
  {
    id: 'Broca',
    name: "Broca's area",
    ba: 'BA 44, 45',
    color: '#facc15',
    lateralized: 'left',
    function: 'Speech production, articulation planning and syntactic processing.',
    details: ['Usually in the left inferior frontal gyrus', 'Lesions cause non-fluent (expressive) aphasia'],
  },
  {
    id: 'A1',
    name: 'Primary auditory cortex',
    ba: 'BA 41, 42',
    color: '#4ade80',
    function: 'First cortical stage of hearing; tonotopic frequency maps.',
    details: ["On Heschl's gyrus, on the upper surface of the temporal lobe inside the lateral sulcus", 'Receives input from the medial geniculate nucleus'],
  },
  {
    id: 'Wernicke',
    name: "Wernicke's area",
    ba: 'posterior BA 22',
    color: '#a3e635',
    lateralized: 'left',
    function: 'Language comprehension.',
    details: ['Posterior superior temporal gyrus, usually left', 'Lesions cause fluent but meaningless speech with poor comprehension'],
  },
  {
    id: 'V1',
    name: 'Primary visual cortex',
    ba: 'BA 17',
    color: '#a78bfa',
    function: 'First cortical stage of vision: orientation, spatial frequency, binocular disparity, colour.',
    details: ['Lies along the calcarine sulcus; the fovea maps to the occipital pole', 'Retinotopic: each hemisphere sees the opposite visual hemifield'],
  },
  {
    id: 'V2',
    name: 'Extrastriate visual cortex',
    ba: 'BA 18, 19',
    color: '#818cf8',
    function: 'Higher visual processing (V2, V3, V4 colour, …).',
    details: ['Feeds the dorsal (where/how) and ventral (what) streams'],
  },
  {
    id: 'MT',
    name: 'Middle temporal area (V5/MT)',
    ba: 'BA 19/37 border',
    color: '#c084fc',
    function: 'Visual motion perception.',
    details: ['Damage causes akinetopsia (motion blindness)'],
  },
  {
    id: 'FFA',
    name: 'Fusiform face area',
    ba: 'BA 37',
    color: '#e0508f',
    function: 'Face recognition (ventral visual stream).',
    details: ['Often stronger on the right', 'Damage can cause prosopagnosia (face blindness)'],
  },
  {
    id: 'AG',
    name: 'Angular gyrus',
    ba: 'BA 39',
    color: '#2dd4bf',
    function: 'Reading, semantic processing, number manipulation and attention.',
    details: ['Left lesions: Gerstmann syndrome (agraphia, acalculia, finger agnosia, left–right confusion)'],
  },
  {
    id: 'SMG',
    name: 'Supramarginal gyrus',
    ba: 'BA 40',
    color: '#14b8a6',
    function: 'Phonological processing, tool use (praxis) and somatosensory integration.',
    details: ['Left lesions can cause ideomotor apraxia and conduction aphasia'],
  },
  {
    id: 'SPL',
    name: 'Superior parietal lobule',
    ba: 'BA 5, 7',
    color: '#22d3ee',
    function: 'Spatial orientation, visually guided reaching and body schema.',
    details: ['Part of the dorsal visual stream'],
  },
  {
    id: 'PCun',
    name: 'Precuneus',
    ba: 'BA 7 (medial)',
    color: '#0ea5e9',
    function: 'Self-referential thought, episodic memory retrieval, visuospatial imagery.',
    details: ['Core hub of the default-mode network; very high resting metabolism'],
  },
  {
    id: 'CG',
    name: 'Cingulate cortex',
    ba: 'BA 23, 24, 31, 32',
    color: '#fb923c',
    function: 'Error monitoring, conflict, emotion and pain affect (anterior); memory and self-reference (posterior).',
    details: ['Wraps around the corpus callosum on the medial surface', 'Part of the limbic lobe'],
  },
  {
    id: 'EC',
    name: 'Entorhinal / parahippocampal cortex',
    ba: 'BA 28, 34, 35, 36',
    color: '#f43f5e',
    function: 'Gateway between neocortex and hippocampus; spatial "grid cells".',
    details: ['Among the first regions affected in Alzheimer\'s disease'],
  },
  {
    id: 'TP',
    name: 'Temporal pole',
    ba: 'BA 38',
    color: '#84cc16',
    function: 'Semantic memory and social-emotional processing.',
    details: ['Degeneration causes semantic dementia'],
  },
];

export const areaById = (id: string | null) => FUNCTIONAL_AREAS.find((a) => a.id === id) ?? null;

/**
 * Classify a cortical surface point. `ax` is |x| (distance from the midline),
 * `side` the hemisphere. Returns an index into FUNCTIONAL_AREAS or −1.
 */
export function areaAt(ax: number, y: number, z: number, side: 'left' | 'right'): number {
  const idx = (id: string) => FUNCTIONAL_AREAS.findIndex((a) => a.id === id);
  const lobe = lobeAt(ax, y, z); // 0 PFC, 1 frontal, 2 parietal, 3 temporal, 4 occipital
  const cz = centralZ(y);
  const medial = ax < 1.25;
  const lateral = ax > 3.6;
  const sy = sylvianY(z);
  // soft elliptical extent in the (z, y) plane, with a gentle wobble so borders are not geometric
  const wob = 0.08 * Math.sin(z * 2.1 + y * 1.7) + 0.06 * Math.sin(y * 3.3 - z * 1.3);
  const inEllipse = (zc: number, yc: number, rz: number, ry: number) => ((z - zc) / rz) ** 2 + ((y - yc) / ry) ** 2 < 1 + wob;

  // Broca's area (inferior frontal gyrus) straddles the premotor / prefrontal boundary
  if ((lobe === 0 || lobe === 1) && side === 'left' && lateral && z > cz + 1.35 && inEllipse(2.0, 0.75, 1.45, 1.05)) return idx('Broca');
  if (lobe === 4) {
    if ((medial && y > -0.5 && y < 2.4) || z < -10.0) return idx('V1');
    if (lateral && inEllipse(-7.4, -0.2, 1.1, 1.1)) return idx('MT');
    return idx('V2');
  }
  // cingulate gyrus: a ring around the corpus callosum on the medial wall
  if (medial) {
    const dz = (z + 0.6) / 4.7;
    const dy = (y - 1.0) / 3.0;
    const r = Math.sqrt(dz * dz + dy * dy);
    if (r > 0.72 && r < 1.12 && y > 0.2) return idx('CG');
  }
  if (lobe === 3) {
    if (ax > 1.6 && ax < 3.1 && y < -1.3 && inEllipse(-1.9, -2.2, 2.8, 1.4)) return idx('EC');
    if (z > 1.4 + wob * 3) return idx('TP');
    if (y < -2.2 && ax > 2.4 && ax < 4.4 && inEllipse(-4.7, -3.0, 1.6, 1.0)) return idx('FFA');
    if (ax > 3.0 && ax < 5.6 && y > sy - 1.0 && inEllipse(-1.9, sy - 0.2, 1.0, 0.75)) return idx('A1');
    if (side === 'left' && lateral && inEllipse(-4.3, 0.0, 1.35, 1.25)) return idx('Wernicke');
    return -1;
  }
  if (lobe === 2) {
    if (z > cz - 1.45) return idx('S1');
    if (medial) return idx('PCun');
    if (y > 4.3) return idx('SPL');
    if (lateral && z < -5.3) return idx('AG');
    if (lateral) return idx('SMG');
    return idx('SPL');
  }
  if (lobe === 1) {
    if (z < cz + 1.35) return idx('M1');
    if (medial || ax < 1.8) return idx('SMA');
    return idx('PMC');
  }
  if (lobe === 0) {
    if (y < -0.7 && z > 2.2) return idx('OFC');
    if (!medial && inEllipse(cz + 4.3, 4.9, 0.8, 1.0)) return idx('FEF');
    if (!medial && y > 1.8 && y < 5.8) return idx('DLPFC');
    return -1;
  }
  return -1;
}
