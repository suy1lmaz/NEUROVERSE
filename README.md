# NEUROVERSE — Interactive 3D Brain & Neural Simulation Laboratory

An interactive neuroscience lab that runs from whole-brain anatomy down to ion channels. Every lab separates
**established biology**, **published mathematical models**, **simplified models** and **illustrative visuals**,
and says so on screen. The *Models & accuracy* button opens the full table.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # model validation tests (vitest)
npm run build      # production build → dist/
```

## Labs

| # | Lab | What runs |
|---|-----|-----------|
| 01 | **Brain Atlas** | High-resolution (≈0.7 mm) sculpted cortex. 26 selectable structures: hemispheres, 5 cortical regions incl. PFC, cerebellum, brainstem, spinal cord, thalamus, hypothalamus, pituitary, pineal, hippocampus, amygdala, basal ganglia, subthalamic and red nuclei, corpus callosum, ventricular system, cranial nerves III–XII, optic and olfactory systems, cerebral arteries (circle of Willis, ACA/MCA/PCA) and venous sinuses. A clickable **functional map** of 21 Brodmann-style areas. Isolate, layer toggles, sagittal / coronal / axial section planes, animated fibre pathways, camera transitions. Zoom stops at the cortical surface; keep scrolling (or press a dive button) to fly through it into an illustrative tissue view of glassy neurons driven by a small spiking network. |
| 02 | **Neuron** | **Single neuron:** pyramidal, Purkinje, basket-cell interneuron, α-motor neuron and pseudounipolar DRG neuron, with selectable dendrites, spines, soma, nucleus, hillock, AIS, axon, myelin, nodes of Ranvier, terminals and boutons. A compartmental Hodgkin–Huxley cable model runs on the displayed morphology and colours the 3D cell by membrane voltage. You can inject pulses or sustained current, apply a 100-synapse barrage, and click dendrites to place your own excitatory or inhibitory synapses. Traces are shown at the soma, AIS, dendrite and terminal, alongside a voltage-vs-distance plot over every compartment. **Cortical tissue block:** six labelled layers with L2/3, L4, L5 and L6 neurons, interneurons, astrocytes on vessels, oligodendrocytes with myelin, microglia, capillaries with red blood cells and white matter, with cut-away and per-cell picking. |
| 03 | **Action Potential** | Hodgkin–Huxley multicompartment cable (squid, thin-fibre, myelinated presets). Stimulus strength, duration, paired / train protocols, holding current, TTX/TEA-like block, temperature. V(t) at 3 electrodes, gating, currents, V(x), measured threshold, refractoriness and conduction velocity. 3D axon: Nav/Kv channels whose open / closed / inactivated / blocked states follow the model, ion flux through open channels, local-circuit currents, membrane charge, myelin lamellae and nodes of Ranvier, cut-away interior (cytoskeleton, mitochondria), a live V(x, t) space–time surface, glass micropipettes with readouts, camera presets (membrane close-up, inside, node, follow the spike) and hover read-outs. |
| 04 | **Synapse** | Ca²⁺ channels → nanodomain Ca²⁺ → stochastic vesicle release → cleft + extrasynaptic kinetics → receptors → postsynaptic LIF. Six transmitter systems. The ultrastructure view shows bilayers, mitochondria, the vesicle pool, SNARE fusion pores, clathrin endocytosis, receptor and transporter proteins, PSD with CaMKII, adhesion molecules and an astrocyte sheath, all driven by the model. Membranes are coloured by pre- and postsynaptic voltage; Ca²⁺ nanodomains, ion flux through open channels (rate ∝ computed current), the NMDA Mg²⁺ block, second messengers and cleft concentration are shown live. Camera presets (active zone, inside the cleft, postsynaptic side, axon → spine), a cut-away and hover readouts. |
| 05 | **Network** | Brunel (2000) E/I LIF network of 5 000 neurons. Presets for the SR / AI / SI regimes; J, g, θ, V_r, ν_ext, ε and topology controls; per-neuron stimulate / silence / weight scaling. Raster, rates, rate heatmap, connectivity matrix, spectrum, synchrony χ, ISI CV. Three 3D views: a **cortical sheet** of all 5 000 neurons coloured by V/θ, with a 3D spike-history raster, a clickable local-rate field and delay-timed synapse pulses; a **column** of 160 neurons drawn with morphologies, with layer labels, synaptic-arrival flashes and external-input fibres; and a **population-state** view with a P(V, t) waterfall checked against Brunel's diffusion theory, plus a delay-embedded population trajectory. |
| 06 | **Brain Activity** | Jansen–Rit cortical column (EEG-band proxy, Welch spectra, band powers); Kuramoto synchronisation with a computed R(K) transition; Graupner–Brunel calcium-based LTP/LTD with STDP and frequency curves. 3D views: a layered cortical column lit by the model's population rates, with thalamic input, a current dipole, an electrode and a live spectrogram; a clickable 12×12 sheet of coupled Jansen–Rit columns; a Kuramoto phase cylinder with a firefly cluster; a dendrite with 100 spines whose size and receptor count follow each synapse's efficacy. |

**Across the labs**

- **Guided tour** (top bar): nine steps from the whole brain down to single spikes; each step opens a lab and runs its own controls (dive into tissue, fire, follow, spike train, column view). Arrow keys step, Esc ends.
- **Glass or Simple look** in the Neuron, Synapse and Network labs. In Glass, the warm light follows the computed voltage.
- **Follow the spike** (Neuron lab): the camera rides the action potential from soma to terminal and reports its speed.
- **What if…** experiments: local anaesthetic, tetrodotoxin, demyelination and cooling in the Neuron lab (threshold recomputed live); blocked or boosted inhibition in the Network lab.
- **Spike sounds** (speaker button): each modelled spike clicks, like an amplifier on a recording rig; capped at 45 clicks/s.
- **Share**: the address bar always describes the current view (`#m=neuron&t=purkinje&look=simple`), so *Copy link* reopens it; *Save picture* downloads a PNG of the main 3D view.
- **Phones and tablets**: below 860 px the side panels become drawers (Controls / Details buttons) and the labs scroll in a strip.

