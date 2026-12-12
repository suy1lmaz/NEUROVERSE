import { C } from '../theme';
import { drawTooltip, fmt, niceTicks, useCanvas } from './useCanvas';

export interface Series {
  id: string;
  label: string;
  color: string;
  x: ArrayLike<number>;
  y: ArrayLike<number>;
  width?: number;
  dashed?: boolean;
  /** draw as filled area down to baseline */
  area?: boolean;
  /** draw as dots (scatter) */
  dots?: boolean;
}

export interface RefLine {
  value: number;
  label?: string;
  color?: string;
  dashed?: boolean;
}

export interface Band {
  from: number;
  to: number;
  label?: string;
  color: string;
}

export interface PlotFrame {
  series: Series[];
  xRange?: [number, number];
  yRange?: [number, number];
  hLines?: RefLine[];
  vLines?: RefLine[];
  bands?: Band[];
  /** event markers along the x axis (e.g. stimuli) */
  marks?: { x: number; color: string }[];
}

interface Props {
  frame: () => PlotFrame;
  xLabel: string;
  yLabel: string;
  height?: number;
  yLog?: boolean;
  title?: string;
  /** keep last N px gap at right for direct labels */
  directLabels?: boolean;
  live?: boolean;
  xFormat?: (v: number) => string;
  /** show the series legend (default: when ≥ 2 series and the series are distinct categories) */
  legend?: boolean;
}

const M = { l: 48, r: 14, t: 10, b: 30 };

