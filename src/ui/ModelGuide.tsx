import { CloseIcon, ModelStatus, Panel, STATUS_INFO, StatusBadge } from './controls';

interface Row {
  feature: string;
  status: ModelStatus;
  model: string;
  limits: string;
}

const ROWS: Row[] = [
  {
    feature: 'Brain anatomy descriptions',
    status: 'established',
    model: 'Textbook neuroanatomy: functions, connections, cell types, clinical correlates.',
    limits: 'Summaries; functions are distributed across networks, not localised to single regions.',
  },
  {
    feature: '3D brain geometry',
    status: 'illustrative',
    model: 'Signed-distance hemispheres meshed with Surface Nets; major sulci and deep nuclei placed from approximate MNI-152 landmarks.',
    limits: 'Not a scan of a real brain. Tertiary gyri are procedurally generated. Substitute atlas meshes (e.g. FreeSurfer fsaverage) for quantitative work.',
  },
  {
    feature: 'Ventricles, cranial nerves, vessels, small nuclei',
    status: 'illustrative',
    model: 'Ventricular system, CN I–XII, optic chiasm/tracts, pituitary, pineal, red & subthalamic nuclei, spinal cord, circle of Willis with ACA/MCA/PCA, venous sinuses. MCA branches and cortical veins are projected onto the cortical surface.',
    limits: 'Shapes and routes are schematic; vessel branching is not patient anatomy.',
  },
  {
    feature: 'Functional cortical map',
    status: 'established',
    model: '21 areas (M1, S1, PMC, SMA, FEF, DLPFC, OFC, Broca, A1, Wernicke, V1, V2, MT, FFA, angular, supramarginal, SPL, precuneus, cingulate, entorhinal, temporal pole) with Brodmann numbers and functions.',
    limits: 'Area functions are established; the drawn borders are approximations from sulcal landmarks — real areal borders vary between individuals.',
  },
  {
    feature: 'Cortical tissue block',
    status: 'illustrative',
    model: 'Six-layered neocortex block (~0.7 × 0.7 × 1.6 mm) with layer-specific pyramidal, stellate and basket cells, astrocytes with vascular endfeet, oligodendrocytes with myelin internodes, microglia, penetrating arterioles, capillaries, red blood cells and white matter.',
    limits: 'Cell density is far below real cortex (~50 000–100 000 neurons/mm³) so the block stays legible; morphologies are generated.',
  },
  {
    feature: 'Synapse ultrastructure',
    status: 'illustrative',
    model: 'Lipid bilayers, mitochondria with cristae, synapsin-tethered vesicle pool, active-zone dense projections, Ca²⁺-channel tetramers, SNARE complexes, fusion pores, clathrin/dynamin endocytosis, receptor tetramers/pentamers, 7-TM GPCRs with G-proteins, 12-TM transporters, PSD scaffold with CaMKII, neurexin–neuroligin adhesion, astrocytic sheath.',
    limits: 'Driven by the synapse model where possible (docking, fusion, refilling, receptor opening, G-protein activation, clearance fluxes). Protein shapes are schematic; endocytosis is shown faster than real (~10–20 s).',
  },
  {
    feature: 'Network 3D column',
    status: 'illustrative',
    model:
      '160 network neurons drawn with morphologies in a column layout; lines are real synapses from the network connectivity; pulses arrive (with a flash at the postsynaptic site) exactly one synaptic delay after each computed spike. Cell brightness follows each neuron\'s V/θ. Orange particles on the input fibres are spawned at a rate ∝ C_E·ν_ext (1 particle per 100 external spikes).',
    limits: 'The Brunel model has no spatial geometry or layers — the column arrangement, layer labels and input fibres are for visualisation only.',
  },
  {
    feature: 'Network cortical sheet',
    status: 'mathematical',
    model:
      'All 5 000 neurons: colour = V/θ, flash = spike. The spike-history cloud plots every spike of the last 80 ms above its neuron (height = time since the spike), i.e. a 3D raster. The rate field below is computed from those spikes (exponential 3-ms kernel, 3×3-cell smoothing). Synapse lines carry pulses timed by the delay D.',
    limits: 'Sheet positions are a layout only for the random (Brunel) topology; with distance-dependent connectivity they define connection probability. Line sample is a random 1 600 of 2.5 M synapses.',
  },
  {
    feature: 'Network population state',
    status: 'mathematical',
    model:
      'Waterfall of the membrane-potential distribution P(V, t) across all non-refractory neurons (2-ms rows, 180 ms). Red curve: stationary density of the diffusion approximation (Brunel 2000, eq. 11) with μ, σ computed from the measured rates. Trajectory: delay embedding (ν_E(t), ν_E(t − 2 ms), ⟨V⟩_E).',
    limits:
      'The diffusion theory assumes an asynchronous stationary state and small, numerous inputs; it fits the AI preset (shape r ≈ 0.98 in tests) but fails in synchronous regimes — by design, as a teaching contrast.',
  },
  {
    feature: 'Fibre pathways',
    status: 'illustrative',
    model: 'Schematic trajectories of corticospinal, arcuate, optic radiation, fornix and nigrostriatal tracts.',
    limits: 'Pulses show direction only; not tractography and not conduction timing.',
  },
  {
    feature: 'Neuron morphologies',
    status: 'simplified',
    model: 'Stochastic branching generators per cell class; daughter radii follow Rall\'s 3/2 power rule; class-specific layouts (planar Purkinje tree, pseudounipolar DRG, etc.).',
    limits: 'Not reconstructions (e.g. NeuroMorpho.org). Nodes of Ranvier and spines are enlarged for visibility; long axons are truncated or compressed.',
  },
  {
    feature: 'Neuron electrophysiology (compartmental model)',
    status: 'mathematical',
    model:
      'The displayed morphology is cut into compartments (~90–850 per cell; 0.5–1.5 segments, 1-µm nodes of Ranvier) and solved as a branched cable with the Hines method (backward Euler, dt 0.025 ms, R_a 150 Ω·cm). Soma, hillock and axon carry Hodgkin–Huxley Na⁺/K⁺ channels; the AIS has 3× and nodes 10× the Na⁺ density; myelinated internodes have low capacitance and leak. Synapses are dual-exponential conductances (τ 0.3/3 ms; E 0 or −75 mV). Threshold is found by bisection on the live model.',
    limits:
      'Squid-axon HH kinetics at 18.5 °C, not mammalian channel sets; dendrites are passive (no dendritic spikes, Ca²⁺ or NMDA), spines are treated as extra membrane area. Diameters are scaled 0.4× and internodes are short, so conduction velocities (~0.2–4 m/s) are lower than in real myelinated axons. The morphology itself is generated (see above).',
  },
  {
    feature: 'Neuron 3D voltage colouring',
    status: 'mathematical',
    model: 'Every vertex of the soma, dendrite, axon, spine and bouton meshes is bound to its nearest compartment; colour is that compartment\'s computed V each frame (blue −85, teal −65, cyan −45, pale −10, warm +35 mV).',
    limits: 'Nodes of Ranvier and spines are drawn enlarged; colour is the model voltage, not a voltage-sensitive-dye image.',
  },
  {
    feature: 'Neuron lab glass look',
    status: 'illustrative',
    model:
      'The default "Glass" look draws the same simulated cell as translucent membrane with a glowing nucleus. Its warm light is not decorative: each vertex brightens with its compartment\'s computed voltage (from about −55 mV up to +15 mV), so a spike is seen starting near the soma and travelling along the axon. "Simple" switches back to the solid anatomy colours.',
    limits: 'Translucency, colours, the red nucleus and the background are a rendering style, not how a neuron looks under a microscope.',
  },
  {
    feature: 'Brain atlas tissue fly-in',
    status: 'illustrative',
    model:
      'Scrolling into the cortex stops the camera ~0.7 units above a signed-distance hull of the brain, then flies an arc through the surface into a field of ~20 neurons of the region\'s main type. The cells fire from a leaky integrate-and-fire network (4 nearest-neighbour synapses each, Poisson drive, distance-dependent delays); each spike sends a light pulse from the soma along the processes.',
    limits:
      'Shapes are schematic and far sparser than real tissue (cortex holds ~50 000 neurons per mm³, packed with glia and vessels). Translucent membranes, glowing nuclei and the coloured background are a rendering style, not microscopy. Network timing is slowed roughly 200× so pulses can be followed by eye.',
  },
  {
    feature: 'Follow the spike',
    status: 'mathematical',
    model:
      'The camera tracks the furthest compartment on the soma-to-terminal path that has crossed spike threshold since the stimulus, in the same compartmental model that drives the traces. The speed in the caption is path length divided by the time between threshold crossings.',
    limits: 'Playback is slowed to a quarter of the normal rate while following. The front is located per compartment, so its position jumps in steps of one compartment (tens of µm).',
  },
  {
    feature: 'Neuron "What if" experiments',
    status: 'simplified',
    model:
      'Local anaesthetic and pufferfish toxin (tetrodotoxin) remove 70 % and 95 % of the sodium conductance everywhere. Demyelination gives internodes the capacitance and leak of bare membrane. Cooling to 8 °C slows all gating by the Q10 = 3 factor. The new threshold is recomputed with the same search used for the healthy cell.',
    limits: 'Real drugs act with dose, time course and use-dependence that are not modelled; real demyelination is patchy and also changes channel distribution at the nodes.',
  },
  {
    feature: 'Network "What if" experiments',
    status: 'simplified',
    model: 'Blocking inhibition sets the relative inhibitory strength g to 2, which lets excitation win and the network falls into seizure-like synchronous bursts. Boosting it sets g to 7.5, a crude stand-in for a GABA-A enhancer such as a benzodiazepine.',
    limits: 'A single parameter of the Brunel network, not a pharmacological model; real seizures and drugs involve many cell types, receptor subunits and slow processes.',
  },
  {
    feature: 'Glass look in the Synapse and Network labs',
    status: 'illustrative',
    model: 'The same translucent style as the Neuron lab. In the synapse, the warm light on the pre- and postsynaptic membranes follows their computed voltages and each vesicle fusion event shows a short flash; in the network, cells brighten when they fire.',
    limits: 'A rendering style; electron micrographs of synapses are greyscale and far more crowded.',
  },
  {
    feature: 'Spike sounds',
    status: 'illustrative',
    model:
      'Each modelled spike plays a short click, the way electrophysiologists listen to recordings through a speaker. In the Network lab the selected cell plays every spike and about 1 in 23 other cells play theirs; in the Synapse lab, presynaptic spikes and vesicle releases have different pitches.',
    limits: 'Capped at 45 clicks per second, so busy networks are thinned out; the pitch and loudness are chosen for listening, not measured.',
  },
  {
    feature: 'Guided tour',
    status: 'illustrative',
    model: 'A nine-step walk from the whole brain to single spikes. Each step opens a lab and runs one of its own controls (dive, fire, follow, spike train, column view), so everything shown is the live model.',
    limits: 'The narration simplifies; each lab’s own panels and this guide give the details.',
  },
  {
    feature: 'Action potential & propagation',
    status: 'mathematical',
    model: 'Hodgkin–Huxley (1952) squid-axon kinetics with a multicompartment cable; backward-Euler (Thomas algorithm) voltage solve, exponential-Euler gating. Q10 = 3 temperature scaling.',
    limits:
      'Squid kinetics (Na⁺, K⁺, leak only). Reproduces HH\'s 18.8 m/s → model gives ≈18.5 m/s. Mammalian channel diversity (Nav1.x, Kv subtypes, Ca²⁺ channels) is not modelled.',
  },
  {
    feature: 'Myelinated / thin-fibre presets',
    status: 'simplified',
    model: 'HH kinetics on mammalian-scale geometry; myelinated: HH nodes (10× density) + passive low-capacitance internodes.',
    limits: 'Qualitative saltatory conduction; velocity (~28 m/s for 10 µm) is lower than real (~60 m/s) because node kinetics are not mammalian.',
  },
  {
    feature: 'Threshold & refractory probe',
    status: 'mathematical',
    model: 'Threshold is measured by bisection on cloned model state — a numerical experiment on the HH model, not an assumed constant.',
    limits: 'Threshold depends on pulse width, geometry and state, as in real axons.',
  },
  {
    feature: 'Axon 3D view: model-driven layers',
    status: 'mathematical',
    model:
      'Computed every frame from the cable: membrane colour (V, interpolated between compartments); local-circuit arrows = axial current G_ax·(V_i − V_i+1); ± charge density ∝ C_m·|V|; V(x, t) space–time surface. Ion flux is emitted only through channels currently drawn open, at a rate ∝ I_Na or I_K.',
    limits:
      'Each drawn channel re-samples its state from its compartment\'s probabilities (Na⁺: open m³h, inactivated 1−h; K⁺: open n⁴); this is a picture of the deterministic HH probabilities, not a stochastic channel simulation. The extracellular return path is drawn schematically (the model assumes an ideal ground).',
  },
  {
    feature: 'Axon 3D view: structure',
    status: 'illustrative',
    model: 'Nav (4 domains + inactivation particle), Kv tetramer with T1 domain, Na⁺/K⁺-ATPase, bilayer, myelin lamellae with paranodal loops, Schwann-cell nuclei, microtubules, neurofilaments, mitochondria and vesicle transport.',
    limits:
      'Shapes, positions and counts are schematic, and proteins are drawn enormously enlarged (a channel is ≈ 10 nm across). Nodes are drawn ~300× wider than 1 µm. Ion clouds use squid [Na⁺]/[K⁺] ratios only. The pump is not part of the HH model (concentrations are fixed); real mammalian nodes also place Kv1 channels under the juxtaparanodal myelin.',
  },
  {
    feature: 'Synapse: release machinery',
    status: 'simplified',
    model: 'Presynaptic HH spike → P/Q-like Ca²⁺ channels → nanodomain Ca²⁺ → 4th-power Ca²⁺ cooperativity (Dodge–Rahamimoff) → stochastic vesicle release from a finite pool with recovery.',
    limits: 'Single bouton; no explicit Ca²⁺ buffers, SNARE kinetics or vesicle pools beyond the RRP. Parameters chosen to give p_release ≈ 0.35 at 2 mM [Ca²⁺]o.',
  },
  {
    feature: 'Synapse: receptors & clearance',
    status: 'simplified',
    model: 'Destexhe et al. (1994) kinetic schemes for AMPA, NMDA (Mg²⁺ block), GABA-A, GABA-B; Michaelis–Menten transporters; enzymatic hydrolysis; cleft + extrasynaptic compartments.',
    limits: 'Monoamine and muscarinic GPCR constants are illustrative. Second-messenger receptors (D1, 5-HT2A, β1, α1) report a normalised signalling level, not a current.',
  },
  {
    feature: 'Synapse 3D particles',
    status: 'illustrative',
    model: 'Particle counts are driven by the model (released, diffused, taken up, degraded fluxes).',
    limits: 'Positions and motion are schematic; molecule counts are scaled down.',
  },
  {
    feature: 'Synapse 3D: model-driven overlays',
    status: 'simplified',
    model:
      'Bouton/axon colour = V_pre; spine/dendrite colour = V_post. Ca²⁺ nanodomain glow ∝ [Ca²⁺] at release sites, bouton haze ∝ residual Ca²⁺. Ion dots leave each receptor type at a rate ∝ |I| (1 dot ≈ 4 fC ≈ 25 000 monovalent ions); species and direction follow the sign of I and E_rev (cation influx, Cl⁻ in/out, GIRK K⁺ efflux; ~12 % of NMDA dots drawn as Ca²⁺). Fraction of NMDA pores plugged by Mg²⁺ = 1 − 1/(1 + e^(−0.062V)·[Mg²⁺]/3.57). Second-messenger dots ∝ GPCR activation. Cleft and extrasynaptic glow ∝ log concentration.',
    limits:
      'Compartments are well mixed in the model, so the cleft glow is uniform (no spatial gradient). The NMDA Ca²⁺ fraction and the ion paths are illustrative; dot positions are schematic.',
  },
  {
    feature: 'Network dynamics',
    status: 'mathematical',
    model: 'Brunel (2000) sparse E/I leaky integrate-and-fire network (N_E = 4000, N_I = 1000, ε = 0.1, delays 1.5 ms, Poisson external drive).',
    limits:
      'Scaled down from the paper (J·C_E preserved). Point neurons with delta synapses. Reproduces SR / AI / SI regimes (SI-fast ≈ 180 Hz). The spatial topology option is an extension.',
  },
  {
    feature: 'Synchrony & irregularity metrics',
    status: 'mathematical',
    model: 'Golomb–Hansel χ from membrane potentials; ISI coefficient of variation; Welch PSD of population rate.',
    limits: 'Estimated on finite windows and subsamples.',
  },
  {
    feature: 'EEG-band rhythms',
    status: 'mathematical',
    model: 'Jansen–Rit (1995) neural mass model of a cortical column; output = mean pyramidal PSP; Welch PSD band powers.',
    limits: 'An EEG-inspired proxy: no head volume conduction or electrode forward model. Band presets change time constants to illustrate frequency dependence.',
  },
  {
    feature: 'Synchronisation',
    status: 'mathematical',
    model: 'Kuramoto (1975) coupled phase oscillators with analytic critical coupling K_c.',
    limits: 'Abstract oscillators: not tied to a specific biological circuit.',
  },
  {
    feature: 'LTP / LTD plasticity',
    status: 'mathematical',
    model: 'Graupner & Brunel (2012) calcium-based bistable synapse model with noise; pairing / frequency protocols and STDP curve.',
    limits: 'Calcium is a phenomenological sum of exponentials (no NMDA/VGCC biophysics). Canonical parameter set from the paper.',
  },
  {
    feature: 'Cortical column 3D view',
    status: 'mathematical',
    model:
      'Driven by the Jansen–Rit state each frame: population brightness = S(v) of pyramidal, excitatory and inhibitory populations; thalamic fibre traffic ∝ input p(t); apical current and dipole arrow ∝ the EEG proxy about its running mean; spectrogram = Welch PSD of the most recent 1024 trace samples, recomputed every 0.25 s.',
    limits:
      'Neuron morphology, cell counts, layer thicknesses, skull/scalp and electrode are illustrative. Individual sparks are Poisson samples at the model rate, not simulated neurons. No volume-conduction forward model.',
  },
  {
    feature: 'Coupled sheet of columns',
    status: 'simplified',
    model:
      '12×12 Jansen–Rit columns; each receives its own noise plus K·(mean neighbour pyramidal rate − e0). Clicking delivers a Gaussian input pulse. The sheet surface colour and height follow each column\'s EEG proxy (bilinear interpolation).',
    limits:
      'Nearest-neighbour coupling without conduction delays or long-range connections; the folded surface is decorative. Moderate K (~20) raises neighbour coherence (corr ≈ 0.1 → 0.4 in tests); very strong K pushes columns out of the alpha regime and coherence falls again.',
  },
  {
    feature: 'Kuramoto 3D view',
    status: 'mathematical',
    model:
      'Phase cylinder: angle = θ − 2π f₀ t (co-rotating frame), height = natural-frequency offset; white arrow = order parameter R·e^(iψ). Firefly cluster flashes each time an oscillator\'s phase wraps.',
    limits: 'The firefly arrangement and halo are illustrative; the oscillators have no spatial position in the model (all-to-all coupling).',
  },
  {
    feature: 'Dendritic spine 3D view',
    status: 'simplified',
    model:
      'Spine head size and AMPA receptor count ∝ the efficacy ρ of each of the 100 simulated synapses; colour shows UP/DOWN state; glow follows the calcium zone (below θ_d, depression, potentiation). Bouton flashes mark presynaptic spikes; the dendritic glow wave marks postsynaptic spikes (bAP).',
    limits:
      'All spines share one calcium trace (as in the model, synapses differ only by noise). Geometry, receptor numbers and glutamate puffs are illustrative.',
  },
];

