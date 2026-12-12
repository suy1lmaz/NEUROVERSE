import { Camera, Link, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ModuleId, NeuronTypeId, useApp } from '../state/appStore';
import { capture } from './Snap';

const MODULES: ModuleId[] = ['brain', 'neuron', 'signal', 'synapse', 'network', 'activity'];
const TYPES: NeuronTypeId[] = ['pyramidal', 'purkinje', 'interneuron', 'motor', 'sensory'];

/** read #m=…&t=…&look=…&r=… once on load */
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const app = useApp.getState();
  const t = p.get('t') as NeuronTypeId | null;
  if (t && TYPES.includes(t)) app.setNeuronType(t);
  const look = p.get('look');
  if (look === 'glass' || look === 'simple') app.setLook(look);
  const r = p.get('r');
  if (r) app.selectRegion(r);
  const m = p.get('m') as ModuleId | null;
  if (m && MODULES.includes(m)) app.setModule(m);
}

function writeHash() {
  const s = useApp.getState();
  const p = new URLSearchParams();
  p.set('m', s.module);
  if (s.module === 'neuron') p.set('t', s.neuronType);
  if (s.module === 'brain' && s.selectedRegion) p.set('r', s.selectedRegion);
  if (s.look !== 'glass') p.set('look', s.look);
  const h = '#' + p.toString();
  if (h !== location.hash) history.replaceState(null, '', h);
}

// apply a shared link before the first render, so the right lab loads straight away
if (typeof location !== 'undefined' && location.hash.length > 1) readHash();

/** keep the address bar describing the current view, so it can be shared as a link */
export function useUrlState() {
  useEffect(() => {
    writeHash();
    const unsub = useApp.subscribe((s, prev) => {
      if (s.module !== prev.module || s.neuronType !== prev.neuronType || s.look !== prev.look || s.selectedRegion !== prev.selectedRegion) writeHash();
    });
    window.addEventListener('hashchange', readHash);
    return () => {
      unsub();
      window.removeEventListener('hashchange', readHash);
    };
  }, []);
}

export function ShareMenu() {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const module = useApp((s) => s.module);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  const flash = (t: string) => {
    setNote(t);
    window.setTimeout(() => setNote(''), 2200);
  };

  const copyLink = async () => {
    writeHash();
    try {
      await navigator.clipboard.writeText(location.href);
      flash('Link copied');
    } catch {
      flash('Copy the address bar to share');
    }
    setOpen(false);
  };

  const savePicture = () => {
    const url = capture();
    setOpen(false);
    if (!url) return flash('Nothing to capture here');
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    a.href = url;
    a.download = `neuroverse-${module}-${stamp}.png`;
    a.click();
    flash('Picture saved');
  };

  return (
    <div className="menu-wrap" ref={box}>
      <button className={'btn' + (open ? ' on' : '')} onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Share this view">
        <Share2 size={16} strokeWidth={1.5} />
        <span className="label">Share</span>
      </button>
      {open && (
        <div className="menu" role="menu">
          <button role="menuitem" onClick={copyLink}>
            <Link size={16} strokeWidth={1.5} />
            Copy link to this view
          </button>
          <button role="menuitem" onClick={savePicture}>
            <Camera size={16} strokeWidth={1.5} />
            Save picture
          </button>
        </div>
      )}
      {note && <div className="toast mono">{note}</div>}
    </div>
  );
}
