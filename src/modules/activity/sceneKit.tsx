import { useEffect, useRef } from 'react';
import * as THREE from 'three';

/** Small helpers shared by the Brain Activity 3D scenes. */

export function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

let dotTex: THREE.Texture | null = null;
export function glowTexture() {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  dotTex = new THREE.CanvasTexture(c);
  return dotTex;
}

/** Screen-constant text label (height = fraction of view height at unit distance). */
export function textSprite(text: string, color: string, height = 0.03, bg = true) {
  const size = 40;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = `500 ${size}px "IBM Plex Sans", sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + 28;
  c.width = w;
  c.height = size + 22;
  if (bg) {
    ctx.fillStyle = 'rgba(17,18,20,0.8)';
    ctx.beginPath();
    ctx.roundRect(0, 0, w, c.height, 8);
    ctx.fill();
  }
  ctx.font = `500 ${size}px "IBM Plex Sans", sans-serif`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 14, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, sizeAttenuation: false }));
  s.scale.set((w / c.height) * height, height, 1);
  s.renderOrder = 20;
  return s;
}

/** A label that can be redrawn (for live numbers). */
export function liveLabel(width = 360, height = 0.03) {
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = 64;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false }));
  sprite.renderOrder = 21;
  sprite.scale.set((width / 64) * height, height, 1);
  let last = '';
  const draw = (text: string, color = '#ecedef', border = 'rgba(236,238,242,0.22)') => {
    if (text === last) return;
    last = text;
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, width, 64);
    g.fillStyle = 'rgba(17,18,20,0.86)';
    g.beginPath();
    g.roundRect(2, 4, width - 4, 56, 8);
    g.fill();
    g.strokeStyle = border;
    g.lineWidth = 2;
    g.stroke();
    g.font = '400 25px "IBM Plex Mono", monospace';
    g.fillStyle = color;
    g.textBaseline = 'middle';
    g.fillText(text, 16, 33);
    tex.needsUpdate = true;
  };
  return { sprite, draw };
}

/** Floating tooltip that follows the pointer and shows `source.current`. */
export function HoverTip({ source }: { source: { current: string | null } }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const pos = { x: 0, y: 0 };
    const mv = (e: PointerEvent) => {
      pos.x = e.clientX;
      pos.y = e.clientY;
    };
    window.addEventListener('pointermove', mv);
    const loop = () => {
      const el = ref.current;
      const t = source.current;
      if (el) {
        el.style.display = t ? 'block' : 'none';
        if (t && el.textContent !== t) el.textContent = t;
        if (t) el.style.transform = `translate(${pos.x + 14}px, ${pos.y + 14}px)`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', mv);
      source.current = null;
    };
  }, [source]);
  return <div ref={ref} className="hover-tip" style={{ whiteSpace: 'pre-line' }} />;
}

/** Diverging colour for a signed, normalised value (−1 violet … 0 dark … +1 cyan/white). */
export function divergingColor(u: number, out: THREE.Color) {
  const t = Math.max(-1, Math.min(1, u));
  if (t >= 0) return out.setRGB(0.06 + 0.5 * t * t, 0.12 + 0.75 * t, 0.2 + 0.75 * t);
  const s = -t;
  return out.setRGB(0.06 + 0.5 * s, 0.12 + 0.22 * s, 0.2 + 0.75 * s);
}
