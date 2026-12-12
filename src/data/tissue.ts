import type { NeuronTypeId } from '../state/appStore';

export type TissueClassId =
  | 'pyr23'
  | 'stellate'
  | 'pyr5'
  | 'pyr6'
  | 'basket'
  | 'astrocyte'
  | 'oligodendrocyte'
  | 'microglia'
  | 'vessels'
  | 'whiteMatter'
  | 'somata';

export interface TissueClass {
  id: TissueClassId;
  name: string;
  color: string;
  kind: 'neuron' | 'glia' | 'vascular' | 'fibres';
  summary: string;
  details: string[];
  openAs?: NeuronTypeId;
}

export const TISSUE_CLASSES: Record<TissueClassId, TissueClass> = {
  pyr23: {
    id: 'pyr23',
    name: 'Layer 2/3 pyramidal neurons',
    color: '#3ee0f0',
    kind: 'neuron',
    summary: 'Excitatory neurons of the supragranular layers. Their axons connect cortical areas with each other, including across the corpus callosum.',
    details: ['Receive input from layer 4 and other cortical areas', 'Dense horizontal connections between neighbouring columns', 'Apical dendrites reach layer 1'],
    openAs: 'pyramidal',
  },
  stellate: {
    id: 'stellate',
    name: 'Layer 4 spiny stellate cells',
    color: '#2fae5a',
    kind: 'neuron',
    summary: 'Excitatory "input" neurons of granular cortex: they receive most thalamocortical axons and relay to layer 2/3.',
    details: ['Star-shaped spiny dendrites confined largely to layer 4', 'Most prominent in primary sensory areas (e.g. V1, S1); absent in agranular motor cortex'],
    openAs: 'pyramidal',
  },
  pyr5: {
    id: 'pyr5',
    name: 'Layer 5 thick-tufted pyramidal neurons',
    color: '#60a5fa',
    kind: 'neuron',
    summary: 'The main output neurons of the cortex, projecting to the striatum, thalamus, brainstem and spinal cord.',
    details: ['Largest cortical neurons (Betz cells in M1)', 'Apical dendrite ~1 mm long with a tuft in layer 1', 'Dendritic Ca²⁺ spikes couple tuft and soma (BAC firing)'],
    openAs: 'pyramidal',
  },
  pyr6: {
    id: 'pyr6',
    name: 'Layer 6 corticothalamic neurons',
    color: '#818cf8',
    kind: 'neuron',
    summary: 'Pyramidal neurons that send feedback to the thalamus and modulate layer 4.',
    details: ['Outnumber thalamocortical inputs ~10:1 at thalamic relay cells', 'Apical dendrites typically end in layer 4'],
    openAs: 'pyramidal',
  },
  basket: {
    id: 'basket',
    name: 'GABAergic interneurons (basket cells)',
    color: '#a78bfa',
    kind: 'neuron',
    summary: 'Local inhibitory neurons in all layers (~20 % of cortical neurons) that control timing and gain of pyramidal cells.',
    details: ['PV⁺ basket cells pace gamma oscillations', 'Other classes (SST⁺ Martinotti, VIP⁺) target dendrites or other interneurons'],
    openAs: 'interneuron',
  },
  astrocyte: {
    id: 'astrocyte',
    name: 'Astrocytes',
    color: '#4ade80',
    kind: 'glia',
    summary:
      'Star-shaped glia that tile the cortex in non-overlapping domains, each contacting ~100 000 synapses and wrapping blood vessels with endfeet.',
    details: [
      'Take up glutamate (EAAT1/2) and K⁺ after neural activity',
      'Endfeet cover ~99 % of the capillary surface; they help regulate blood flow',
      'Supply lactate to neurons; part of the "tripartite synapse"',
    ],
  },
  oligodendrocyte: {
    id: 'oligodendrocyte',
    name: 'Oligodendrocytes',
    color: '#f5f5f4',
    kind: 'glia',
    summary: 'Glia that form CNS myelin. Each cell extends processes that wrap internodes on up to ~50 different axons.',
    details: ['Most abundant in white matter and deep layers', 'Myelin plasticity adapts conduction timing with learning', 'Destroyed in multiple sclerosis'],
  },
  microglia: {
    id: 'microglia',
    name: 'Microglia',
    color: '#fb923c',
    kind: 'glia',
    summary: 'Resident immune cells. Their highly ramified processes constantly survey the tissue and contact synapses.',
    details: ['Prune synapses during development (complement-tagged)', 'Become amoeboid and phagocytic after injury', '~5–10 % of brain cells'],
  },
  vessels: {
    id: 'vessels',
    name: 'Microvasculature',
    color: '#e5484d',
    kind: 'vascular',
    summary:
      'Penetrating arterioles descend from the pial surface and feed a dense capillary bed; venules ascend back. Nearly every neuron lies within ~15 µm of a capillary.',
    details: [
      'Capillary diameter ≈ 5–8 µm — about one red blood cell wide',
      'Endothelial tight junctions + pericytes + astrocyte endfeet form the blood–brain barrier',
      'Neurovascular coupling raises local blood flow within ~1–2 s of activity',
    ],
  },
  whiteMatter: {
    id: 'whiteMatter',
    name: 'White matter fibres',
    color: '#e8eef6',
    kind: 'fibres',
    summary: 'Below layer 6: densely packed myelinated axons connecting this cortex with other areas and subcortical targets.',
    details: ['Myelin lipids give the tissue its white colour', 'Tracts can be mapped in vivo with diffusion MRI'],
  },
  somata: {
    id: 'somata',
    name: 'Other neuronal somata',
    color: '#64748b',
    kind: 'neuron',
    summary:
      'Cell bodies of the many neurons whose processes are not drawn. Real cortex holds ~50 000–100 000 neurons per mm³; drawing all their processes would fill the block solid.',
    details: ['Soma size and density differ by layer: layer 4 is densely packed with small cells; layer 5 has the largest somata'],
  },
};

export interface CorticalLayer {
  id: string;
  name: string;
  /** depth fractions from the pial surface (0) to the white-matter border (1) */
  top: number;
  bottom: number;
  content: string;
}

export const CORTICAL_LAYERS: CorticalLayer[] = [
  { id: 'L1', name: 'Layer 1 — molecular', top: 0, bottom: 0.1, content: 'Few neurons; apical tufts, horizontal axons and feedback inputs from other areas.' },
  { id: 'L2', name: 'Layer 2 — external granular', top: 0.1, bottom: 0.22, content: 'Small pyramidal cells; cortico-cortical connections.' },
  { id: 'L3', name: 'Layer 3 — external pyramidal', top: 0.22, bottom: 0.45, content: 'Medium pyramidal cells projecting to other cortical areas (incl. callosal).' },
  { id: 'L4', name: 'Layer 4 — internal granular', top: 0.45, bottom: 0.55, content: 'Spiny stellate cells; main target of thalamic input.' },
  { id: 'L5', name: 'Layer 5 — internal pyramidal', top: 0.55, bottom: 0.75, content: 'Large pyramidal output neurons to subcortical targets.' },
  { id: 'L6', name: 'Layer 6 — multiform', top: 0.75, bottom: 1.0, content: 'Corticothalamic pyramidal cells and diverse neurons.' },
];
