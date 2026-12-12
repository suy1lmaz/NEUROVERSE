import { useEffect, useRef } from 'react';

export interface Pointer {
  x: number;
  y: number;
  inside: boolean;
}

export type DrawFn = (ctx: CanvasRenderingContext2D, w: number, h: number, pointer: Pointer) => void;

/**
 * Canvas with device-pixel-ratio scaling, auto-resize and a requestAnimationFrame
 * redraw loop. `draw` is read from a ref so callers may pass a fresh closure each render.
 */
export function useCanvas(draw: DrawFn, live = true) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const pointer = useRef<Pointer>({ x: 0, y: 0, inside: false });
  const size = useRef({ w: 0, h: 0 });

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size.current = { w: r.width, h: r.height };
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const ro = new ResizeObserver(() => {
      resize();
      paint();
    });
    ro.observe(canvas);
    resize();
    const paint = () => {
      const { w, h } = size.current;
      if (w < 2 || h < 2) return;
      ctx.clearRect(0, 0, w, h);
      drawRef.current(ctx, w, h, pointer.current);
    };
    const loop = () => {
      paint();
      raf = requestAnimationFrame(loop);
    };
    if (live) raf = requestAnimationFrame(loop);
    else paint();
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      pointer.current = { x: e.clientX - r.left, y: e.clientY - r.top, inside: true };
      if (!live) paint();
    };
    const onLeave = () => {
      pointer.current = { ...pointer.current, inside: false };
      if (!live) paint();
    };
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
    };
  }, [live]);

  return { canvasRef, pointer, size };
}

/** "Nice" tick values for an axis range. */
export function niceTicks(lo: number, hi: number, target = 5): number[] {
  if (!isFinite(lo) || !isFinite(hi) || hi <= lo) return [lo];
  const span = hi - lo;
  const raw = span / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

export function fmt(v: number, digits = 3): string {
  if (!isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e5)) return v.toExponential(1);
  return Number(v.toPrecision(digits)).toString();
}

export function drawTooltip(ctx: CanvasRenderingContext2D, x: number, y: number, lines: { text: string; color?: string }[], w: number, h: number) {
  ctx.font = '11px "IBM Plex Mono", monospace';
  const pad = 7;
  const lh = 15;
  const tw = Math.max(...lines.map((l) => ctx.measureText(l.text).width)) + (lines.some((l) => l.color) ? 14 : 0);
  const bw = tw + pad * 2;
  const bh = lines.length * lh + pad * 2 - 3;
  let bx = x + 14;
  let by = y + 12;
  if (bx + bw > w - 2) bx = x - bw - 14;
  if (by + bh > h - 2) by = h - bh - 2;
  if (bx < 2) bx = 2;
  if (by < 2) by = 2;
  ctx.fillStyle = 'rgba(30, 31, 35, 0.96)';
  ctx.strokeStyle = 'rgba(236, 238, 242, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 6);
  ctx.fill();
  ctx.stroke();
  lines.forEach((l, i) => {
    let tx = bx + pad;
    const ty = by + pad + i * lh + 9;
    if (l.color) {
      ctx.fillStyle = l.color;
      ctx.beginPath();
      ctx.arc(tx + 4, ty - 3.5, 3.5, 0, Math.PI * 2);
      ctx.fill();
      tx += 14;
    }
    ctx.fillStyle = i === 0 ? '#a2a4aa' : '#ecedef';
    ctx.fillText(l.text, tx, ty);
  });
}
