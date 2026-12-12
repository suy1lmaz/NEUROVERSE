import { C } from '../theme';
import { drawTooltip, fmt, useCanvas } from './useCanvas';

interface Props {
  frame: () => { items: { label: string; value: number; color: string; sub?: string }[]; max?: number };
  unit: string;
  height?: number;
}

/** Horizontal bars (magnitude comparison) with value labels and hover. */
export function Bars({ frame, unit, height = 140 }: Props) {
  const { canvasRef } = useCanvas((ctx, w, h, ptr) => {
    const f = frame();
    const n = f.items.length;
    const labelW = 78;
    const valW = 60;
    const gap = 2;
    const rowH = (h - 4) / n;
    const bh = Math.min(16, rowH - gap * 2);
    const max = f.max ?? Math.max(1e-12, ...f.items.map((i) => i.value));
    ctx.font = '11px "IBM Plex Sans", sans-serif';
    f.items.forEach((it, k) => {
      const y = 2 + k * rowH + (rowH - bh) / 2;
      ctx.fillStyle = C.textDim;
      ctx.fillText(it.label, 0, y + bh / 2 + 4);
      const bw = Math.max(2, ((w - labelW - valW) * it.value) / max);
      ctx.fillStyle = it.color;
      ctx.beginPath();
      ctx.roundRect(labelW, y, bw, bh, [0, 4, 4, 0]);
      ctx.fill();
      ctx.fillStyle = C.text;
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillText(`${fmt(it.value)}`, labelW + bw + 6, y + bh / 2 + 4);
      ctx.font = '11px "IBM Plex Sans", sans-serif';
      if (ptr.inside && ptr.y >= y - gap && ptr.y <= y + bh + gap) {
        drawTooltip(ctx, ptr.x, ptr.y, [{ text: it.sub ?? it.label }, { text: `${fmt(it.value, 4)} ${unit}`, color: it.color }], w, h);
      }
    });
  });
  return <canvas ref={canvasRef} style={{ height, width: '100%', display: 'block' }} />;
}
