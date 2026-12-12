import { ChevronDown, ChevronRight, Maximize2, Minimize2, Pause, Play, RotateCcw, StepForward, X, Zap } from 'lucide-react';
import { ReactNode, useState } from 'react';

/** One icon size and stroke across the interface. */
export const ICON = { size: 16, strokeWidth: 1.5 } as const;

/** Icon for the primary "stimulate / fire" action of a lab. */
export const FireIcon = () => <Zap {...ICON} />;
export const CloseIcon = () => <X {...ICON} />;

/** Expand/shrink button for split 3D stages. */
export function ExpandBtn({ tall, onToggle, labelled = false, className = '' }: { tall: boolean; onToggle: () => void; labelled?: boolean; className?: string }) {
  return (
    <button className={`btn ${labelled ? '' : 'icon-only'} ${className}`} onClick={onToggle} title={tall ? 'Shrink the 3D view' : 'Enlarge the 3D view'} aria-label={tall ? 'Shrink 3D view' : 'Enlarge 3D view'}>
      {tall ? <Minimize2 {...ICON} /> : <Maximize2 {...ICON} />}
      {labelled && (tall ? 'Smaller 3D view' : 'Larger 3D view')}
    </button>
  );
}

/* ---------------------------------------------------------------- model status */

export type ModelStatus = 'established' | 'mathematical' | 'simplified' | 'illustrative';

export const STATUS_INFO: Record<ModelStatus, { label: string; icon: string; desc: string }> = {
  established: {
    label: 'Established biology',
    icon: '◆',
    desc: 'Well-supported biological fact or mechanism, described qualitatively.',
  },
  mathematical: {
    label: 'Mathematical model',
    icon: '∑',
    desc: 'A published, quantitative model solved numerically here (e.g. Hodgkin–Huxley). Faithful to its equations — but every model is an approximation of biology.',
  },
  simplified: {
    label: 'Simplified model',
    icon: '≈',
    desc: 'A computational model with deliberate simplifications or illustrative parameters. Qualitatively right, not quantitatively fitted.',
  },
  illustrative: {
    label: 'Illustrative visual',
    icon: '◌',
    desc: 'Visual depiction for intuition. Positions, counts or motions are schematic and not computed from a biophysical model.',
  },
};

export function StatusBadge({ status, note }: { status: ModelStatus; note?: string }) {
  const s = STATUS_INFO[status];
  return (
    <span className={`badge badge-${status}`} title={`${s.desc}${note ? `\n\n${note}` : ''}`}>
      <b>{s.icon}</b> {s.label}
    </span>
  );
}

/* ---------------------------------------------------------------- layout */

export function Panel({
  title,
  children,
  right,
  className = '',
  collapsible = false,
  defaultOpen = true,
}: {
  title?: ReactNode;
  children: ReactNode;
  right?: ReactNode;
  className?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`panel ${className}`}>
      {title && (
        <header className="panel-head" onClick={collapsible ? () => setOpen(!open) : undefined} style={{ cursor: collapsible ? 'pointer' : undefined }}>
          <h3>
            {collapsible && <span className="chev">{open ? <ChevronDown {...ICON} /> : <ChevronRight {...ICON} />}</span>}
            {title}
          </h3>
          {right}
        </header>
      )}
      {open && <div className="panel-body">{children}</div>}
    </section>
  );
}

/* ---------------------------------------------------------------- inputs */

export function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  format,
  hint,
  log = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  hint?: string;
  log?: boolean;
}) {
  const toPos = (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
  const fromPos = (p: number) => (log ? min * Math.pow(max / min, p) : min + p * (max - min));
  const display = format ? format(value) : Number(value.toPrecision(4)).toString();
  return (
    <label className="slider" title={hint}>
      <div className="slider-top">
        <span>{label}</span>
        <span className="mono">
          {display}
          {unit && <em> {unit}</em>}
        </span>
      </div>
      {log ? (
        <input type="range" min={0} max={1} step={0.001} value={toPos(value)} onChange={(e) => onChange(fromPos(parseFloat(e.target.value)))} />
      ) : (
        <input type="range" min={min} max={max} step={step ?? (max - min) / 200} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
      )}
    </label>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  small = false,
}: {
  options: { id: T; label: ReactNode; title?: string }[];
  value: T;
  onChange: (v: T) => void;
  small?: boolean;
}) {
  return (
    <div className={`segmented ${small ? 'small' : ''}`}>
      {options.map((o) => (
        <button key={o.id} className={o.id === value ? 'on' : ''} onClick={() => onChange(o.id)} title={o.title}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ label, value, onChange, hint }: { label: ReactNode; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <button className={`toggle ${value ? 'on' : ''}`} onClick={() => onChange(!value)} title={hint}>
      <span className="knob" />
      {label}
    </button>
  );
}

export function Btn({
  children,
  onClick,
  primary = false,
  disabled = false,
  title,
  className = '',
}: {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  return (
    <button className={`btn ${primary ? 'primary' : ''} ${className}`} onClick={onClick} disabled={disabled} title={title}>
      {children}
    </button>
  );
}

/* ---------------------------------------------------------------- simulation transport */

export function SimControls({
  running,
  onToggle,
  onReset,
  onStep,
  speed,
  onSpeed,
  speedRange,
  speedUnit,
  time,
  timeUnit = 'ms',
}: {
  running: boolean;
  onToggle: () => void;
  onReset: () => void;
  onStep: () => void;
  speed: number;
  onSpeed: (v: number) => void;
  speedRange: [number, number];
  speedUnit: string;
  time: number;
  timeUnit?: string;
}) {
  return (
    <div className="simctl">
      <div className="simctl-row">
        <button className={`ic ${running ? 'on' : ''}`} onClick={onToggle} title={running ? 'Pause (Space)' : 'Play (Space)'} aria-label={running ? 'Pause' : 'Play'}>
          {running ? <Pause {...ICON} /> : <Play {...ICON} />}
        </button>
        <button className="ic" onClick={onStep} disabled={running} title="Advance one step" aria-label="Step">
          <StepForward {...ICON} />
        </button>
        <button className="ic" onClick={onReset} title="Reset simulation" aria-label="Reset">
          <RotateCcw {...ICON} />
        </button>
        <span className="simclock mono">
          t = {time.toFixed(timeUnit === 's' ? 2 : 1)} <em>{timeUnit}</em>
        </span>
      </div>
      <Slider label="Playback speed" value={speed} min={speedRange[0]} max={speedRange[1]} unit={speedUnit} log onChange={onSpeed} />
    </div>
  );
}

export function Stat({ label, value, unit, hint, tone }: { label: string; value: string; unit?: string; hint?: string; tone?: 'exc' | 'inh' | 'warn' }) {
  return (
    <div className={`stat ${tone ?? ''}`} title={hint}>
      <span>{label}</span>
      <b className="mono">
        {value}
        {unit && <em> {unit}</em>}
      </b>
    </div>
  );
}