## Architecture

```
src/
  sim/                 Pure TypeScript numerical models — no React, no three.js. Unit-tested.
    hh/                channels.ts (HH rates), point.ts, cable.ts (implicit cable + threshold probe)
    synapse/           transmitters.ts (parameter sets), synapse.ts (release → receptors → PSP)
    network/           brunel.ts (sparse E/I LIF, CSR connectivity, ring-buffer delays, χ / CV metrics)
    activity/          jansenRit.ts, kuramoto.ts, plasticity.ts (Graupner–Brunel)
    util/              rng.ts (seeded), spectrum.ts (FFT, Welch, band power), buffers.ts
  data/                Knowledge bases: anatomy.ts, neurons.ts
  geometry/            Mesh generation
    brain/             cortexShape.ts (SDF + sulcal landmarks + lobe labelling), brainBuild.ts,
                       brain.worker.ts (Surface Nets in 3 parallel workers), subcortical.ts, atlasOverrides.ts
    neuron/            morphology.ts (stochastic generators, Rall 3/2 rule), buildMesh.ts
    surfaceNets.ts, tube.ts, noise.ts
  modules/<lab>/       Scene (React Three Fiber) + controller (sim wrapper) + UI module
  ui/                  Canvas charts (Plot, Raster, Heatmap, Bars), controls, theme, sim loop
  state/appStore.ts    Zustand store for navigation and cross-lab state
```

* **Stack:** React 19, TypeScript, Vite, three.js via React Three Fiber and drei, Zustand, Vitest.
* **Charts:** a small Canvas-2D library instead of Plotly or D3. Live traces stream thousands of points per frame, and a
  canvas with min/max per-pixel decimation keeps that at 60 fps. All charts have crosshair or hover tooltips and legends. The series palette is
  validated for colour-vision deficiency against the dark surface.
