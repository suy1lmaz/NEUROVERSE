import { C, diverging, sequential } from '../theme';
import { drawTooltip, fmt, useCanvas } from './useCanvas';

interface Props {
  frame: () => { values: ArrayLike<number>; cols: number; rows: number; max: number; min?: number };
  /** 'sequential' for magnitude, 'diverging' for signed quantities */
  scale?: 'sequential' | 'diverging';
  height?: number;
  unit: string;
  label: (col: number, row: number) => string;
  onCellClick?: (col: number, row: number) => void;
  /** axis annotation drawn under the map */
  caption?: string;
  live?: boolean;
}

/** Grid heatmap with a colour bar and per-cell hover tooltip. */
export function Heatmap({ frame, scale = 'sequential', height = 200, unit, label, onCellClick, caption, live = true }: Props) {
  const { canvasRef, pointer, size } = useCanvas((ctx, w, h, ptr) => {
    const f = frame();
    const barW = 54;
    const capH = caption ? 14 : 0;
    const mw = w - barW - 6;
    const mh = h - capH - 2;
    const cw = mw / f.cols;
    const ch = mh / f.rows;
    const vmin = f.min ?? (scale === 'diverging' ? -f.max : 0);
    const norm = (v: number) => (scale === 'diverging' ? v / Math.max(1e-12, f.max) : (v - vmin) / Math.max(1e-12, f.max - vmin));
    const img = ctx.createImageData(f.cols, f.rows);
    for (let r = 0; r < f.rows; r++) for (let c = 0; c < f.cols; c++) {
      const v = f.values[r * f.cols + c];
      const [R, G, B] = scale === 'diverging' ? diverging(norm(v)) : sequential(norm(v));
      const o = (r * f.cols + c) * 4;
      img.data[o] = R;
      img.data[o + 1] = G;
      img.data[o + 2] = B;
      img.data[o + 3] = 255;
    }
    // draw via offscreen scale-up for crisp cells
    const off = getOff(f.cols, f.rows);
    off.ctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off.canvas, 0, 0, mw, mh);

    // colour bar
    const bx = mw + 14;
    const steps = 40;
    for (let i = 0; i < steps; i++) {
      const u = i / (steps - 1);
      const [R, G, B] = scale === 'diverging' ? diverging(u * 2 - 1) : sequential(u);
      ctx.fillStyle = `rgb(${R},${G},${B})`;
      ctx.fillRect(bx, mh - ((i + 1) * mh) / steps, 10, mh / steps + 1);
    }
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillStyle = C.textDim;
    ctx.fillText(fmt(f.max), bx + 13, 9);
    ctx.fillText(fmt(vmin), bx + 13, mh - 2);
    ctx.fillStyle = C.textFaint;
    ctx.fillText(unit, bx + 13, mh / 2 + 3);
    if (caption) {
      ctx.fillStyle = C.textFaint;
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillText(caption, 0, h - 2);
    }

    if (ptr.inside && ptr.x < mw && ptr.y < mh) {
      const c = Math.floor(ptr.x / cw);
      const r = Math.floor(ptr.y / ch);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(c * cw, r * ch, cw, ch);
      drawTooltip(ctx, ptr.x, ptr.y, [{ text: label(c, r) }, { text: `${fmt(f.values[r * f.cols + c], 4)} ${unit}` }], w, h);
    }
  }, live);

  return (
    <canvas
      ref={canvasRef}
      style={{ height, width: '100%', display: 'block', cursor: onCellClick ? 'pointer' : 'default' }}
      onClick={() => {
        if (!onCellClick) return;
        const f = frame();
        const mw = size.current.w - 60;
        const mh = size.current.h - (caption ? 14 : 0) - 2;
        const c = Math.floor((pointer.current.x / mw) * f.cols);
        const r = Math.floor((pointer.current.y / mh) * f.rows);
        if (c >= 0 && c < f.cols && r >= 0 && r < f.rows) onCellClick(c, r);
      }}
    />
  );
}

const offCache = new Map<string, { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }>();
function getOff(w: number, h: number) {
  const key = `${w}x${h}`;
  let o = offCache.get(key);
  if (!o) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    o = { canvas, ctx: canvas.getContext('2d')! };
    offCache.set(key, o);
  }
  return o;
}
