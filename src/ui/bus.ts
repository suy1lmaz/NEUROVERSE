/**
 * Small app-wide channels that do not belong in the store because they are events, not state:
 *  - spike sounds: labs call `click(kind)` when a modelled cell fires
 *  - tour actions: the guided tour asks a lab to do something (fire, follow, open a view);
 *    an action asked for before the lab has mounted waits until the lab picks it up
 *  - snapshots: each 3D canvas registers itself so "Save picture" can render it on demand
 */
import { useEffect, useRef } from 'react';
import type { Camera, Scene, WebGLRenderer } from 'three';
import { useApp } from '../state/appStore';

/* ---------------------------------------------------------------- sound */

export type ClickKind = 'soma' | 'net' | 'pre' | 'release' | 'tissue';

const PITCH: Record<ClickKind, number> = { soma: 1, net: 1.6, pre: 0.8, release: 2.3, tissue: 1.25 };
const GAIN: Record<ClickKind, number> = { soma: 0.5, net: 0.16, pre: 0.42, release: 0.2, tissue: 0.14 };
/** most clicks per second, so a busy network crackles instead of turning into noise */
const MAX_RATE = 45;

let ctx: AudioContext | null = null;
let buf: AudioBuffer | null = null;
let master: GainNode | null = null;
let windowStart = 0;
let inWindow = 0;

function audio() {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.6;
  // a gentle low-pass makes the clicks sound like an amplifier speaker rather than a beep
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 3800;
  master.connect(lp).connect(ctx.destination);
  // the click: a few milliseconds of decaying noise, like a spike on an audio monitor
  const n = Math.round(ctx.sampleRate * 0.012);
  buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 7) * (1 - Math.exp(-i / 8));
  }
  return ctx;
}

/** wake the audio context from a user gesture (browsers block audio until then) */
export function unlockAudio() {
  const c = audio();
  if (c && c.state === 'suspended') void c.resume();
}

export function click(kind: ClickKind = 'soma') {
  if (!useApp.getState().sound) return;
  const c = audio();
  if (!c || !buf || !master || c.state !== 'running') return;
  const now = c.currentTime;
  if (now - windowStart > 1) {
    windowStart = now;
    inWindow = 0;
  }
  if (++inWindow > MAX_RATE) return;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = PITCH[kind] * (0.94 + Math.random() * 0.12);
  const g = c.createGain();
  g.gain.value = GAIN[kind];
  src.connect(g).connect(master);
  src.start(now + Math.random() * 0.004);
}

/* ---------------------------------------------------------------- tour actions */

export type TourAction = 'fire' | 'follow' | 'column' | 'stimulate' | 'dive';

type Listener = (a: TourAction) => void;
const listeners = new Set<Listener>();
let pending: { action: TourAction; step: number } | null = null;

/** ask the lab on screen (or the one about to mount) to do something for the tour */
export function tourAction(action: TourAction | null) {
  pending = action ? { action, step: useApp.getState().tourStep } : null;
  if (action) for (const l of [...listeners]) l(action);
}

/**
 * Run `run` when the tour asks for one of `actions`. A request made for the current tour step
 * before this lab mounted (a slow lazy load) is picked up after `delay` ms so the scene can settle.
 */
export function useTourAction(actions: TourAction[], run: (a: TourAction) => void, delay = 700) {
  const fn = useRef(run);
  fn.current = run;
  const key = actions.join(',');
  useEffect(() => {
    const want = key.split(',') as TourAction[];
    const timers: number[] = [];
    const fire = (a: TourAction) => {
      if (!want.includes(a)) return;
      // clear the request only when it actually runs: a mount that is torn down straight away
      // (React strict mode, a quick lab switch) leaves it for the next mount
      timers.push(
        window.setTimeout(() => {
          if (pending?.action === a) pending = null;
          fn.current(a);
        }, delay),
      );
    };
    if (pending && pending.step >= 0 && pending.step === useApp.getState().tourStep) fire(pending.action);
    listeners.add(fire);
    return () => {
      listeners.delete(fire);
      timers.forEach(clearTimeout);
    };
  }, [key, delay]);
}

/* ---------------------------------------------------------------- snapshots */

export interface SnapTarget {
  gl: WebGLRenderer;
  scene: () => Scene;
  camera: () => Camera;
}
export const snapTargets = new Set<SnapTarget>();