export function Plot({ frame, xLabel, yLabel, height = 160, yLog = false, title, directLabels = false, live = true, xFormat, legend = true }: Props) {
  const { canvasRef } = useCanvas((ctx, w, h, ptr) => {
    const f = frame();
    const right = directLabels ? 88 : M.r;
    const pw = w - M.l - right;
    const ph = h - M.t - M.b;
    if (pw < 10 || ph < 10) return;

    // ranges
    let [x0, x1] = f.xRange ?? [Infinity, -Infinity];
    if (!f.xRange) for (const s of f.series) if (s.x.length) {
      x0 = Math.min(x0, s.x[0]);
      x1 = Math.max(x1, s.x[s.x.length - 1]);
    }
    if (!isFinite(x0) || !isFinite(x1)) {
      x0 = 0;
      x1 = 1;
    }
    if (x1 <= x0) x1 = x0 + 1;
    let [y0, y1] = f.yRange ?? [Infinity, -Infinity];
    if (!f.yRange) {
      for (const s of f.series) for (let i = 0; i < s.y.length; i++) {
        const v = s.y[i];
        if (!isFinite(v) || (yLog && v <= 0)) continue;
        if (v < y0) y0 = v;
        if (v > y1) y1 = v;
      }
      if (!isFinite(y0)) {
        y0 = 0;
        y1 = 1;
      }
      if (yLog) {
        y0 = Math.max(y0, y1 * 1e-6);
      } else {
        const pad = (y1 - y0) * 0.08 || Math.abs(y1) * 0.1 || 1;
        y0 -= pad;
        y1 += pad;
      }
    }
    const ly = (v: number) => (yLog ? Math.log10(Math.max(v, 1e-30)) : v);
    const Y0 = ly(y0);
    const Y1 = ly(y1) === Y0 ? Y0 + 1 : ly(y1);
    const sx = (v: number) => M.l + ((v - x0) / (x1 - x0)) * pw;
    const sy = (v: number) => M.t + ph - ((ly(v) - Y0) / (Y1 - Y0)) * ph;

    // bands
    for (const b of f.bands ?? []) {
      const a = Math.max(M.l, sx(b.from));
      const z = Math.min(M.l + pw, sx(b.to));
      if (z <= a) continue;
      ctx.fillStyle = b.color;
      ctx.fillRect(a, M.t, z - a, ph);
      if (b.label) {
        ctx.fillStyle = C.textDim;
        ctx.font = '10px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(b.label, (a + z) / 2, M.t + 11);
        ctx.textAlign = 'left';
      }
    }

    // grid + axes
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.lineWidth = 1;
    const yt = yLog
      ? Array.from({ length: Math.floor(Y1) - Math.ceil(Y0) + 1 }, (_, i) => Math.pow(10, Math.ceil(Y0) + i))
      : niceTicks(y0, y1, Math.max(2, Math.round(ph / 34)));
    for (const v of yt) {
      const y = sy(v);
      ctx.strokeStyle = C.grid;
      ctx.beginPath();
      ctx.moveTo(M.l, y);
      ctx.lineTo(M.l + pw, y);
      ctx.stroke();
      ctx.fillStyle = C.textFaint;
      ctx.textAlign = 'right';
      ctx.fillText(yLog ? `1e${Math.round(Math.log10(v))}` : fmt(v), M.l - 5, y + 3);
    }
    const xt = niceTicks(x0, x1, Math.max(2, Math.round(pw / 80)));
    ctx.textAlign = 'center';
    for (const v of xt) {
      const x = sx(v);
      ctx.strokeStyle = C.grid;
      ctx.beginPath();
      ctx.moveTo(x, M.t);
      ctx.lineTo(x, M.t + ph);
      ctx.stroke();
      ctx.fillStyle = C.textFaint;
      ctx.fillText(xFormat ? xFormat(v) : fmt(v), x, M.t + ph + 13);
    }
    ctx.strokeStyle = C.axis;
    ctx.beginPath();
    ctx.moveTo(M.l, M.t);
    ctx.lineTo(M.l, M.t + ph);
    ctx.lineTo(M.l + pw, M.t + ph);
    ctx.stroke();
    ctx.fillStyle = C.textDim;
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillText(xLabel, M.l + pw / 2, h - 4);
    ctx.save();
    ctx.translate(11, M.t + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(yLabel, 0, 0);
    ctx.restore();
    ctx.textAlign = 'left';

    // reference lines
    ctx.save();
    ctx.beginPath();
    ctx.rect(M.l, M.t, pw, ph);
    ctx.clip();
    for (const r of f.hLines ?? []) {
      if (r.value < Math.min(y0, y1) || r.value > Math.max(y0, y1)) continue;
      const y = sy(r.value);
      ctx.strokeStyle = r.color ?? C.axis;
      ctx.setLineDash(r.dashed === false ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(M.l, y);
      ctx.lineTo(M.l + pw, y);
      ctx.stroke();
      if (r.label) {
        ctx.fillStyle = C.textDim;
        ctx.font = '10px "IBM Plex Mono", monospace';
        ctx.fillText(r.label, M.l + 4, y - 3);
      }
    }
    for (const r of f.vLines ?? []) {
      const x = sx(r.value);
      ctx.strokeStyle = r.color ?? C.axis;
      ctx.setLineDash(r.dashed === false ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, M.t);
      ctx.lineTo(x, M.t + ph);
      ctx.stroke();
      if (r.label) {
        ctx.fillStyle = C.textDim;
        ctx.font = '10px "IBM Plex Mono", monospace';
        ctx.fillText(r.label, x + 3, M.t + 10);
      }
    }
    ctx.setLineDash([]);

    // series (min/max decimation per pixel column)
    for (const s of f.series) {
      const n = Math.min(s.x.length, s.y.length);
      if (!n) continue;
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      ctx.lineWidth = s.width ?? 2;
      ctx.lineJoin = 'round';
      ctx.setLineDash(s.dashed ? [5, 4] : []);
      if (s.dots) {
        for (let i = 0; i < n; i++) {
          ctx.beginPath();
          ctx.arc(sx(s.x[i]), sy(s.y[i]), 4, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }
      ctx.beginPath();
      let started = false;
      let col = -1;
      let cmin = 0;
      let cmax = 0;
      let first = 0;
      let last = 0;
      const flush = () => {
        if (col < 0) return;
        if (!started) {
          ctx.moveTo(col, first);
          started = true;
        } else ctx.lineTo(col, first);
        if (cmax !== cmin) {
          ctx.lineTo(col, cmin);
          ctx.lineTo(col, cmax);
        }
        ctx.lineTo(col, last);
      };
      for (let i = 0; i < n; i++) {
        const xv = s.x[i];
        if (xv < x0 - (x1 - x0) * 0.01 || xv > x1 + (x1 - x0) * 0.01) continue;
        const px = Math.round(sx(xv));
        const py = sy(s.y[i]);
        if (px !== col) {
          flush();
          col = px;
          cmin = cmax = first = last = py;
        } else {
          if (py < cmin) cmin = py;
          if (py > cmax) cmax = py;
          last = py;
        }
      }
      flush();
      ctx.stroke();
      if (s.area && started) {
        ctx.lineTo(col, M.t + ph);
        ctx.lineTo(sx(Math.max(x0, s.x[0])), M.t + ph);
        ctx.closePath();
        ctx.globalAlpha = 0.14;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    ctx.setLineDash([]);
    ctx.restore();

    // event markers below the x axis
    for (const m of f.marks ?? []) {
      if (m.x < x0 || m.x > x1) continue;
      const x = sx(m.x);
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.moveTo(x, M.t + ph + 1);
      ctx.lineTo(x - 4, M.t + ph + 7);
      ctx.lineTo(x + 4, M.t + ph + 7);
      ctx.fill();
    }

    // direct labels at line ends (≤4 series)
    if (directLabels && f.series.length <= 4) {
      ctx.font = '10px "IBM Plex Mono", monospace';
      const placed: number[] = [];
      for (const s of f.series) {
        const n = Math.min(s.x.length, s.y.length);
        if (!n) continue;
        let y = Math.min(M.t + ph, Math.max(M.t + 8, sy(s.y[n - 1]) + 3));
        for (const p of placed) if (Math.abs(p - y) < 11) y = p + 11;
        placed.push(y);
        ctx.fillStyle = s.color;
        ctx.fillRect(M.l + pw + 5, y - 6, 3, 8);
        ctx.fillStyle = C.text;
        ctx.fillText(s.label, M.l + pw + 11, y);
      }
    }

    // crosshair + tooltip
    if (ptr.inside && ptr.x >= M.l && ptr.x <= M.l + pw && ptr.y >= M.t && ptr.y <= M.t + ph) {
      const xv = x0 + ((ptr.x - M.l) / pw) * (x1 - x0);
      ctx.strokeStyle = 'rgba(200, 230, 255, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ptr.x, M.t);
      ctx.lineTo(ptr.x, M.t + ph);
      ctx.stroke();
      const lines: { text: string; color?: string }[] = [{ text: `${xLabel.split(' (')[0]}: ${xFormat ? xFormat(xv) : fmt(xv, 4)}` }];
      for (const s of f.series) {
        const n = Math.min(s.x.length, s.y.length);
        if (!n) continue;
        // binary search nearest x
        let lo = 0;
        let hi = n - 1;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (s.x[mid] < xv) lo = mid;
          else hi = mid;
        }
        const i = Math.abs(s.x[lo] - xv) < Math.abs(s.x[hi] - xv) ? lo : hi;
        if (Math.abs(sx(s.x[i]) - ptr.x) > 30) continue;
        const yv = s.y[i];
        ctx.fillStyle = s.color;
        ctx.strokeStyle = C.surface;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx(s.x[i]), sy(yv), 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        lines.push({ text: `${s.label}: ${fmt(yv, 4)}`, color: s.color });
      }
      if (lines.length > 1) drawTooltip(ctx, ptr.x, ptr.y, lines, w, h);
    }
  }, live);

  return (
    <div className="plot">
      {title && <div className="plot-title">{title}</div>}
      {legend && <PlotLegend frame={frame} />}
      <canvas ref={canvasRef} style={{ height, width: '100%', display: 'block' }} />
    </div>
  );
}

function PlotLegend({ frame }: { frame: () => PlotFrame }) {
  // dot-overlay series repeat a line's identity, so they are not listed separately
  const s = frame().series.filter((x) => !x.dots || !frame().series.some((y) => !y.dots && y.color === x.color));
  if (s.length < 2) return null;
  return (
    <div className="plot-legend">
      {s.map((x) => (
        <span key={x.id}>
          <i style={{ background: x.color, height: x.dashed ? 2 : 3 }} />
          {x.label}
        </span>
      ))}
    </div>
  );
}
