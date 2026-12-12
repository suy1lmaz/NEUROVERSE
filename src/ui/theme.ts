/**
 * Design tokens. The categorical series palette was validated (OKLCH lightness band,
 * chroma floor, CVD separation, contrast) against the chart surface #0a0e16 in dark mode.
 * Assign in fixed order; never cycle.
 */
export const SERIES = ['#0aa8bb', '#8b6cf0', '#d0860a', '#e0508f', '#4a86e8', '#2fae5a'] as const;

export const C = {
  // graphite interface neutrals, mirroring styles.css (series palette re-validated on #16171a)
  bg: '#0e0f11',
  surface: '#16171a',
  panel: 'rgba(22, 23, 26, 0.9)',
  line: 'rgba(236, 238, 242, 0.08)',
  grid: 'rgba(236, 238, 242, 0.06)',
  axis: 'rgba(236, 238, 242, 0.22)',
  text: '#ecedef',
  textDim: '#a2a4aa',
  textFaint: '#85878e',
  cyan: '#5fcad8',
  teal: '#2dd4bf',
  violet: '#a78bfa',
  blue: '#60a5fa',
  exc: '#0aa8bb', // excitatory — series slot 1
  inh: '#8b6cf0', // inhibitory — series slot 2
  warn: '#f5b041',
  danger: '#f0566b',
};

/** Single-hue sequential ramp (dark → bright cyan) for magnitude heatmaps. */
export function sequential(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  // from surface-adjacent navy to bright cyan, monotone in lightness
  const a = [12, 22, 38];
  const b = [10, 120, 150];
  const c = [140, 240, 250];
  const lerp = (p: number[], q: number[], u: number) => p.map((v, i) => Math.round(v + (q[i] - v) * u)) as [number, number, number];
  return x < 0.6 ? lerp(a, b, x / 0.6) : lerp(b, c, (x - 0.6) / 0.4);
}

/** Diverging ramp: violet (negative / inhibitory) ← neutral gray → cyan (positive / excitatory). */
export function diverging(t: number): [number, number, number] {
  const x = Math.max(-1, Math.min(1, t));
  const mid = [58, 64, 74];
  const pos = [40, 220, 235];
  const neg = [170, 130, 255];
  const tgt = x >= 0 ? pos : neg;
  const u = Math.abs(x);
  return mid.map((v, i) => Math.round(v + (tgt[i] - v) * u)) as [number, number, number];
}
