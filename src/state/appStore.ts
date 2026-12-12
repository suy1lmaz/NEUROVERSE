import { create } from 'zustand';
import type { PartId } from '../data/neurons';

export type ModuleId = 'brain' | 'neuron' | 'signal' | 'synapse' | 'network' | 'activity';

export type NeuronTypeId = 'pyramidal' | 'purkinje' | 'interneuron' | 'motor' | 'sensory';

export type SliceMode = 'none' | 'sagittal' | 'coronal' | 'axial';

export interface BrainLayers {
  cortex: boolean;
  subcortical: boolean;
  limbic: boolean;
  whiteMatter: boolean;
  ventricles: boolean;
  hindbrain: boolean;
  nerves: boolean;
  vasculature: boolean;
  pathways: boolean;
  labels: boolean;
}

interface AppState {
  module: ModuleId;
  setModule: (m: ModuleId) => void;

  // brain atlas
  selectedRegion: string | null;
  hoveredRegion: string | null;
  isolate: boolean;
  layers: BrainLayers;
  sliceMode: SliceMode;
  slicePos: number; // −1..1
  cortexOpacity: number;
  cameraPreset: string | null;
  /** colour the cortex by functional (Brodmann-style) area */
  functionalMode: boolean;
  selectedArea: string | null;
  setFunctionalMode: (v: boolean) => void;
  selectArea: (id: string | null) => void;
  selectRegion: (id: string | null) => void;
  hoverRegion: (id: string | null) => void;
  setIsolate: (v: boolean) => void;
  toggleLayer: (k: keyof BrainLayers) => void;
  setSlice: (m: SliceMode) => void;
  setSlicePos: (v: number) => void;
  setCortexOpacity: (v: number) => void;
  setCameraPreset: (p: string | null) => void;

  // neuron explorer
  neuronType: NeuronTypeId;
  neuronPart: PartId | null;
  setNeuronType: (t: NeuronTypeId) => void;
  setNeuronPart: (p: PartId | null) => void;

  /**
   * "Zoom into tissue": the atlas camera flies to the region (diving), cross-dissolves into
   * the living-tissue view (tissue), and can fly back out (leavingTissue).
   * diveInto opens the Neuron lab for a cell type from there.
   */
  diveFrom: string | null;
  diving: { region: string; type: NeuronTypeId; at?: [number, number, number] } | null;
  tissue: { region: string; type: NeuronTypeId } | null;
  leavingTissue: boolean;
  /** camera is pressed against the cortex (keep scrolling to dive) */
  atSurface: boolean;
  setAtSurface: (v: boolean) => void;
  startDive: (regionId: string, type: NeuronTypeId, at?: [number, number, number]) => void;
  finishDive: () => void;
  exitTissue: () => void;
  endExitTissue: () => void;
  diveInto: (regionId: string, type: NeuronTypeId) => void;

  /** fly back out of the tissue into the atlas after leaving the Neuron lab */
  returnFrom: { region: string; type: NeuronTypeId } | null;
  returnToBrain: () => void;
  clearReturn: () => void;

  /** rendering style shared by the 3D labs */
  look: Look;
  setLook: (l: Look) => void;

  /** spike sounds (Web Audio), off by default */
  sound: boolean;
  setSound: (v: boolean) => void;

  /** guided tour: index of the current step, or −1 when not touring */
  tourStep: number;
  setTourStep: (i: number) => void;

  showModelGuide: boolean;
  setShowModelGuide: (v: boolean) => void;
}

export type Look = 'glass' | 'simple';

export const useApp = create<AppState>((set) => ({
  module: 'brain',
  setModule: (module) => set({ module }),

  selectedRegion: null,
  hoveredRegion: null,
  isolate: false,
  layers: {
    cortex: true,
    subcortical: true,
    limbic: true,
    whiteMatter: true,
    ventricles: true,
    hindbrain: true,
    nerves: true,
    vasculature: false,
    pathways: false,
    labels: true,
  },
  functionalMode: false,
  selectedArea: null,
  setFunctionalMode: (functionalMode) => set({ functionalMode, selectedArea: null }),
  selectArea: (selectedArea) => set({ selectedArea, selectedRegion: null }),
  sliceMode: 'none',
  slicePos: 0,
  cortexOpacity: 1,
  cameraPreset: null,
  selectRegion: (selectedRegion) => set({ selectedRegion, selectedArea: null }),
  hoverRegion: (hoveredRegion) => set({ hoveredRegion }),
  setIsolate: (isolate) => set({ isolate }),
  toggleLayer: (k) => set((s) => ({ layers: { ...s.layers, [k]: !s.layers[k] } })),
  setSlice: (sliceMode) => set({ sliceMode, slicePos: 0 }),
  setSlicePos: (slicePos) => set({ slicePos }),
  setCortexOpacity: (cortexOpacity) => set({ cortexOpacity }),
  setCameraPreset: (cameraPreset) => set({ cameraPreset }),

  neuronType: 'pyramidal',
  neuronPart: null,
  setNeuronType: (neuronType) => set({ neuronType, neuronPart: null }),
  setNeuronPart: (neuronPart) => set({ neuronPart }),

  diveFrom: null,
  diving: null,
  tissue: null,
  leavingTissue: false,
  atSurface: false,
  setAtSurface: (atSurface) => set({ atSurface }),
  startDive: (region, type, at) => set((s) => (s.diving || s.tissue ? {} : { diving: { region, type, at }, atSurface: false })),
  finishDive: () => set((s) => (s.diving ? { diving: null, tissue: { region: s.diving.region, type: s.diving.type } } : {})),
  exitTissue: () => set((s) => (s.tissue && !s.leavingTissue ? { leavingTissue: true } : {})),
  endExitTissue: () => set({ tissue: null, leavingTissue: false }),
  diveInto: (regionId, type) => set({ diveFrom: regionId, neuronType: type, neuronPart: null, module: 'neuron', tissue: null, leavingTissue: false, diving: null }),

  returnFrom: null,
  returnToBrain: () =>
    set((s) =>
      s.diveFrom
        ? { module: 'brain', returnFrom: { region: s.diveFrom, type: s.neuronType }, tissue: { region: s.diveFrom, type: s.neuronType }, leavingTissue: false, diving: null, selectedRegion: s.diveFrom }
        : { module: 'brain' },
    ),
  clearReturn: () => set({ returnFrom: null }),

  look: 'glass',
  setLook: (look) => set({ look }),

  sound: false,
  setSound: (sound) => set({ sound }),

  tourStep: -1,
  setTourStep: (tourStep) => set({ tourStep }),

  showModelGuide: false,
  setShowModelGuide: (showModelGuide) => set({ showModelGuide }),
}));
