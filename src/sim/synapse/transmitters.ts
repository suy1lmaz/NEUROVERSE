/**
 * Kinetic parameter sets for neurotransmitter systems.
 *
 * MODEL STATUS: simplified kinetic models.
 *  - Ionotropic receptors: two-state binding scheme (Destexhe, Mainen & Sejnowski 1994,
 *    Neural Comput 6:14). AMPA / NMDA / GABA_A / GABA_B constants follow that work.
 *  - Monoamine & muscarinic GPCRs: Destexhe-style cascade (receptor → G-protein →
 *    effector). Their constants are ILLUSTRATIVE: they reproduce the qualitative time course
 *    (hundreds of ms – seconds) and high affinity, but are not fitted to a specific dataset.
 *  - Clearance: two well-mixed compartments — synaptic cleft and the surrounding
 *    extrasynaptic space. Transmitter escapes the cleft by diffusion, is taken up by
 *    Michaelis–Menten transporters, and (for ACh) hydrolysed by enzymes. Monoamine GPCRs
 *    sense the extrasynaptic concentration (volume transmission).
 */

export type ReceptorKind = 'ionotropic' | 'gpcr-girk' | 'gpcr-messenger';

export interface ReceptorParams {
  id: string;
  name: string;
  kind: ReceptorKind;
  effect: 'excitatory' | 'inhibitory' | 'modulatory';
  /** which compartment's concentration the receptor senses */
  site: 'synaptic' | 'extrasynaptic';
  /** ionotropic: binding rate (1/(mM·ms)) and unbinding (1/ms) */
  alpha?: number;
  beta?: number;
  /** GPCR cascade constants */
  K1?: number; // 1/(mM·ms)
  K2?: number; // 1/ms
  K3?: number; // 1/ms
  K4?: number; // 1/ms
  Kd?: number;
  nHill?: number;
  gmax: number; // nS (0 for second-messenger receptors)
  Erev: number; // mV
  mgBlock?: boolean;
  /** signalling description shown in the UI */
  mechanism: string;
  status: 'published-kinetics' | 'illustrative-kinetics';
}

export interface TransmitterParams {
  id: string;
  name: string;
  short: string;
  color: string;
  /** cleft concentration step per vesicle, mM */
  quantum: number;
  /** cleft ↔ extrasynaptic exchange, 1/ms */
  kDiff: number;
  /** cleft volume / extrasynaptic volume */
  volumeRatio: number;
  /** loss from the extrasynaptic compartment by diffusion out of the region, 1/ms */
  kLoss: number;
  /** transporter uptake (Michaelis–Menten) */
  uptakeVmax: number; // mM/ms
  uptakeKm: number; // mM
  transporter: string;
  /** enzymatic degradation, 1/ms */
  kEnzyme: number;
  enzyme: string;
  receptors: ReceptorParams[];
  defaultReceptors: string[];
}

const GIRK_EREV = -95; // K⁺ reversal for GIRK-mediated currents, mV

const monoGirk = (id: string, name: string, mechanism: string): ReceptorParams => ({
  id,
  name,
  kind: 'gpcr-girk',
  effect: 'inhibitory',
  site: 'extrasynaptic',
  K1: 6,
  K2: 0.002,
  K3: 0.08,
  K4: 0.01,
  Kd: 40,
  nHill: 4,
  gmax: 2.0,
  Erev: GIRK_EREV,
  mechanism,
  status: 'illustrative-kinetics',
});

const monoMessenger = (id: string, name: string, mechanism: string): ReceptorParams => ({
  id,
  name,
  kind: 'gpcr-messenger',
  effect: 'modulatory',
  site: 'extrasynaptic',
  K1: 6,
  K2: 0.002,
  K3: 0.05,
  K4: 0.004,
  Kd: 10,
  nHill: 2,
  gmax: 0,
  Erev: 0,
  mechanism,
  status: 'illustrative-kinetics',
});

