import { BookOpen, Compass, PanelLeft, PanelRight, Volume2, VolumeX } from 'lucide-react';
import { Suspense, lazy, useEffect, useState } from 'react';
import { ModuleId, useApp } from './state/appStore';
import { unlockAudio } from './ui/bus';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { ModelGuide } from './ui/ModelGuide';
import { ShareMenu, useUrlState } from './ui/ShareMenu';
import { TourCard, startTour } from './ui/Tour';

const BrainModule = lazy(() => import('./modules/brain/BrainModule').then((m) => ({ default: m.BrainModule })));
const NeuronModule = lazy(() => import('./modules/neuron/NeuronModule').then((m) => ({ default: m.NeuronModule })));
const SignalModule = lazy(() => import('./modules/signal/SignalModule').then((m) => ({ default: m.SignalModule })));
const SynapseModule = lazy(() => import('./modules/synapse/SynapseModule').then((m) => ({ default: m.SynapseModule })));
const NetworkModule = lazy(() => import('./modules/network/NetworkModule').then((m) => ({ default: m.NetworkModule })));
const ActivityModule = lazy(() => import('./modules/activity/ActivityModule').then((m) => ({ default: m.ActivityModule })));

const NAV: { id: ModuleId; label: string; scale: string }[] = [
  { id: 'brain', label: 'Brain atlas', scale: '10⁻¹ m' },
  { id: 'neuron', label: 'Neuron', scale: '10⁻⁴ m' },
  { id: 'signal', label: 'Action potential', scale: 'ms · mV' },
  { id: 'synapse', label: 'Synapse', scale: '10⁻⁸ m' },
  { id: 'network', label: 'Network', scale: '10³ cells' },
  { id: 'activity', label: 'Brain activity', scale: 'Hz · LTP' },
];

type Drawer = 'left' | 'right' | null;

export function App() {
  const module = useApp((s) => s.module);
  const setModule = useApp((s) => s.setModule);
  const showGuide = useApp((s) => s.showModelGuide);
  const setGuide = useApp((s) => s.setShowModelGuide);
  const sound = useApp((s) => s.sound);
  const setSound = useApp((s) => s.setSound);
  const touring = useApp((s) => s.tourStep >= 0);
  useUrlState();

  // on narrow screens the side panels become drawers over the 3D view
  const [drawer, setDrawer] = useState<Drawer>(null);
  useEffect(() => setDrawer(null), [module]);
  const toggle = (d: Drawer) => setDrawer((cur) => (cur === d ? null : d));

  return (
    <div className={'app' + (drawer ? ` drawer-${drawer}` : '')}>
      <header className="topbar">
        <div className="logo">
          {/* mark: one action potential, drawn as a scope trace */}
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M2 15h6.5l1.6-1.2L12 3.5l2.2 14.5 1.6-3H22" stroke="var(--accent)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <b>Neuroverse</b>
            <small>Neural simulation lab</small>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <button key={n.id} className={module === n.id ? 'on' : ''} onClick={() => setModule(n.id)}>
              {n.label}
              <span className="scale">{n.scale}</span>
            </button>
          ))}
        </nav>
        <div className="top-right">
          <button className={'btn' + (touring ? ' on' : '')} onClick={() => (touring ? useApp.getState().setTourStep(-1) : startTour())} title="A guided walk from the whole brain down to single spikes">
            <Compass size={16} strokeWidth={1.5} />
            <span className="label">Tour</span>
          </button>
          <button
            className={'btn icon-only' + (sound ? ' on' : '')}
            onClick={() => {
              unlockAudio();
              setSound(!sound);
            }}
            aria-pressed={sound}
            title={sound ? 'Spike sounds on' : 'Spike sounds off: hear each spike as a click, like an amplifier in a lab'}
          >
            {sound ? <Volume2 size={16} strokeWidth={1.5} /> : <VolumeX size={16} strokeWidth={1.5} />}
          </button>
          <ShareMenu />
          <button className="btn" onClick={() => setGuide(true)} title="Which parts are real models, simplified models or illustrations">
            <BookOpen size={16} strokeWidth={1.5} />
            <span className="label">Models &amp; accuracy</span>
          </button>
        </div>
      </header>
      <main style={{ minHeight: 0, position: 'relative' }}>
        <ErrorBoundary resetKey={module}>
          <Suspense fallback={<div className="loading">Loading lab…</div>}>
            {module === 'brain' && <BrainModule />}
            {module === 'neuron' && <NeuronModule />}
            {module === 'signal' && <SignalModule />}
            {module === 'synapse' && <SynapseModule />}
            {module === 'network' && <NetworkModule />}
            {module === 'activity' && <ActivityModule />}
          </Suspense>
        </ErrorBoundary>
        <div className="drawer-btns">
          <button className={'btn' + (drawer === 'left' ? ' on' : '')} onClick={() => toggle('left')} aria-label="Controls">
            <PanelLeft size={16} strokeWidth={1.5} />
            Controls
          </button>
          <button className={'btn' + (drawer === 'right' ? ' on' : '')} onClick={() => toggle('right')} aria-label="Details">
            Details
            <PanelRight size={16} strokeWidth={1.5} />
          </button>
        </div>
        {drawer && <div className="drawer-scrim" onClick={() => setDrawer(null)} />}
        <TourCard />
      </main>
      {showGuide && <ModelGuide onClose={() => setGuide(false)} />}
    </div>
  );
}
