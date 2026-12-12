import type { BrainLayers, NeuronTypeId } from '../state/appStore';

/**
 * Anatomical knowledge base. Content summarises textbook neuroanatomy
 * (e.g. Kandel et al., Principles of Neural Science; Purves et al., Neuroscience).
 * Functional statements describe well-established associations; the brain is highly
 * interconnected and no region performs a function in isolation.
 */

export interface Connection {
  target: string; // region id
  via?: string;
  note: string;
}

export interface Region {
  id: string;
  name: string;
  layer: keyof BrainLayers;
  group: string;
  color: string;
  /** child region ids that are also highlighted when this is selected */
  includes?: string[];
  summary: string;
  functions: string[];
  connections: Connection[];
  clinical: string;
  cellTypes: string;
  dive?: { type: NeuronTypeId; label: string };
  facts?: string[];
}

export const REGIONS: Region[] = [
  {
    id: 'hemisphere-left',
    name: 'Left cerebral hemisphere',
    layer: 'cortex',
    group: 'Cerebrum',
    color: '#5fb6d6',
    includes: ['prefrontal', 'frontal', 'parietal', 'temporal', 'occipital'],
    summary:
      'One of two cerebral hemispheres, separated from the right by the longitudinal fissure and linked to it mainly by the corpus callosum. Each hemisphere chiefly controls and senses the opposite (contralateral) side of the body.',
    functions: [
      'Language production and comprehension are left-lateralised in ~95 % of right-handers and ~70 % of left-handers',
      'Contralateral (right-side) motor control and somatosensation',
      'Fine-grained sequential and verbal processing (a statistical tendency, not a strict division)',
    ],
    connections: [{ target: 'hemisphere-right', via: 'corpus callosum, anterior commissure', note: 'Interhemispheric transfer.' }],
    clinical: 'Left-hemisphere strokes frequently cause aphasia and right-sided weakness. Popular "left-brain/right-brain personality" ideas are not supported by evidence.',
    cellTypes: 'Six-layered neocortex: ~80 % excitatory pyramidal and spiny stellate neurons, ~20 % inhibitory interneurons.',
  },
  {
    id: 'hemisphere-right',
    name: 'Right cerebral hemisphere',
    layer: 'cortex',
    group: 'Cerebrum',
    color: '#5fb6d6',
    includes: ['prefrontal', 'frontal', 'parietal', 'temporal', 'occipital'],
    summary:
      'Mirror counterpart of the left hemisphere. Anatomically similar, with modest asymmetries (e.g. the planum temporale is usually larger on the left).',
    functions: [
      'Contralateral (left-side) motor control and somatosensation',
      'Visuospatial attention to both hemifields (hence left neglect after right parietal damage)',
      'Contributions to prosody and emotional facial processing',
    ],
    connections: [{ target: 'hemisphere-left', via: 'corpus callosum', note: 'Interhemispheric transfer.' }],
    clinical: 'Right parietal lesions can cause hemispatial neglect of the left side of space.',
    cellTypes: 'Same laminar neocortical organisation as the left hemisphere.',
  },
  {
    id: 'prefrontal',
    name: 'Prefrontal cortex',
    layer: 'cortex',
    group: 'Cerebral cortex',
    color: '#4fa3d9',
    summary:
      'The anterior frontal lobe, in front of premotor cortex: dorsolateral, ventrolateral, medial and orbitofrontal subdivisions. Disproportionately expanded in humans and among the last regions to mature (into the mid-20s).',
    functions: [
      'Executive functions: working memory, planning, cognitive flexibility, inhibition of inappropriate actions',
      'Goal-directed behaviour and decision-making (orbitofrontal: value and reward expectation)',
      'Social cognition and emotional regulation (medial PFC, with amygdala)',
      'Broca\'s area (inferior frontal gyrus, BA 44/45) supports speech production and syntax',
    ],
    connections: [
      { target: 'thalamus', via: 'mediodorsal nucleus', note: 'Reciprocal thalamocortical loops.' },
      { target: 'basalGanglia', via: 'caudate nucleus', note: 'Cortico-striato-thalamo-cortical loops for action selection.' },
      { target: 'amygdala', note: 'Top-down regulation of emotional responses.' },
      { target: 'parietal', via: 'superior longitudinal fasciculus', note: 'Fronto-parietal attention / control network.' },
      { target: 'hippocampus', note: 'Memory consolidation and retrieval.' },
    ],
    clinical:
      'Damage (e.g. Phineas Gage, 1848) alters personality, judgement and impulse control. Implicated in schizophrenia, ADHD and depression. Dopamine (D1) in PFC tunes working memory along an inverted-U curve.',
    cellTypes: 'Granular (layer 4-containing) association cortex; layer 3 pyramidal neurons with persistent activity during working memory.',
    dive: { type: 'pyramidal', label: 'Layer 3 / 5 pyramidal neurons' },
  },
  {
    id: 'frontal',
    name: 'Frontal lobe',
    layer: 'cortex',
    group: 'Cerebral cortex',
    color: '#3d8fd1',
    includes: ['prefrontal'],
    summary:
      'Largest lobe, anterior to the central sulcus and above the lateral (Sylvian) fissure. Its posterior part contains primary motor cortex (precentral gyrus, BA 4) and premotor / supplementary motor areas (BA 6); the anterior part is prefrontal cortex.',
    functions: [
      'Voluntary movement: primary motor cortex has a somatotopic "motor homunculus"',
      'Movement planning and sequencing (premotor cortex, supplementary motor area)',
      'Frontal eye fields control voluntary saccades',
      'Executive and language functions (via prefrontal cortex)',
    ],
    connections: [
      { target: 'brainstem', via: 'corticospinal & corticobulbar tracts', note: 'Descending motor commands to brainstem and spinal motor neurons.' },
      { target: 'basalGanglia', note: 'Motor loop through the putamen.' },
      { target: 'cerebellum', via: 'pontine nuclei', note: 'Cortico-ponto-cerebellar pathway for motor coordination.' },
      { target: 'thalamus', via: 'ventral lateral nucleus', note: 'Receives cerebellar and basal-ganglia output.' },
      { target: 'parietal', note: 'Sensorimotor integration across the central sulcus.' },
    ],
    clinical: 'Strokes in motor cortex cause contralateral weakness; damage to Broca\'s area causes non-fluent aphasia.',
    cellTypes: 'Agranular motor cortex (no layer 4) with giant layer-5 Betz cells — among the largest neurons in the CNS.',
    dive: { type: 'pyramidal', label: 'Layer 5 pyramidal (Betz) cells' },
  },
  {
    id: 'parietal',
    name: 'Parietal lobe',
    layer: 'cortex',
    group: 'Cerebral cortex',
    color: '#38b6c4',
    summary:
      'Between the central sulcus and the parieto-occipital sulcus. Contains primary somatosensory cortex (postcentral gyrus, BA 3-1-2), superior and inferior parietal lobules, and the precuneus.',
    functions: [
      'Somatosensation (touch, proprioception, pain, temperature) with a somatotopic "sensory homunculus"',
      'Spatial attention and the representation of space around the body',
      'Sensorimotor transformation for reaching and grasping (dorsal "where/how" visual stream)',
      'Number processing and calculation (intraparietal sulcus)',
    ],
    connections: [
      { target: 'thalamus', via: 'ventral posterior nucleus', note: 'Somatosensory relay.' },
      { target: 'frontal', note: 'Fronto-parietal networks for attention and action.' },
      { target: 'occipital', note: 'Dorsal visual stream.' },
      { target: 'temporal', note: 'Multimodal association in the inferior parietal lobule.' },
    ],
    clinical: 'Right parietal damage → hemispatial neglect; left angular gyrus damage → Gerstmann syndrome (agraphia, acalculia, finger agnosia, left-right confusion).',
    cellTypes: 'Granular somatosensory cortex with prominent layer 4 receiving thalamic input.',
    dive: { type: 'pyramidal', label: 'Pyramidal neurons' },
  },
  {
    id: 'temporal',
    name: 'Temporal lobe',
    layer: 'cortex',
    group: 'Cerebral cortex',
    color: '#5a7fe0',
    summary:
      'Below the lateral fissure. Lateral surface: superior, middle and inferior temporal gyri. Contains primary auditory cortex (Heschl\'s gyrus) and, medially, the hippocampal formation and amygdala.',
    functions: [
      'Hearing: primary auditory cortex is tonotopically organised',
      'Language comprehension (Wernicke\'s area, posterior superior temporal gyrus — usually left)',
      'Object and face recognition (ventral "what" visual stream; fusiform face area)',
      'Declarative memory (medial temporal lobe)',
    ],
    connections: [
      { target: 'hippocampus', via: 'entorhinal cortex', note: 'Gateway for neocortical input to the hippocampus.' },
      { target: 'frontal', via: 'arcuate & uncinate fasciculi', note: 'Language and semantic networks.' },
      { target: 'thalamus', via: 'medial geniculate nucleus', note: 'Auditory relay.' },
      { target: 'occipital', via: 'inferior longitudinal fasciculus', note: 'Ventral visual stream.' },
    ],
    clinical: 'Temporal lobe epilepsy is the most common focal epilepsy in adults. Wernicke\'s aphasia: fluent but meaningless speech with poor comprehension.',
    cellTypes: 'Neocortex laterally; three-layered allocortex (archicortex) in the hippocampus.',
    dive: { type: 'pyramidal', label: 'Pyramidal neurons' },
  },
  {
    id: 'occipital',
    name: 'Occipital lobe',
    layer: 'cortex',
    group: 'Cerebral cortex',
    color: '#7c6ff0',
    summary:
      'Most posterior lobe. Primary visual cortex (V1, striate cortex, BA 17) lies along the calcarine sulcus, surrounded by extrastriate areas V2, V3, V4, V5/MT.',
    functions: [
      'Primary visual processing: orientation, spatial frequency, ocular dominance, colour',
      'Retinotopic maps: each point of the visual field maps to a point in V1 (contralateral hemifield)',
      'Motion (V5/MT) and colour (V4) analysis',
    ],
    connections: [
      { target: 'thalamus', via: 'optic radiation from lateral geniculate nucleus', note: 'Main visual input.' },
      { target: 'parietal', note: 'Dorsal stream: where/how.' },
      { target: 'temporal', note: 'Ventral stream: what.' },
    ],
    clinical: 'Damage to V1 causes contralateral homonymous hemianopia; some patients retain "blindsight".',
    cellTypes: 'V1 has an unusually thick, subdivided layer 4 (stria of Gennari visible to the naked eye).',
    dive: { type: 'pyramidal', label: 'Pyramidal neurons' },
  },
  {
    id: 'cerebellum',
    name: 'Cerebellum',
    layer: 'hindbrain',
    group: 'Hindbrain',
    color: '#8b6cf0',
    summary:
      'Highly folded (folia) structure beneath the occipital lobes. Only ~10 % of brain volume but contains ~80 % of all neurons (~69 billion, mostly granule cells).',
    functions: [
      'Coordination, timing and precision of movement',
      'Motor learning and error correction (e.g. adaptation of the vestibulo-ocular reflex)',
      'Balance and posture (vestibulocerebellum)',
      'Contributions to cognition and language timing (via cerebro-cerebellar loops)',
    ],
    connections: [
      { target: 'brainstem', via: 'cerebellar peduncles', note: 'Inputs from pontine nuclei (mossy fibres) and inferior olive (climbing fibres).' },
      { target: 'thalamus', via: 'deep cerebellar nuclei → ventral lateral nucleus', note: 'Output to motor cortex.' },
      { target: 'frontal', note: 'Closed cerebro-cerebellar loops.' },
    ],
    clinical: 'Cerebellar lesions cause ipsilateral ataxia, intention tremor, dysmetria and dysarthria — not paralysis. Alcohol particularly affects the vermis.',
    cellTypes: 'Three-layered cortex: molecular, Purkinje and granular layers. Purkinje cells are its sole output neurons and are GABAergic (inhibitory).',
    dive: { type: 'purkinje', label: 'Purkinje cells' },
  },
  {
    id: 'brainstem',
    name: 'Brainstem',
    layer: 'hindbrain',
    group: 'Hindbrain',
    color: '#4a86e8',
    summary:
      'Midbrain, pons and medulla oblongata connect the cerebrum to the spinal cord. Contains cranial nerve nuclei (III–XII), ascending and descending tracts, and the reticular formation.',
    functions: [
      'Vital autonomic control: breathing rhythm (pre-Bötzinger complex), heart rate, blood pressure',
      'Arousal and sleep–wake regulation (ascending reticular activating system)',
      'Source of diffuse neuromodulatory systems: dopamine (VTA, substantia nigra), serotonin (raphe), norepinephrine (locus coeruleus)',
      'Relay of all motor and sensory traffic between brain and body',
    ],
    connections: [
      { target: 'cerebellum', via: 'cerebellar peduncles', note: 'Massive pontocerebellar projection.' },
      { target: 'thalamus', note: 'Ascending sensory and arousal pathways.' },
      { target: 'frontal', via: 'corticospinal tract', note: 'Descending motor pathway passes through.' },
      { target: 'hypothalamus', note: 'Autonomic integration.' },
    ],
    clinical: 'Brainstem lesions can be rapidly fatal; "locked-in syndrome" follows ventral pontine damage. Brain death criteria centre on absent brainstem reflexes.',
    cellTypes: 'Cranial motor neurons (cholinergic), reticular neurons, and monoaminergic nuclei.',
    dive: { type: 'motor', label: 'Cranial motor neurons' },
  },
  {
    id: 'thalamus',
    name: 'Thalamus',
    layer: 'subcortical',
    group: 'Diencephalon',
    color: '#2dd4bf',
    summary:
      'Paired egg-shaped nuclear mass on either side of the third ventricle. Almost all sensory information (except smell) and much motor information passes through specific thalamic nuclei to the cortex.',
    functions: [
      'Sensory relay and gating: LGN (vision), MGN (hearing), VPL/VPM (body/face sensation)',
      'Motor relay: VA/VL nuclei receive basal-ganglia and cerebellar output',
      'Regulation of arousal and cortical rhythms; thalamocortical loops generate sleep spindles',
      'Higher-order nuclei (pulvinar, mediodorsal) coordinate cortico-cortical communication',
    ],
    connections: [
      { target: 'frontal', note: 'Every cortical area is reciprocally connected with the thalamus.' },
      { target: 'occipital', via: 'optic radiation', note: 'Visual relay from LGN.' },
      { target: 'basalGanglia', note: 'Receives output from globus pallidus internus.' },
      { target: 'cerebellum', note: 'Receives deep cerebellar nuclei output.' },
    ],
    clinical: 'Thalamic strokes can cause sensory loss and central post-stroke pain (Dejerine–Roussy syndrome). Thalamocortical dysrhythmia is implicated in absence seizures.',
    cellTypes: 'Glutamatergic thalamocortical relay neurons with T-type Ca²⁺ channels (burst vs tonic modes); GABAergic reticular nucleus shell.',
    dive: { type: 'interneuron', label: 'Thalamic reticular (GABAergic) & relay neurons' },
  },
  {
    id: 'hypothalamus',
    name: 'Hypothalamus',
    layer: 'subcortical',
    group: 'Diencephalon',
    color: '#f0a35a',
    summary:
      'Small (~4 g) region below the thalamus forming the walls and floor of the third ventricle. Connected to the pituitary gland via the infundibulum (stalk); includes the mammillary bodies.',
    functions: [
      'Homeostasis: body temperature, hunger and satiety, thirst and osmolarity',
      'Neuroendocrine control of the pituitary (e.g. CRH, TRH, GnRH; oxytocin and vasopressin)',
      'Circadian rhythms (suprachiasmatic nucleus — the master clock)',
      'Autonomic and motivated behaviours: stress response, sleep–wake (orexin neurons), sexual behaviour',
    ],
    connections: [
      { target: 'brainstem', note: 'Descending autonomic control.' },
      { target: 'amygdala', via: 'stria terminalis', note: 'Emotional modulation of autonomic output.' },
      { target: 'hippocampus', via: 'fornix', note: 'Input to the mammillary bodies.' },
      { target: 'thalamus', via: 'mammillothalamic tract', note: 'Papez circuit.' },
    ],
    clinical: 'Lesions disrupt temperature, appetite and sleep; loss of orexin neurons causes narcolepsy type 1. Mammillary body damage in thiamine deficiency (Wernicke–Korsakoff).',
    cellTypes: 'Diverse peptidergic neurosecretory cells (magnocellular & parvocellular), orexin, POMC/AgRP neurons.',
    dive: { type: 'interneuron', label: 'Local GABAergic neurons' },
  },
  {
    id: 'hippocampus',
    name: 'Hippocampus',
    layer: 'limbic',
    group: 'Limbic system',
    color: '#f472b6',
    summary:
      'Curved, seahorse-shaped structure in the medial temporal lobe, forming the floor of the temporal horn of the lateral ventricle. Subfields: dentate gyrus, CA3, CA1, subiculum.',
    functions: [
      'Formation of new declarative (episodic and semantic) memories and their consolidation',
      'Spatial navigation: "place cells" (O\'Keefe; Nobel Prize 2014 with the Mosers\' grid cells in entorhinal cortex)',
      'Context-dependent memory and pattern separation (dentate gyrus) / completion (CA3)',
      'Classic site of long-term potentiation (Bliss & Lømo 1973)',
    ],
    connections: [
      { target: 'temporal', via: 'entorhinal cortex (perforant path)', note: 'Main cortical input.' },
      { target: 'hypothalamus', via: 'fornix', note: 'Output to mammillary bodies.' },
      { target: 'amygdala', note: 'Emotional modulation of memory.' },
      { target: 'prefrontal', note: 'Memory-guided decisions; consolidation.' },
    ],
    clinical:
      'Bilateral removal (patient H.M., 1953) caused profound anterograde amnesia while sparing motor learning. Among the earliest regions affected in Alzheimer\'s disease; vulnerable to hypoxia.',
    cellTypes: 'CA1/CA3 pyramidal neurons, dentate granule cells (adult neurogenesis in humans is debated), diverse GABAergic interneurons.',
    dive: { type: 'pyramidal', label: 'CA1 pyramidal neurons' },
  },
  {
    id: 'amygdala',
    name: 'Amygdala',
    layer: 'limbic',
    group: 'Limbic system',
    color: '#e0508f',
    summary:
      'Almond-shaped group of nuclei (basolateral, central, medial) in the anterior medial temporal lobe, just in front of the hippocampus.',
    functions: [
      'Detection of threat and emotional salience; fear conditioning',
      'Attaching emotional value to stimuli and memories (enhances hippocampal consolidation)',
      'Triggers autonomic and endocrine stress responses via hypothalamus and brainstem',
      'Social perception (e.g. reading fearful faces)',
    ],
    connections: [
      { target: 'hypothalamus', via: 'stria terminalis', note: 'Stress / autonomic output.' },
      { target: 'prefrontal', note: 'Bidirectional regulation of emotion.' },
      { target: 'hippocampus', note: 'Emotional memory.' },
      { target: 'thalamus', note: 'Fast "low road" sensory input.' },
    ],
    clinical: 'Bilateral damage (e.g. Urbach–Wiethe disease, patient S.M.) markedly reduces fear experience. Hyperactivity is associated with anxiety disorders and PTSD.',
    cellTypes: 'Basolateral: cortex-like glutamatergic projection neurons; central nucleus: striatum-like GABAergic neurons.',
    dive: { type: 'interneuron', label: 'GABAergic neurons (central nucleus)' },
  },
  {
    id: 'basalGanglia',
    name: 'Basal ganglia',
    layer: 'subcortical',
    group: 'Basal ganglia',
    color: '#d0860a',
    summary:
      'Group of subcortical nuclei: striatum (caudate + putamen), globus pallidus (external/internal), subthalamic nucleus and substantia nigra. Shown here: caudate (C-shaped), putamen, globus pallidus and substantia nigra.',
    functions: [
      'Action selection: facilitating desired movements and suppressing competing ones',
      'Direct (D1, "go") and indirect (D2, "no-go") pathways balance motor output',
      'Reinforcement learning and habit formation; dopamine reward-prediction-error signals',
      'Parallel loops for motor, oculomotor, associative and limbic functions',
    ],
    connections: [
      { target: 'frontal', note: 'Receives glutamatergic input from nearly all of cortex.' },
      { target: 'thalamus', via: 'globus pallidus internus (GABA)', note: 'Output to VA/VL thalamus → cortex.' },
      { target: 'brainstem', via: 'nigrostriatal pathway', note: 'Dopaminergic input from substantia nigra pars compacta.' },
    ],
    clinical: "Parkinson's disease (loss of nigral dopamine neurons), Huntington's disease (striatal degeneration), Tourette syndrome and OCD involve basal-ganglia circuits.",
    cellTypes: 'Striatum: ~95 % GABAergic medium spiny neurons (D1 or D2 receptor-expressing) plus cholinergic and fast-spiking interneurons.',
    dive: { type: 'interneuron', label: 'Striatal GABAergic neurons' },
  },
  {
    id: 'corpusCallosum',
    name: 'Corpus callosum',
    layer: 'whiteMatter',
    group: 'White matter',
    color: '#c7d2e0',
    summary:
      'Largest white-matter commissure: ~200 million axons connecting homologous regions of the two hemispheres. Parts: rostrum, genu, body, splenium.',
    functions: [
      'Interhemispheric transfer of sensory, motor and cognitive information',
      'Genu: prefrontal fibres; body: motor/somatosensory; splenium: parietal, temporal and visual fibres',
      'Coordination of bimanual movement',
    ],
    connections: [
      { target: 'hemisphere-left', note: 'Connects to homologous areas…' },
      { target: 'hemisphere-right', note: '…of the opposite hemisphere.' },
    ],
    clinical: 'Surgical section (callosotomy) for epilepsy revealed "split-brain" phenomena (Sperry, Gazzaniga). Agenesis can be clinically subtle.',
    cellTypes: 'Myelinated axons of callosal projection neurons (mostly layer 2/3 pyramidal cells) and oligodendrocytes.',
    dive: { type: 'pyramidal', label: 'Callosal-projecting pyramidal neurons' },
  },
];

