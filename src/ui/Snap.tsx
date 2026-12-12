import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { snapTargets, type SnapTarget } from './bus';

/** Put inside a <Canvas> so "Save picture" can capture it. Renders nothing. */
export function Snap() {
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  useEffect(() => {
    const t: SnapTarget = { gl, scene: () => get().scene, camera: () => get().camera };
    snapTargets.add(t);
    return () => {
      snapTargets.delete(t);
    };
  }, [gl, get]);
  return null;
}

function area(el: Element) {
  const r = el.getBoundingClientRect();
  const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
  const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
  const cs = getComputedStyle(el.closest('[style*="opacity"]') ?? el);
  return Number(cs.opacity) < 0.05 ? 0 : w * h;
}

/**
 * Picture of the biggest 3D view on screen (the scene is re-rendered and read back in the same
 * task, so the canvas does not need preserveDrawingBuffer). Falls back to the largest 2D canvas.
 */
export function capture(): string | null {
  let best: SnapTarget | null = null;
  let bestA = 0;
  for (const t of snapTargets) {
    const a = area(t.gl.domElement);
    if (a >= bestA && a > 0) {
      best = t;
      bestA = a;
    }
  }
  if (best) {
    best.gl.render(best.scene(), best.camera());
    return best.gl.domElement.toDataURL('image/png');
  }
  let c2: HTMLCanvasElement | null = null;
  bestA = 0;
  document.querySelectorAll('canvas').forEach((c) => {
    const a = area(c);
    if (a > bestA) {
      bestA = a;
      c2 = c;
    }
  });
  return c2 ? (c2 as HTMLCanvasElement).toDataURL('image/png') : null;
}