export function ModelGuide({ onClose }: { onClose: () => void }) {
  return (
    <div className="overlay" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()}>
        <Panel
          title="Models & scientific accuracy"
          right={
            <button className="x" onClick={onClose} aria-label="Close">
              <CloseIcon />
            </button>
          }
        >
          <p className="lead">
            Neuroverse is <b>not</b> a whole-brain simulation. It combines published mathematical models at specific scales with anatomical knowledge and illustrative
            visuals. Every lab carries one of these badges:
          </p>
          <div className="region-meta">
            {(Object.keys(STATUS_INFO) as ModelStatus[]).map((s) => (
              <span key={s} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <StatusBadge status={s} />
                <span style={{ color: 'var(--dim)', fontSize: 11.5, maxWidth: 220 }}>{STATUS_INFO[s].desc}</span>
              </span>
            ))}
          </div>
          <table className="models">
            <thead>
              <tr>
                <th>Feature</th>
                <th>Status</th>
                <th>What is computed</th>
                <th>Limitations</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.feature}>
                  <td>{r.feature}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                  <td>{r.model}</td>
                  <td>{r.limits}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            Units: membrane potential in mV, time in ms (s for slow processes), currents in nA / pA / µA·cm⁻², conductances in mS·cm⁻² or nS, concentrations in mM /
            µM. Models are deterministic or seeded, so experiments are reproducible. Each model lives in <code>src/sim/</code> with unit tests that check it against
            published behaviour.
          </p>
        </Panel>
      </div>
    </div>
  );
}