export const TRANSMITTERS: TransmitterParams[] = [
  {
    id: 'glutamate',
    name: 'Glutamate',
    short: 'Glu',
    color: '#38e1c8',
    quantum: 1.0,
    kDiff: 1 / 1.2,
    volumeRatio: 0.01,
    kLoss: 0.01,
    uptakeVmax: 0.02,
    uptakeKm: 0.02,
    transporter: 'EAAT1–5 (mostly astrocytic EAAT1/GLAST and EAAT2/GLT-1)',
    kEnzyme: 0,
    enzyme: 'None in the cleft — recycled through the astrocytic glutamate–glutamine cycle',
    defaultReceptors: ['ampa', 'nmda'],
    receptors: [
      {
        id: 'ampa',
        name: 'AMPA receptor',
        kind: 'ionotropic',
        effect: 'excitatory',
        site: 'synaptic',
        alpha: 1.1,
        beta: 0.19,
        gmax: 1.0,
        Erev: 0,
        mechanism: 'Ligand-gated cation channel (Na⁺ in, K⁺ out). Fast EPSC, decay ≈ 5 ms.',
        status: 'published-kinetics',
      },
      {
        id: 'nmda',
        name: 'NMDA receptor',
        kind: 'ionotropic',
        effect: 'excitatory',
        site: 'synaptic',
        alpha: 0.072,
        beta: 0.0066,
        gmax: 0.5,
        Erev: 0,
        mgBlock: true,
        mechanism:
          'Na⁺/K⁺/Ca²⁺ channel with voltage-dependent Mg²⁺ block (Jahr & Stevens 1990). Needs glutamate AND depolarisation — a coincidence detector central to LTP.',
        status: 'published-kinetics',
      },
    ],
  },
  {
    id: 'gaba',
    name: 'GABA',
    short: 'GABA',
    color: '#a78bfa',
    quantum: 1.0,
    kDiff: 1 / 1.5,
    volumeRatio: 0.01,
    kLoss: 0.01,
    uptakeVmax: 0.01,
    uptakeKm: 0.01,
    transporter: 'GAT-1 (neuronal) and GAT-3 (astrocytic) — GAT-1 is the target of tiagabine',
    kEnzyme: 0,
    enzyme: 'GABA transaminase (GABA-T), intracellular after uptake',
    defaultReceptors: ['gabaa'],
    receptors: [
      {
        id: 'gabaa',
        name: 'GABA-A receptor',
        kind: 'ionotropic',
        effect: 'inhibitory',
        site: 'synaptic',
        alpha: 5,
        beta: 0.18,
        gmax: 1.5,
        Erev: -75,
        mechanism:
          'Ligand-gated Cl⁻ channel. Fast IPSC; E_Cl ≈ −75 mV in mature neurons, so near rest it acts largely by shunting.',
        status: 'published-kinetics',
      },
      {
        id: 'gabab',
        name: 'GABA-B receptor',
        kind: 'gpcr-girk',
        effect: 'inhibitory',
        site: 'synaptic',
        K1: 0.09,
        K2: 0.0012,
        K3: 0.18,
        K4: 0.034,
        Kd: 100,
        nHill: 4,
        gmax: 3.0,
        Erev: GIRK_EREV,
        mechanism:
          'Gi/o-coupled GPCR; Gβγ opens GIRK K⁺ channels. Slow IPSP that needs repetitive release (cooperative G-protein binding; Destexhe & Sejnowski 1995).',
        status: 'published-kinetics',
      },
    ],
  },
  {
    id: 'acetylcholine',
    name: 'Acetylcholine',
    short: 'ACh',
    color: '#facc15',
    quantum: 1.0,
    kDiff: 1 / 2,
    volumeRatio: 0.01,
    kLoss: 0.01,
    uptakeVmax: 0,
    uptakeKm: 1,
    transporter: 'None for ACh itself — choline is recaptured by CHT1 after hydrolysis',
    kEnzyme: 5,
    enzyme: 'Acetylcholinesterase (AChE) in the cleft — one of the fastest enzymes known',
    defaultReceptors: ['nachr'],
    receptors: [
      {
        id: 'nachr',
        name: 'Nicotinic AChR',
        kind: 'ionotropic',
        effect: 'excitatory',
        site: 'synaptic',
        alpha: 1.0,
        beta: 0.5,
        gmax: 1.2,
        Erev: 0,
        mechanism: 'Pentameric ligand-gated cation channel; fast excitation at the NMJ and autonomic ganglia.',
        status: 'illustrative-kinetics',
      },
      {
        id: 'm2',
        name: 'Muscarinic M2',
        kind: 'gpcr-girk',
        effect: 'inhibitory',
        site: 'synaptic',
        K1: 0.5,
        K2: 0.002,
        K3: 0.1,
        K4: 0.02,
        Kd: 30,
        nHill: 4,
        gmax: 2.0,
        Erev: GIRK_EREV,
        mechanism: 'Gi/o-coupled; opens GIRK channels (classically slows the heart via vagal ACh).',
        status: 'illustrative-kinetics',
      },
    ],
  },
  {
    id: 'dopamine',
    name: 'Dopamine',
    short: 'DA',
    color: '#fb7185',
    quantum: 0.1,
    kDiff: 1 / 2,
    volumeRatio: 0.01,
    kLoss: 0.002,
    uptakeVmax: 4e-6,
    uptakeKm: 2e-4,
    transporter: 'DAT (SLC6A3) — Km ≈ 0.2 µM, Vmax ≈ 4 µM/s in striatum; blocked by cocaine',
    kEnzyme: 0.0005,
    enzyme: 'COMT (extracellular, slow); MAO-B acts intracellularly after uptake',
    defaultReceptors: ['d1', 'd2'],
    receptors: [
      monoMessenger(
        'd1',
        'D1-like (D1/D5)',
        'Gs/olf-coupled → adenylyl cyclase → ↑cAMP → PKA → DARPP-32. Modulates other channels; carries no ion current itself.',
      ),
      monoGirk('d2', 'D2-like (D2/D3/D4)', 'Gi/o-coupled → ↓cAMP and GIRK K⁺ activation (well documented for D2 autoreceptors).'),
    ],
  },
  {
    id: 'serotonin',
    name: 'Serotonin',
    short: '5-HT',
    color: '#60a5fa',
    quantum: 0.1,
    kDiff: 1 / 2,
    volumeRatio: 0.01,
    kLoss: 0.002,
    uptakeVmax: 3e-6,
    uptakeKm: 2e-4,
    transporter: 'SERT (SLC6A4) — the target of SSRIs',
    kEnzyme: 0,
    enzyme: 'MAO-A, intracellular after uptake',
    defaultReceptors: ['5ht1a', '5ht3'],
    receptors: [
      monoGirk('5ht1a', '5-HT1A', 'Gi/o-coupled → GIRK K⁺ current; slow inhibition (e.g. raphe somatodendritic autoreceptors).'),
      {
        id: '5ht3',
        name: '5-HT3',
        kind: 'ionotropic',
        effect: 'excitatory',
        site: 'extrasynaptic',
        alpha: 200,
        beta: 0.1,
        gmax: 1.0,
        Erev: 0,
        mechanism: 'The only ionotropic serotonin receptor: a ligand-gated cation channel.',
        status: 'illustrative-kinetics',
      },
      monoMessenger('5ht2a', '5-HT2A', 'Gq-coupled → PLC → IP₃/DAG → Ca²⁺ release and PKC. Generally increases excitability.'),
    ],
  },
  {
    id: 'norepinephrine',
    name: 'Norepinephrine',
    short: 'NE',
    color: '#f59e0b',
    quantum: 0.1,
    kDiff: 1 / 2,
    volumeRatio: 0.01,
    kLoss: 0.002,
    uptakeVmax: 3e-6,
    uptakeKm: 4e-4,
    transporter: 'NET (SLC6A2) — blocked by e.g. desipramine, reboxetine',
    kEnzyme: 0.0005,
    enzyme: 'COMT (extracellular, slow); MAO-A intracellular',
    defaultReceptors: ['b1', 'a2'],
    receptors: [
      monoMessenger('b1', 'β1-adrenergic', 'Gs-coupled → ↑cAMP/PKA; e.g. suppresses the slow AHP and raises excitability.'),
      monoGirk('a2', 'α2-adrenergic', 'Gi/o-coupled → GIRK activation, ↓cAMP; classic presynaptic autoreceptor.'),
      monoMessenger('a1', 'α1-adrenergic', 'Gq-coupled → PLC → IP₃/DAG.'),
    ],
  },
];

export const getTransmitter = (id: string) => TRANSMITTERS.find((t) => t.id === id) ?? TRANSMITTERS[0];
