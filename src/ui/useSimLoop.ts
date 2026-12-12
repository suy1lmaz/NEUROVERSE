import { useEffect, useRef, useState } from 'react';

/**
 * Drives a simulation from requestAnimationFrame.
 * `advance(simUnits)` is called each frame with the amount of simulated time to run
 * (speed × wall-clock seconds, capped to avoid spiral-of-death after tab switches).
 * Returns a `tick` counter that increments ~10×/s so React panels can refresh numbers.
 */
export function useSimLoop(advance: (simUnits: number) => void, running: boolean, speed: number, maxPerFrame = Infinity) {
  const adv = useRef(advance);
  adv.current = advance;
  const sp = useRef(speed);
  sp.current = speed;
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastUi = last;
    const loop = (now: number) => {
      const dtWall = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (running) adv.current(Math.min(maxPerFrame, sp.current * dtWall));
      if (now - lastUi > 100) {
        lastUi = now;
        setTick((t) => t + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [running, maxPerFrame]);

  return tick;
}

/** Space toggles play/pause while the component is mounted (ignored inside inputs). */
export function useSpaceToggle(toggle: () => void) {
  const t = useRef(toggle);
  t.current = toggle;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      t.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
