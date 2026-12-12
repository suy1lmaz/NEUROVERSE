import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect } from 'react';
import { ModuleId, NeuronTypeId, useApp } from '../state/appStore';
import { TourAction, tourAction } from './bus';

interface Step {
  module: ModuleId;
  title: string;
  body: string;
  neuron?: NeuronTypeId;
  action?: TourAction;
}

export const TOUR: Step[] = [
  {
    module: 'brain',
    title: 'The brain atlas',
    body: 'A 3D brain built from real anatomy. Drag to turn it, scroll to zoom, and click a region to read what it does.',
  },
  {
    module: 'brain',
    title: 'Into living tissue',
    body: 'Zooming into the frontal cortex. Each glowing cell is a model neuron, and it lights up when it fires.',
    action: 'dive',
  },
  {
    module: 'neuron',
    neuron: 'pyramidal',
    title: 'One pyramidal neuron',
    body: 'A Hodgkin–Huxley model running on the real shape of the cell. It just got a short current pulse at the soma, and the spike spreads from there.',
    action: 'fire',
  },
  {
    module: 'neuron',
    neuron: 'pyramidal',
    title: 'Follow the spike',
    body: 'The camera rides the action potential down the axon. The caption shows how fast it travels.',
    action: 'follow',
  },
  {
    module: 'signal',
    title: 'Inside the action potential',
    body: 'The same event as voltage and ion currents. Sodium rushes in first, then potassium flows out and resets the membrane.',
  },
  {
    module: 'synapse',
    title: 'Across the synapse',
    body: 'A train of five spikes arrives at the terminal. Calcium enters, vesicles fuse, and transmitter crosses the cleft to the next cell.',
    action: 'stimulate',
  },
  {
    module: 'network',
    title: 'Thousands of cells',
    body: 'A cortical column of excitatory and inhibitory neurons. The balance between them decides whether activity stays calm or locks into synchrony.',
    action: 'column',
  },
  {
    module: 'activity',
    title: 'Rhythms and learning',
    body: 'Brain waves, synchrony and plasticity, built from the same parts you just saw.',
  },
  {
    module: 'activity',
    title: 'End of the tour',
    body: 'Each lab marks which parts are established science, mathematical models, simplifications or illustrations. Models & accuracy in the top bar has the full list.',
  },
];

function enter(i: number) {
  const s = TOUR[i];
  const app = useApp.getState();
  if (s.neuron && app.neuronType !== s.neuron) app.setNeuronType(s.neuron);
  if (app.module !== s.module) app.setModule(s.module);
  if (s.action === 'dive') {
    // give the atlas a moment to mount and settle before the flight starts
    window.setTimeout(() => {
      const st = useApp.getState();
      if (st.tourStep !== i || st.module !== 'brain') return;
      st.selectRegion('frontal');
      st.startDive('frontal', 'pyramidal');
    }, 1400);
    tourAction(null);
  } else tourAction(s.action ?? null);
}

/** start the tour from the first step */
export function startTour() {
  const app = useApp.getState();
  // the tour starts from the atlas, outside the tissue
  if (app.tissue) app.endExitTissue();
  app.setTourStep(0);
  enter(0);
}

export function TourCard() {
  const step = useApp((s) => s.tourStep);
  const setStep = useApp((s) => s.setTourStep);
  const go = (i: number) => {
    if (i < 0 || i >= TOUR.length) return;
    // going back out of the tissue view: leave it so the step reads as written
    if (i === 0 && useApp.getState().tissue) useApp.getState().exitTissue();
    setStep(i);
    enter(i);
  };
  const exit = () => setStep(-1);

  useEffect(() => {
    if (step < 0) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select')) return;
      if (e.key === 'Escape') setStep(-1);
      else if (e.key === 'ArrowRight') go(step + 1);
      else if (e.key === 'ArrowLeft') go(step - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (step < 0) return null;
  const s = TOUR[step];
  const last = step === TOUR.length - 1;
  return (
    <div className="tour-card" role="dialog" aria-label="Guided tour">
      <div className="tour-head">
        <span className="mono tour-count">
          {step + 1} / {TOUR.length}
        </span>
        <button className="ghost-btn" onClick={exit} title="End the tour (Esc)" aria-label="End the tour">
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>
      <h3>{s.title}</h3>
      <p>{s.body}</p>
      <div className="tour-actions">
        <button className="btn" onClick={() => go(step - 1)} disabled={step === 0}>
          <ChevronLeft size={16} strokeWidth={1.5} />
          Back
        </button>
        {last ? (
          <button className="btn primary" onClick={exit}>
            Finish
          </button>
        ) : (
          <button className="btn primary" onClick={() => go(step + 1)}>
            Next
            <ChevronRight size={16} strokeWidth={1.5} />
          </button>
        )}
      </div>
    </div>
  );
}