* **Performance:** simulations run from requestAnimationFrame with a capped amount of simulated time per frame.
  Large populations use instanced meshes. The brain is meshed off the main thread in about 2 s.

## Scientific models and validation (`npm test`)

| Model | Reference | Check |
|---|---|---|
| Hodgkin–Huxley cable | Hodgkin & Huxley 1952 | Rest −65 mV; overshoot; AHP; **squid velocity 18.5 m/s (HH: 18.8 m/s)**; refractory threshold rise |
| Thin & myelinated fibres | simplified | 0.5 m/s (C-fibre range); myelinated ≫ unmyelinated |
| Release machinery | Dodge & Rahamimoff 1967 principle | p_release ≈ 0.36 at 2 mM Ca²⁺ vs 0.06 at 1 mM; AChE block prolongs ACh 6× |
| Receptor kinetics | Destexhe, Mainen & Sejnowski 1994 | AMPA/NMDA/GABA-A/GABA-B published constants; monoamine GPCRs illustrative |
| E/I network | Brunel 2000 | SR regular & synchronous, AI irregular (CV ≈ 1), SI-fast oscillation ≈ 180 Hz |
| Neural mass | Jansen & Rit 1995 | Standard parameters → 10.7 Hz alpha; kinetics scaling → 5.4 / 21.5 Hz |
| Kuramoto | Kuramoto 1975 | Incoherent below K_c, locked above (R > 0.9) |
| Plasticity | Graupner & Brunel 2012 | Pre→post +10 ms → LTP; post→pre −20 ms → LTD |

### Honest limitations
* **The brain geometry is procedurally sculpted**, not a scan. A signed-distance model with MNI-placed landmarks is meshed with
  Surface Nets. Major sulci and deep nuclei follow approximate MNI-152 coordinates; tertiary folds are generated.
* **HH kinetics are those of the squid axon.** Mammalian channel diversity is not modelled; the myelinated preset is qualitative (≈ 28 m/s at 10 µm, against ≈ 60 m/s in reality).
* **The network is scaled down** from Brunel's 12 500 neurons, with J·C_E preserved.
* **"EEG" means a neural-mass proxy:** there is no volume-conduction or electrode forward model.
* **Particle animations are illustrative:** counts follow the models, but positions and motion do not.

## Using real atlas meshes

Put glTF/GLB meshes in MNI-152 millimetre space into `public/models/brain/`, together with a `manifest.json`:

```json
{
  "space": "MNI",
  "items": {
    "left:frontal": "lh_frontal.glb",
    "right:frontal": "rh_frontal.glb",
    "thalamus": "thalamus.glb",
    "hippocampus": "hippocampus.glb"
  }
}
```

Item keys are `left|right:` plus one of `prefrontal|frontal|parietal|temporal|occipital`, or one of `cerebellum`, `brainstem`, `thalamus`,
`hypothalamus`, `hippocampus`, `amygdala`, `caudate`, `putamen`, `pallidus`, `nigra`, `corpusCallosum`. Listed items replace the
procedural mesh; selection, highlighting and labels keep working. Suitable sources include FreeSurfer *fsaverage* surfaces and atlas
segmentations exported to glTF, subject to their licences.

## Extending the models

* Add new channel types beside `sim/hh/channels.ts`, and give compartments extra conductances in `cable.ts`.
* Add transmitters or receptors as data in `sim/synapse/transmitters.ts`; the synapse lab picks them up automatically.
* Swap neuron models in `sim/network/brunel.ts`. The CSR connectivity, delay ring buffer and per-synapse `wRel` weights are ready for STDP.
* Each lab's controller isolates the model from the UI, so models can be moved to Web Workers or WebAssembly without UI changes.
