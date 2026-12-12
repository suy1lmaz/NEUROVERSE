import type { NeuronTypeId } from '../state/appStore';

export type PartId =
  | 'soma'
  | 'nucleus'
  | 'dendrites'
  | 'spines'
  | 'hillock'
  | 'ais'
  | 'axon'
  | 'myelin'
  | 'nodes'
  | 'terminals'
  | 'boutons'
  | 'receptorEndings'
  | 'targets';

export interface PartInfo {
  id: PartId;
  name: string;
  color: string;
  summary: string;
  details: string[];
  numbers?: [string, string][];
}

export const PARTS: Record<PartId, PartInfo> = {
  soma: {
    id: 'soma',
    name: 'Soma (cell body)',
    color: '#2dd4bf',
    summary:
      'The metabolic centre of the neuron. Contains the nucleus, rough ER (Nissl substance), Golgi apparatus and mitochondria, and integrates synaptic currents arriving from the dendrites.',
    details: [
      'Synthesises most proteins, which are transported along dendrites and axon (axonal transport: fast ≈ 200–400 mm/day, slow ≈ 0.2–8 mm/day)',
      'Its membrane potential reflects the spatial and temporal summation of excitatory and inhibitory inputs',
      'Perisomatic inhibitory synapses (e.g. from basket cells) powerfully control output',
    ],
    numbers: [
      ['Diameter', '≈ 4 µm (cerebellar granule) – 100 µm (motor neuron)'],
      ['Resting potential', '≈ −60 to −75 mV'],
    ],
  },
  nucleus: {
    id: 'nucleus',
    name: 'Nucleus',
    color: '#a78bfa',
    summary:
      'Houses the chromosomal DNA. Mature neurons are post-mitotic, so the nucleus mainly controls gene expression — including activity-dependent transcription needed for long-term memory.',
    details: [
      'Neurons typically have a large, euchromatic nucleus with a prominent nucleolus (high protein synthesis)',
      'Activity → Ca²⁺ → CREB phosphorylation → transcription of plasticity genes (e.g. Arc, BDNF, c-fos)',
    ],
  },
  dendrites: {
    id: 'dendrites',
    name: 'Dendrites',
    color: '#3ee0f0',
    summary:
      'Branched processes that receive most synaptic input. Their geometry and ion channels shape how inputs are filtered, attenuated and combined before reaching the soma.',
    details: [
      'Passive cable properties attenuate distal inputs (length constant λ = √(R_m d / 4R_i))',
      'Many dendrites are active: Na⁺, Ca²⁺ and NMDA spikes, and back-propagating action potentials',
      'At branch points, daughter diameters roughly follow Rall\'s 3/2 power rule (d_p^{3/2} = Σ d_c^{3/2}) — used in this model\'s geometry',
    ],
    numbers: [
      ['Diameter', '≈ 0.5–5 µm'],
      ['Synapses per pyramidal neuron', '≈ 10 000–30 000'],
    ],
  },
  spines: {
    id: 'spines',
    name: 'Dendritic spines',
    color: '#7ff3ff',
    summary:
      'Tiny membrane protrusions (≈ 0.5–2 µm) that host most excitatory synapses. Each spine forms a biochemical compartment that isolates Ca²⁺ signals at an individual synapse.',
    details: [
      'Thin, stubby and mushroom spines; spine heads enlarge with LTP and shrink with LTD',
      'The postsynaptic density (PSD) holds AMPA/NMDA receptors, scaffolds (PSD-95) and CaMKII',
      'Spine loss is observed in several neurodegenerative and psychiatric conditions',
    ],
    numbers: [['Density', '≈ 1–3 spines / µm on pyramidal dendrites (shown sparser here)']],
  },
  hillock: {
    id: 'hillock',
    name: 'Axon hillock',
    color: '#5eead4',
    summary: 'The conical region where the axon leaves the soma; it transitions into the axon initial segment.',
    details: [
      'Classically described as the trigger zone; modern recordings place spike initiation mainly in the adjacent axon initial segment',
      'Contains few ribosomes (Nissl-free), distinguishing it from dendrite origins',
    ],
  },
  ais: {
    id: 'ais',
    name: 'Axon initial segment (AIS)',
    color: '#00ffd5',
    summary:
      'The first 20–60 µm of the axon, packed with voltage-gated Na⁺ channels (Nav1.6, Nav1.2) anchored by ankyrin-G. It has the lowest threshold in the cell and is where action potentials usually start.',
    details: [
      'Na⁺ channel density is many times that of the soma',
      'Acts as a diffusion barrier maintaining axonal vs somatodendritic protein identity',
      'Its position and length are plastic, tuning neuronal excitability',
    ],
    numbers: [['Length', '≈ 20–60 µm']],
  },
  axon: {
    id: 'axon',
    name: 'Axon',
    color: '#8b6cf0',
    summary:
      'A single output process that conducts action potentials, often over long distances, to synaptic terminals. Conduction velocity increases with diameter and with myelination.',
    details: [
      'Unmyelinated: velocity ∝ √diameter (≈ 0.5–2 m/s for thin C-fibres)',
      'Myelinated: velocity ≈ 6 m/s per µm of fibre diameter (up to ~120 m/s)',
      'Explore the quantitative model in the Action Potential lab',
    ],
    numbers: [
      ['Diameter', '≈ 0.1–20 µm (mammals)'],
      ['Length', 'µm (local interneurons) to > 1 m (motor neurons)'],
    ],
  },
  myelin: {
    id: 'myelin',
    name: 'Myelin sheath',
    color: '#e8eef6',
    summary:
      'Compact, lipid-rich spiral wrapping made by oligodendrocytes (CNS) or Schwann cells (PNS). It lowers membrane capacitance and raises resistance, so current jumps between nodes (saltatory conduction).',
    details: [
      'One oligodendrocyte myelinates segments of many axons; one Schwann cell myelinates one internode',
      'Internode length ≈ 100 × fibre diameter in the PNS (≈ 0.2–2 mm)',
      'Demyelination (e.g. multiple sclerosis, Guillain–Barré) slows or blocks conduction',
    ],
  },
  nodes: {
    id: 'nodes',
    name: 'Nodes of Ranvier',
    color: '#00f0ff',
    summary:
      'Short (≈ 1 µm) unmyelinated gaps between internodes with very high Na⁺ channel density, where the action potential is regenerated.',
    details: [
      'Na⁺ channels are clustered at the node; K⁺ channels (Kv1) sit under the myelin at the juxtaparanode',
      'Shown greatly enlarged here — at true scale nodes would be invisible',
    ],
    numbers: [['Length', '≈ 1 µm']],
  },
  terminals: {
    id: 'terminals',
    name: 'Axon terminals',
    color: '#f472b6',
    summary: 'Distal branches of the axon (terminal arbor) that distribute output to many target cells.',
    details: [
      'Branch points can fail to conduct at high frequency, a form of signal routing',
      'Terminal arbors may contact thousands of targets (e.g. a cortical pyramidal cell)',
    ],
  },
  boutons: {
    id: 'boutons',
    name: 'Synaptic boutons',
    color: '#fbbf24',
    summary:
      'Swellings that form presynaptic terminals: they contain synaptic vesicles, mitochondria and the active-zone machinery that releases neurotransmitter when Ca²⁺ enters.',
    details: [
      'Terminal boutons sit at branch ends; en passant boutons occur along the axon',
      'Each typically holds ~100–200 vesicles, of which ~5–10 are docked and readily releasable',
      'Explore release quantitatively in the Synapse lab',
    ],
    numbers: [['Diameter', '≈ 0.5–2 µm']],
  },
  receptorEndings: {
    id: 'receptorEndings',
    name: 'Peripheral receptive endings',
    color: '#4ade80',
    summary:
      'In pseudounipolar sensory neurons the peripheral axon branch ends in receptive terminals (free nerve endings or encapsulated receptors) that transduce stimuli into receptor potentials.',
    details: [
      'These neurons have no true dendrites: the receptive ending functions as the input zone',
      'Transduction channels include TRPV1 (heat/capsaicin), Piezo2 (touch), TRPM8 (cold)',
    ],
  },
  targets: {
    id: 'targets',
    name: 'Target cells',
    color: '#64748b',
    summary: 'Postsynaptic partners shown in outline for context (e.g. somata surrounded by basket-cell terminals, or a skeletal muscle fibre).',
    details: ['Rendered schematically'],
  },
};

