import { C } from '../theme';
import { drawTooltip, fmt, niceTicks, useCanvas } from './useCanvas';

interface Props {
  frame: () => { t: ArrayLike<number>; id: ArrayLike<number>; tMin: number; tMax: number; nShow: number; split: number; total: number; highlight?: number };
  height?: number;
}

/**
 * Spike raster: each dot is one spike (time × neuron index).
 * Shows a subset of neurons; excitatory below the split, inhibitory above.
 */
export function Raster({ frame, height = 200 }: Props) {
  const { canvasRef } = useCanvas((ctx, w, h, ptr) => {
    const f = frame();
    const M = { l: 48, r: 14, t: 8, b: 30 };
    const pw = w - M.l - M.r;
    const ph = h - M.t - M.b;
    const sx = (t: number) => M.l + ((t - f.tMin) / (f.tMax - f.tMin)) * pw;
    // map neuron id → row: show first nShow*0.8 E and nShow*0.2 I
    const nE = Math.round(f.nShow * 0.8);
    const nI = f.nShow - nE;
    const strideE = Math.max(1, Math.floor(f.split / nE));
    const strideI = Math.max(1, Math.floor((f.total - f.split) / nI));
    const row = (id: number) => {
      if (id < f.split) return id % strideE === 0 && id / strideE < nE ? id / strideE : -1;
      const k = id - f.split;
      return k % strideI === 0 && k / strideI < nI ? nE + k / strideI : -1;
    };
    const rh = ph / f.nShow;
    ctx.fillStyle = 'rgba(139,108,240,0.06)';
    ctx.fillRect(M.l, M.t, pw, nI * rh);
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillStyle = C.textFaint;
    ctx.textAlign = 'right';
    ctx.fillText('I', M.l - 6, M.t + (nI * rh) / 2 + 3);
    ctx.fillText('E', M.l - 6, M.t + nI * rh + (nE * rh) / 2 + 3);
    ctx.textAlign = 'center';
    for (const v of niceTicks(f.tMin, f.tMax, Math.round(pw / 90))) {
      const x = sx(v);
      ctx.strokeStyle = C.grid;
      ctx.beginPath();
      ctx.moveTo(x, M.t);
      ctx.lineTo(x, M.t + ph);
      ctx.stroke();
      ctx.fillStyle = C.textFaint;
      ctx.fillText(fmt(v), x, M.t + ph + 13);
    }
    ctx.fillStyle = C.textDim;
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillText('time (ms)', M.l + pw / 2, h - 4);
    ctx.textAlign = 'left';
    ctx.strokeStyle = C.axis;
    ctx.beginPath();
    ctx.moveTo(M.l, M.t);
    ctx.lineTo(M.l, M.t + ph);
    ctx.lineTo(M.l + pw, M.t + ph);
    ctx.stroke();

    const dotH = Math.max(1.5, Math.min(3, rh));
    let hoverHit: { t: number; id: number } | null = null;
    for (let k = 0; k < f.t.length; k++) {
      const id = f.id[k];
      const r = row(id);
      if (r < 0) continue;
      const t = f.t[k];
      if (t < f.tMin) continue;
      const x = sx(t);
      // inhibitory rows drawn on top, E below
      const y = id < f.split ? M.t + (nI + r) * rh : M.t + (r - nE) * rh;
      ctx.fillStyle = id === f.highlight ? '#ffffff' : id < f.split ? C.exc : C.inh;
      ctx.fillRect(x - 1, y, 2, dotH);
      if (ptr.inside && Math.abs(ptr.x - x) < 3 && Math.abs(ptr.y - y) < 4) hoverHit = { t, id };
    }
    if (hoverHit) {
      drawTooltip(ctx, ptr.x, ptr.y, [
        { text: `spike at ${fmt(hoverHit.t, 5)} ms` },
        { text: `neuron #${hoverHit.id} (${hoverHit.id < f.split ? 'excitatory' : 'inhibitory'})`, color: hoverHit.id < f.split ? C.exc : C.inh },
      ], w, h);
    }
  });
  return <canvas ref={canvasRef} style={{ height, width: '100%', display: 'block' }} />;
}