REGIONS.push(
  {
    id: 'ventricles',
    name: 'Ventricular system',
    layer: 'ventricles',
    group: 'Ventricles & CSF',
    color: '#4fc3f7',
    summary:
      'Interconnected cavities filled with cerebrospinal fluid (CSF): two C-shaped lateral ventricles (frontal, occipital and temporal horns), the midline third ventricle, the cerebral aqueduct, and the diamond-shaped fourth ventricle.',
    functions: [
      'CSF is produced mainly by the choroid plexus (~500 mL/day; ~150 mL present at a time)',
      'Buoyancy reduces the brain\'s effective weight from ~1400 g to ~25–50 g',
      'Clearance of metabolites (with the glymphatic system) and chemical signalling',
    ],
    connections: [
      { target: 'thalamus', note: 'Third ventricle lies between the two thalami.' },
      { target: 'basalGanglia', note: 'Caudate nucleus forms the lateral wall of each lateral ventricle.' },
      { target: 'brainstem', via: 'cerebral aqueduct', note: 'CSF flows to the fourth ventricle and subarachnoid space.' },
    ],
    clinical: 'Blockage of flow (e.g. aqueductal stenosis) causes hydrocephalus; ventricular enlargement accompanies brain atrophy.',
    cellTypes: 'Lined by ependymal cells; choroid plexus epithelium secretes CSF.',
  },
  {
    id: 'spinalCord',
    name: 'Spinal cord (upper cervical)',
    layer: 'hindbrain',
    group: 'Hindbrain',
    color: '#9db4d6',
    summary: 'Continuation of the medulla below the foramen magnum; carries ascending sensory and descending motor tracts and contains its own circuits.',
    functions: ['Reflex arcs (e.g. stretch reflex)', 'Central pattern generators for locomotion', 'Relay of sensory and motor traffic'],
    connections: [{ target: 'brainstem', note: 'Continuous with the medulla oblongata.' }],
    clinical: 'Injury causes loss of motor and sensory function below the level of the lesion.',
    cellTypes: 'Grey matter H with dorsal (sensory) and ventral (motor) horns; α motor neurons in the ventral horn.',
    dive: { type: 'motor', label: 'α motor neurons (ventral horn)' },
  },
  {
    id: 'cranialNerves',
    name: 'Cranial nerves',
    layer: 'nerves',
    group: 'Nerves',
    color: '#f5d76e',
    summary:
      'Twelve pairs of nerves arising directly from the brain. Shown: III–XII emerging from the brainstem (I = olfactory and II = optic are listed separately).',
    functions: [
      'III oculomotor · IV trochlear · VI abducens: eye movements',
      'V trigeminal: facial sensation, chewing · VII facial: expression, taste',
      'VIII vestibulocochlear: hearing and balance',
      'IX glossopharyngeal · X vagus: swallowing, voice, parasympathetic control of viscera',
      'XI accessory: neck/shoulder muscles · XII hypoglossal: tongue',
    ],
    connections: [{ target: 'brainstem', note: 'Nuclei of III–XII lie in the midbrain, pons and medulla.' }],
    clinical: 'Cranial nerve signs localise brainstem lesions (e.g. CN VII palsy in Bell\'s palsy; CN III palsy with a "down and out" eye).',
    cellTypes: 'Motor fibres from cranial motor nuclei; sensory fibres from cranial ganglia (e.g. trigeminal ganglion).',
    dive: { type: 'sensory', label: 'Ganglion sensory neurons' },
  },
  {
    id: 'opticSystem',
    name: 'Optic nerves, chiasm & tracts',
    layer: 'nerves',
    group: 'Nerves',
    color: '#ffffff',
    summary:
      'CN II carries retinal ganglion-cell axons. At the optic chiasm, fibres from the nasal half of each retina cross, so each optic tract carries the opposite visual field to the lateral geniculate nucleus (LGN) of the thalamus.',
    functions: ['Visual signal transmission (~1.2 million axons per optic nerve)', 'Partial decussation enables binocular vision'],
    connections: [
      { target: 'thalamus', via: 'lateral geniculate nucleus', note: 'Relay to the optic radiation and V1.' },
      { target: 'hypothalamus', note: 'Retinohypothalamic input to the suprachiasmatic nucleus (circadian clock).' },
    ],
    clinical: 'Pituitary tumours compress the chiasm → bitemporal hemianopia; optic neuritis is common in multiple sclerosis.',
    cellTypes: 'Myelinated axons of retinal ganglion cells (technically a CNS tract, myelinated by oligodendrocytes).',
  },
  {
    id: 'olfactory',
    name: 'Olfactory bulbs & tracts',
    layer: 'nerves',
    group: 'Nerves',
    color: '#c6f0a0',
    summary: 'CN I. Olfactory receptor axons pass through the cribriform plate to synapse in the olfactory bulbs on the orbital surface of the frontal lobes.',
    functions: ['Smell — the only sense that reaches cortex without a thalamic relay first', 'Glomeruli organise inputs by odorant receptor type'],
    connections: [
      { target: 'temporal', note: 'Piriform cortex, entorhinal cortex.' },
      { target: 'amygdala', note: 'Direct olfactory input links smell and emotion.' },
    ],
    clinical: 'Anosmia is an early sign in Parkinson\'s and Alzheimer\'s disease and after head injury.',
    cellTypes: 'Mitral and tufted cells, periglomerular and granule interneurons.',
  },
  {
    id: 'pituitary',
    name: 'Pituitary gland',
    layer: 'subcortical',
    group: 'Diencephalon',
    color: '#f0a35a',
    summary: 'The "master endocrine gland" hanging from the hypothalamus by the infundibulum, in the sella turcica.',
    functions: [
      'Anterior lobe: GH, prolactin, ACTH, TSH, FSH, LH (controlled by hypothalamic releasing hormones via portal blood)',
      'Posterior lobe: releases oxytocin and vasopressin made by hypothalamic neurons',
    ],
    connections: [{ target: 'hypothalamus', via: 'infundibulum', note: 'Neural and vascular control.' }],
    clinical: 'Adenomas cause hormone excess (e.g. acromegaly, Cushing\'s disease) or visual field loss.',
    cellTypes: 'Endocrine cells (anterior); axon terminals of magnocellular neurons and pituicytes (posterior).',
  },
  {
    id: 'pineal',
    name: 'Pineal gland',
    layer: 'subcortical',
    group: 'Diencephalon',
    color: '#d6a2e8',
    summary: 'Small midline endocrine gland of the epithalamus, behind the third ventricle.',
    functions: ['Secretes melatonin at night, under control of the suprachiasmatic nucleus'],
    connections: [{ target: 'hypothalamus', note: 'Multisynaptic pathway from the SCN via the sympathetic chain.' }],
    clinical: 'Often calcified in adults (a radiological midline marker); pineal tumours can cause Parinaud syndrome.',
    cellTypes: 'Pinealocytes.',
  },
  {
    id: 'redNucleus',
    name: 'Red nucleus',
    layer: 'subcortical',
    group: 'Midbrain nuclei',
    color: '#ef4444',
    summary: 'Paired midbrain nucleus (pinkish in fresh tissue because of iron) in the tegmentum.',
    functions: ['Motor coordination; relay between cerebellum and cortex/inferior olive', 'Rubrospinal tract (limb flexors) — less prominent in humans'],
    connections: [
      { target: 'cerebellum', via: 'superior cerebellar peduncle', note: 'Input from dentate/interposed nuclei.' },
      { target: 'thalamus', note: 'Cerebello-thalamic fibres pass through it.' },
    ],
    clinical: 'Lesions may cause tremor (e.g. Holmes tremor) and contralateral ataxia.',
    cellTypes: 'Magnocellular and parvocellular projection neurons.',
  },
  {
    id: 'subthalamic',
    name: 'Subthalamic nucleus',
    layer: 'subcortical',
    group: 'Basal ganglia',
    color: '#f59e0b',
    summary: 'Small lens-shaped glutamatergic nucleus of the basal-ganglia indirect pathway, below the thalamus.',
    functions: ['Excites globus pallidus internus → brakes movement', 'Hyperdirect pathway for rapid stopping of actions'],
    connections: [
      { target: 'basalGanglia', note: 'Reciprocal with globus pallidus externus; excites GPi and substantia nigra reticulata.' },
      { target: 'frontal', note: 'Hyperdirect input from motor and prefrontal cortex.' },
    ],
    clinical: 'Main target of deep brain stimulation in Parkinson\'s disease; lesions cause hemiballismus.',
    cellTypes: 'Glutamatergic projection neurons firing autonomously at ~10–20 Hz.',
  },
  {
    id: 'arteries',
    name: 'Cerebral arteries',
    layer: 'vasculature',
    group: 'Blood supply',
    color: '#e5484d',
    summary:
      'Internal carotid and vertebral arteries join at the base in the circle of Willis; the anterior (ACA), middle (MCA) and posterior (PCA) cerebral arteries supply the hemispheres. The MCA runs through the Sylvian fissure and fans over the lateral surface.',
    functions: ['Brain = ~2 % of body mass but ~15–20 % of cardiac output', 'Autoregulation keeps flow constant over a wide blood-pressure range', 'Neurovascular coupling increases flow to active regions (basis of fMRI BOLD)'],
    connections: [
      { target: 'frontal', note: 'ACA: medial frontal/parietal (leg area); MCA: lateral convexity (face, arm, language).' },
      { target: 'occipital', note: 'PCA: occipital lobe and inferior temporal lobe.' },
      { target: 'brainstem', note: 'Basilar and vertebral branches supply brainstem and cerebellum.' },
    ],
    clinical: 'MCA strokes cause contralateral face/arm weakness and (left) aphasia; ACA strokes affect the leg; PCA strokes cause hemianopia.',
    cellTypes: 'Endothelium, smooth muscle, pericytes; the blood–brain barrier is formed by endothelial tight junctions.',
  },
  {
    id: 'veins',
    name: 'Venous sinuses & cortical veins',
    layer: 'vasculature',
    group: 'Blood supply',
    color: '#4a6fe0',
    summary: 'Superficial cortical veins drain upward into the superior sagittal sinus; deep veins join the great cerebral vein → straight sinus; transverse and sigmoid sinuses drain to the internal jugular veins.',
    functions: ['Venous drainage of the brain', 'Arachnoid granulations in the sinuses return CSF to the blood'],
    connections: [{ target: 'ventricles', note: 'CSF is reabsorbed into the venous sinuses.' }],
    clinical: 'Cerebral venous sinus thrombosis causes headache, seizures and raised intracranial pressure.',
    cellTypes: 'Dural sinuses are channels between layers of dura mater, lined by endothelium.',
  },
);

export const regionById = (id: string | null | undefined) => REGIONS.find((r) => r.id === id) ?? null;

/** ids highlighted when `id` is selected (itself + includes) */
export function highlightSet(id: string | null): Set<string> {
  const s = new Set<string>();
  if (!id) return s;
  s.add(id);
  for (const c of regionById(id)?.includes ?? []) s.add(c);
  return s;
}

export const LAYER_LABELS: Record<keyof BrainLayers, string> = {
  cortex: 'Cerebral cortex',
  subcortical: 'Diencephalon & basal ganglia',
  limbic: 'Limbic structures',
  whiteMatter: 'White matter',
  ventricles: 'Ventricles (CSF)',
  hindbrain: 'Cerebellum, brainstem & spinal cord',
  nerves: 'Cranial nerves, optic & olfactory',
  vasculature: 'Arteries & venous sinuses',
  pathways: 'Fibre pathways (animated)',
  labels: 'Labels',
};