export interface NeuronType {
  id: NeuronTypeId;
  name: string;
  short: string;
  location: string;
  transmitter: string;
  sign: 'excitatory' | 'inhibitory';
  summary: string;
  features: string[];
  table: [string, string][];
  scaleNote: string;
}

export const NEURON_TYPES: NeuronType[] = [
  {
    id: 'pyramidal',
    name: 'Pyramidal neuron',
    short: 'Cortical projection neuron',
    location: 'Cerebral cortex (layers 2/3, 5, 6), hippocampus (CA1, CA3), amygdala',
    transmitter: 'Glutamate',
    sign: 'excitatory',
    summary:
      'The principal excitatory neuron of the cortex: a triangular soma, a long apical dendrite ending in a tuft in layer 1, a skirt of basal dendrites, and a spiny dendritic tree. Its axon projects to other cortical areas or to subcortical targets.',
    features: [
      'Apical dendrite integrates top-down input; basal dendrites take local and thalamic input',
      'Dendrites densely covered with spines',
      'Layer-5 cells can fire dendritic Ca²⁺ spikes coupling the two dendritic compartments',
      'Axon gives off recurrent collaterals before leaving the cortex',
    ],
    table: [
      ['Soma diameter', '≈ 20–30 µm (Betz cells up to ~100 µm)'],
      ['Dendritic extent', 'apical ≈ 0.3–1 mm'],
      ['Firing', 'regular spiking (adapting) or bursting'],
      ['Share of cortical neurons', '≈ 70–80 %'],
    ],
    scaleNote: 'Main axon truncated; real layer-5 axons run for centimetres to the brainstem/spinal cord.',
  },
  {
    id: 'purkinje',
    name: 'Purkinje cell',
    short: 'Cerebellar output neuron',
    location: 'Cerebellar cortex (Purkinje-cell layer)',
    transmitter: 'GABA',
    sign: 'inhibitory',
    summary:
      'Among the largest neurons in the brain, with an elaborate, flat (espalier) dendritic tree in the molecular layer, oriented perpendicular to the parallel fibres. It is the sole output of the cerebellar cortex.',
    features: [
      'Dendritic tree is nearly two-dimensional and receives ~100 000–200 000 parallel-fibre synapses',
      'A single climbing fibre from the inferior olive wraps the proximal dendrites, causing "complex spikes"',
      'Fires simple spikes spontaneously at ~50–100 Hz',
      'Inhibits the deep cerebellar and vestibular nuclei',
    ],
    table: [
      ['Soma diameter', '≈ 20–40 µm'],
      ['Dendritic tree', '≈ 250 µm wide, ~300 µm tall, only ~10 µm thick'],
      ['Firing', 'simple spikes ~50–100 Hz; complex spikes ~1 Hz'],
    ],
    scaleNote: 'Tree is simplified (real trees carry far more branchlets).',
  },
  {
    id: 'interneuron',
    name: 'Basket-cell interneuron',
    short: 'Fast-spiking PV⁺ interneuron',
    location: 'Cortex and hippocampus (also cerebellar molecular layer)',
    transmitter: 'GABA',
    sign: 'inhibitory',
    summary:
      'A local inhibitory neuron whose axon forms "baskets" of synapses around the somata of target pyramidal cells. Parvalbumin-positive basket cells fire at very high rates and pace gamma-frequency oscillations.',
    features: [
      'Aspiny or sparsely spiny (smooth) dendrites',
      'Dense local axonal arbor with thousands of boutons',
      'Perisomatic inhibition controls spike timing in hundreds of pyramidal cells',
      'Kv3 channels give very brief spikes (< 0.5 ms) enabling > 200 Hz firing',
    ],
    table: [
      ['Soma diameter', '≈ 10–20 µm'],
      ['Axonal extent', '≈ 0.2–0.5 mm, mostly local'],
      ['Firing', 'fast-spiking, non-adapting'],
      ['Share of cortical neurons', 'interneurons ≈ 20 %, PV⁺ ≈ 40 % of those'],
    ],
    scaleNote: 'Axon shown unmyelinated; PV basket-cell axons can be partially myelinated proximally.',
  },
  {
    id: 'motor',
    name: 'Alpha motor neuron',
    short: 'Lower motor neuron',
    location: 'Spinal-cord ventral horn; motor nuclei of cranial nerves',
    transmitter: 'Acetylcholine',
    sign: 'excitatory',
    summary:
      'A large multipolar neuron whose thick myelinated axon leaves the CNS to innervate skeletal muscle fibres at neuromuscular junctions. A motor neuron and its muscle fibres form a motor unit.',
    features: [
      'Extensive dendritic tree receives corticospinal, interneuronal and sensory (Ia) input',
      'Axon collaterals excite Renshaw cells, which feed back inhibition',
      'At the NMJ, ACh acts on nicotinic receptors with a high safety factor',
      'Degenerates in amyotrophic lateral sclerosis (ALS) and spinal muscular atrophy',
    ],
    table: [
      ['Soma diameter', '≈ 50–70 µm'],
      ['Axon diameter', '≈ 12–20 µm (Aα), ~70–120 m/s'],
      ['Axon length', 'up to ≈ 1 m'],
    ],
    scaleNote: 'Axon length is compressed ~1000× to fit the view.',
  },
  {
    id: 'sensory',
    name: 'Pseudounipolar sensory neuron',
    short: 'Dorsal root ganglion neuron',
    location: 'Dorsal root ganglia and cranial-nerve sensory ganglia (PNS)',
    transmitter: 'Glutamate (plus neuropeptides, e.g. substance P, CGRP, in nociceptors)',
    sign: 'excitatory',
    summary:
      'A single stem process leaves the round soma and splits in a T-junction into a peripheral branch (to skin, muscle or viscera) and a central branch (into the spinal cord). Signals travel from periphery to centre, often bypassing the soma.',
    features: [
      'No true dendrites: peripheral receptive endings act as the input zone',
      'Both branches are axonal in structure and can be myelinated (Aβ touch) or unmyelinated (C nociceptors)',
      'The coiled initial segment ("glomerulus") lies close to the soma',
      'Soma surrounded by satellite glial cells',
    ],
    table: [
      ['Soma diameter', '≈ 20–100 µm (larger for proprioceptors)'],
      ['Conduction', 'Aβ ≈ 35–75 m/s; C ≈ 0.5–2 m/s'],
      ['Axon length', 'up to > 1 m (toe → spinal cord)'],
    ],
    scaleNote: 'Branch lengths are compressed; the receptor ending is drawn as free nerve endings.',
  },
];

export const neuronType = (id: NeuronTypeId) => NEURON_TYPES.find((n) => n.id === id)!;
