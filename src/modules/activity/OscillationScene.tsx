import { OrbitControls } from '@react-three/drei';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Morphology, buildMorphology, stellate } from '../../geometry/neuron/morphology';
import { sweep } from '../../geometry/tube';
import { JansenRit } from '../../sim/activity/jansenRit';
import { JRSheet } from '../../sim/activity/jrSheet';
import { TraceBuffer } from '../../sim/util/buffers';
import { EEG_BANDS, welch } from '../../sim/util/spectrum';
import { SERIES } from '../../ui/theme';
import { divergingColor, glowTexture, liveLabel, seeded, textSprite } from './sceneKit';

/**
 * 3D views for the Jansen–Rit lab.
 *
 * Column view — driven by the model: brightness of the three populations = their firing rates
 * S(v) from the model; somatic flashes are Poisson events at those rates (individual timing is
 * illustrative, the rate is the model's); thalamic input particles ∝ p(t); apical current
 * particles and the dipole arrow ∝ fluctuation of y1 − y2; the EEG trace and spectrogram are
 * computed from the model output. Morphologies, layer geometry and the scalp stack are illustrative.
 *
 * Sheet view — 12 × 12 coupled columns (JRSheet, simplified model); the folded surface is
 * coloured and displaced by each column's y1 − y2.
 */

export const oscHover: { current: string | null } = { current: null };

export interface OscCtl {
  jr: JansenRit;
  sheet: JRSheet | null;
  trace: TraceBuffer; // ch0: EEG proxy (column or sheet mean)
}

const H = 60; // cortical thickness (scene units ≈ 40 µm each — illustrative)
const RCOL = 18;
const S = 0.32; // morphology units → scene
const BAND_COLORS = [SERIES[4], SERIES[1], SERIES[0], SERIES[2], SERIES[3]];

export const LAYERS = [
  { id: 'L1', name: 'L1 molecular', top: 0, bot: 0.1, color: '#1d3a4a' },
  { id: 'L23', name: 'L2/3 supragranular', top: 0.1, bot: 0.42, color: '#163e52' },
  { id: 'L4', name: 'L4 granular (thalamic input)', top: 0.42, bot: 0.55, color: '#2a2f5a' },
  { id: 'L5', name: 'L5 infragranular', top: 0.55, bot: 0.78, color: '#173a4e' },
  { id: 'L6', name: 'L6 multiform', top: 0.78, bot: 1, color: '#1b2f45' },
];
const depthY = (f: number) => H * (1 - f);

/* ------------------------------------------------------------------ column geometry */

interface ColumnModel {
  pops: { geo: THREE.BufferGeometry; somata: THREE.Vector3[] }[]; // 0 pyramidal, 1 excitatory (stellate), 2 inhibitory
  apicals: { from: THREE.Vector3; to: THREE.Vector3 }[];
  thalamic: THREE.CatmullRomCurve3[];
}

function cellGeometry(m: Morphology, pos: THREE.Vector3, rotY: number, scale: number) {
  const parts: THREE.BufferGeometry[] = [];
  for (const b of m.branches) {
    if (b.pts.length < 2) continue;
    const g = sweep(new THREE.CatmullRomCurve3(b.pts, false, 'centripetal'), {
      segments: Math.max(2, Math.min(14, b.pts.length)),
      radial: b.r0 > 0.3 ? 5 : 3,
      radius: (t) => b.r0 + (b.r1 - b.r0) * t,
      caps: false,
    });
    g.deleteAttribute('uv');
    parts.push(g);
  }
  const s = new THREE.SphereGeometry(Math.max(...m.soma.radii), 12, 9);
  s.deleteAttribute('uv');
  parts.push(s);
  const merged = mergeGeometries(parts)!;
  merged.applyMatrix4(new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(scale, scale, scale)));
  return merged;
}

let columnCache: ColumnModel | null = null;
function buildColumn(): ColumnModel {
  if (columnCache) return columnCache;
  const rnd = seeded(77);
  const inDisc = (r: number) => {
    const a = rnd() * Math.PI * 2;
    const rr = r * Math.sqrt(rnd());
    return [Math.cos(a) * rr, Math.sin(a) * rr];
  };
  const pyr: THREE.BufferGeometry[] = [];
  const pyrS: THREE.Vector3[] = [];
  const apicals: ColumnModel['apicals'] = [];
  const addPyr = (n: number, f0: number, f1: number, scale: number, topF: number, seed0: number) => {
    for (let k = 0; k < n; k++) {
      const [x, z] = inDisc(RCOL * 0.85);
      const y = depthY(f0 + rnd() * (f1 - f0));
      const pos = new THREE.Vector3(x, y, z);
      const top = depthY(topF) - 1.5;
      const apical = Math.max(6, (top - y) / (S * scale));
      const m = buildMorphology('pyramidal', seed0 + k * 13, { apical, scale: 1, internodes: 2, lean: true });
      pyr.push(cellGeometry(m, pos, rnd() * 6.28, S * scale));
      pyrS.push(pos);
      apicals.push({ from: pos.clone(), to: new THREE.Vector3(x, top, z) });
    }
  };
  addPyr(18, 0.14, 0.4, 0.9, 0.02, 300); // L2/3
  addPyr(10, 0.6, 0.74, 1.25, 0.02, 600); // L5 thick-tufted
  addPyr(6, 0.8, 0.95, 0.85, 0.44, 800); // L6, apical to L4
  const exc: THREE.BufferGeometry[] = [];
  const excS: THREE.Vector3[] = [];
  for (let k = 0; k < 14; k++) {
    const [x, z] = inDisc(RCOL * 0.85);
    const pos = new THREE.Vector3(x, depthY(0.44 + rnd() * 0.09), z);
    exc.push(cellGeometry(stellate(1000 + k * 7), pos, rnd() * 6.28, S * 0.9));
    excS.push(pos);
  }
  const inh: THREE.BufferGeometry[] = [];
  const inhS: THREE.Vector3[] = [];
  for (let k = 0; k < 16; k++) {
    const [x, z] = inDisc(RCOL * 0.85);
    const pos = new THREE.Vector3(x, depthY(0.15 + rnd() * 0.8), z);
    inh.push(cellGeometry(buildMorphology('interneuron', 1400 + k * 11, { lean: true }), pos, rnd() * 6.28, S * 0.85));
    inhS.push(pos);
  }
  const thalamic: THREE.CatmullRomCurve3[] = [];
  for (let k = 0; k < 14; k++) {
    const [x, z] = inDisc(RCOL * 0.8);
    const start = new THREE.Vector3((rnd() - 0.5) * 8, -26, (rnd() - 0.5) * 6);
    const end = new THREE.Vector3(x, depthY(0.46 + rnd() * 0.06), z);
    thalamic.push(new THREE.CatmullRomCurve3([start, new THREE.Vector3(start.x * 0.5 + x * 0.5, -8, start.z * 0.5 + z * 0.5), new THREE.Vector3(x, 4, z), end]));
  }
  columnCache = {
    pops: [
      { geo: mergeGeometries(pyr)!, somata: pyrS },
      { geo: mergeGeometries(exc)!, somata: excS },
      { geo: mergeGeometries(inh)!, somata: inhS },
    ],
    apicals,
    thalamic,
  };
  return columnCache;
}

const POP = [
  { name: 'Pyramidal cells', color: '#0aa8bb' },
  { name: 'Excitatory interneurons (L4 stellate)', color: '#4a86e8' },
  { name: 'Inhibitory interneurons (basket)', color: '#8b6cf0' },
];

/* ------------------------------------------------------------------ helpers */

/** running mean and mean-absolute-deviation of a signal (for normalising displays) */
function useRunningStats() {
  return useMemo(() => ({ mean: 0, spread: 1, init: false }), []);
}
function updateStats(st: { mean: number; spread: number; init: boolean }, v: number, dt: number) {
  if (!st.init) {
    st.mean = v;
    st.spread = 1;
    st.init = true;
  }
  const k = Math.min(1, dt / 2);
  st.mean += (v - st.mean) * k;
  st.spread += (Math.abs(v - st.mean) - st.spread) * k;
  st.spread = Math.max(st.spread, 0.05);
}

function EEGTrace({ ctl, origin, width, height, title }: { ctl: { readonly current: OscCtl }; origin: [number, number, number]; width: number; height: number; title: string }) {
  const NP = 700;
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NP * 3), 3));
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#7ff3ff' }));
    l.frustumCulled = false;
    return l;
  }, []);
  const frame = useMemo(() => {
    const [x, y, z] = origin;
    const pts = [x, y - height / 2, z, x + width, y - height / 2, z, x + width, y - height / 2, z, x + width, y + height / 2, z, x + width, y + height / 2, z, x, y + height / 2, z, x, y + height / 2, z, x, y - height / 2, z, x, y, z, x + width, y, z];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [origin, width, height]);
  const titleS = useMemo(() => {
    const s = textSprite(title, '#9fdcf0', 0.026);
    s.position.set(origin[0] + width / 2, origin[1] + height / 2 + 2.2, origin[2]);
    return s;
  }, [title, origin, width, height]);
  const scaleL = useMemo(() => liveLabel(300, 0.024), []);
  useMemo(() => scaleL.sprite.position.set(origin[0] - 6, origin[1] + height / 2, origin[2]), [scaleL, origin, height]);
  useFrame(() => {
    const tr = ctl.current.trace;
    const n = tr.length;
    if (n < 2) return;
    const tNow = tr.timeAt(n - 1);
    const win = 4;
    // find window start
    let i0 = n - 1;
    while (i0 > 0 && tr.timeAt(i0) > tNow - win) i0--;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = i0; i < n; i++) {
      const v = tr.valueAt(0, i);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const mid = (lo + hi) / 2;
    const half = Math.max(0.5, (hi - lo) / 2);
    const p = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    const cnt = n - i0;
    for (let k = 0; k < NP; k++) {
      const i = i0 + Math.min(cnt - 1, Math.floor((k / (NP - 1)) * (cnt - 1)));
      const t = tr.timeAt(i);
      const v = tr.valueAt(0, i);
      p.setXYZ(k, origin[0] + ((t - (tNow - win)) / win) * width, origin[1] + ((v - mid) / half) * (height / 2) * 0.9, origin[2]);
    }
    p.needsUpdate = true;
    scaleL.draw(`±${half.toFixed(1)} mV`, '#cfe8f5', '#284a5e');
  });
  return (
    <>
      <primitive object={line} />
      <lineSegments geometry={frame}>
        <lineBasicMaterial color="#284a5e" />
      </lineSegments>
      <primitive object={titleS} />
      <primitive object={scaleL.sprite} />
    </>
  );
}

/** Spectrogram waterfall computed from the EEG trace (1 s Hann window every 0.25 s). */
function Spectrogram({ ctl, origin }: { ctl: { readonly current: OscCtl }; origin: [number, number, number] }) {
  const NF = 46; // 0..45 Hz
  const NT = 60; // rows (15 s)
  const fx = 0.95;
  const dz = 0.85;
  const hMax = 16;
  const data = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(NF * NT * 3);
    const col = new Float32Array(NF * NT * 3);
    const idx: number[] = [];
    for (let r = 0; r < NT - 1; r++)
      for (let f = 0; f < NF - 1; f++) {
        const a = r * NF + f;
        idx.push(a, a + NF, a + 1, a + 1, a + NF, a + NF + 1);
      }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    return { g, pos, col, hist: new Float32Array(NF * NT).fill(-Infinity), lastT: -1, maxLog: -Infinity };
  }, []);
  const bandCol = useMemo(() => {
    const cs = BAND_COLORS.map((c) => new THREE.Color(c));
    return Array.from({ length: NF }, (_, f) => {
      const b = EEG_BANDS.findIndex((x) => f >= x.lo && f < x.hi);
      return b < 0 ? new THREE.Color('#3a4a5a') : cs[b];
    });
  }, []);
  const labels = useMemo(() => {
    const [x0, y0, z0] = origin;
    const out = EEG_BANDS.map((b, i) => {
      const s = textSprite(b.label, BAND_COLORS[i], 0.024);
      s.position.set(x0 + ((b.lo + Math.min(45, b.hi)) / 2) * fx, y0 - 1.5, z0 + 2.5);
      return s;
    });
    for (const f of [0, 10, 20, 30, 40]) {
      const s = textSprite(`${f} Hz`, '#7f9fb5', 0.02, false);
      s.position.set(x0 + f * fx, y0 - 3.6, z0 + 2.5);
      out.push(s);
    }
    const t = textSprite('Spectrogram of the EEG proxy (computed)', '#9fdcf0', 0.026);
    t.position.set(x0 + 22, y0 + hMax + 4, z0 - NT * dz);
    const now = textSprite('now', '#cfe8f5', 0.022, false);
    now.position.set(x0 + 47, y0, z0);
    const past = textSprite('−15 s', '#7f9fb5', 0.022, false);
    past.position.set(x0 + 48, y0, z0 - (NT - 1) * dz);
    out.push(t, now, past);
    return out;
  }, [origin]);
  const tmp = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    const c = ctl.current;
    const tr = c.trace;
    if (tr.length < 1024) return;
    const tNow = tr.timeAt(tr.length - 1);
    if (data.lastT >= 0 && tNow < data.lastT) {
      data.hist.fill(-Infinity);
      data.lastT = -1;
    }
    if (data.lastT >= 0 && tNow - data.lastT < 0.25) return;
    data.lastT = tNow;
    const sig = tr.channel(0).slice(-1024);
    const w = welch(sig, 1000, 1024);
    data.hist.copyWithin(NF, 0, NF * (NT - 1));
    let rowMax = -Infinity;
    for (let f = 0; f < NF; f++) {
      const lp = Math.log10(Math.max(1e-9, w.power[f] ?? 1e-9));
      data.hist[f] = lp;
      rowMax = Math.max(rowMax, lp);
    }
    data.maxLog = Math.max(rowMax, isFinite(data.maxLog) ? data.maxLog - 0.02 : rowMax);
    const lo = data.maxLog - 4;
    const [x0, y0, z0] = origin;
    for (let r = 0; r < NT; r++)
      for (let f = 0; f < NF; f++) {
        const k = r * NF + f;
        const lp = data.hist[k];
        const h = isFinite(lp) ? Math.max(0, Math.min(1, (lp - lo) / 4)) : 0;
        data.pos[k * 3] = x0 + f * fx;
        data.pos[k * 3 + 1] = y0 + h * hMax;
        data.pos[k * 3 + 2] = z0 - r * dz;
        tmp.copy(bandCol[f]).multiplyScalar((0.12 + 0.95 * h * h) * (1 - (r / NT) * 0.5));
        data.col[k * 3] = tmp.r;
        data.col[k * 3 + 1] = tmp.g;
        data.col[k * 3 + 2] = tmp.b;
      }
    data.g.getAttribute('position').needsUpdate = true;
    data.g.getAttribute('color').needsUpdate = true;
    data.g.computeVertexNormals();
    data.g.computeBoundingSphere();
  });
  return (
    <>
      <mesh geometry={data.g}>
        <meshStandardMaterial vertexColors side={THREE.DoubleSide} roughness={0.5} emissive="#060c14" />
      </mesh>
      {labels.map((s, i) => (
        <primitive key={i} object={s} />
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ column view */

export function ColumnView({ ctl, labels }: { ctl: { readonly current: OscCtl }; labels: boolean }) {
  const col = useMemo(buildColumn, []);
  const mats = useMemo(
    () => POP.map((p) => new THREE.MeshStandardMaterial({ color: p.color, emissive: p.color, emissiveIntensity: 0.3, roughness: 0.5 })),
    [],
  );
  const glow = useMemo(glowTexture, []);
  const stats = useRunningStats();
  const lastT = useRef(-1);

  /* somatic spike flashes */
  const sparks = useMemo(() => {
    const all = col.pops.flatMap((p, k) => p.somata.map((s) => ({ s, k })));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(all.flatMap((a) => [a.s.x, a.s.y, a.s.z]), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(all.length * 3), 3));
    return { g, all, flash: new Float32Array(all.length), base: POP.map((p) => new THREE.Color(p.color).lerp(new THREE.Color('#ffffff'), 0.5)) };
  }, [col]);

  /* thalamic afferents */
  const thal = useMemo(() => {
    const tubes = mergeGeometries(col.thalamic.map((c) => new THREE.TubeGeometry(c, 40, 0.16, 5, false)))!;
    const P = 260;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P * 3).fill(1e4), 3));
    return { tubes, g, P, u: new Float32Array(P).fill(-1), path: new Int16Array(P), next: 0, acc: 0 };
  }, [col]);

  /* apical (primary) current particles */
  const apical = useMemo(() => {
    const P = 520;
    const rnd = seeded(5);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(P * 3), 3));
    const which = new Int16Array(P);
    const u = new Float32Array(P);
    const jit = new Float32Array(P * 2);
    for (let i = 0; i < P; i++) {
      which[i] = Math.floor(rnd() * col.apicals.length);
      u[i] = rnd();
      jit[i * 2] = (rnd() - 0.5) * 0.6;
      jit[i * 2 + 1] = (rnd() - 0.5) * 0.6;
    }
    return { g, P, which, u, jit };
  }, [col]);

  const dipole = useRef<THREE.Group>(null);
  const dipoleMat = useRef<THREE.MeshBasicMaterial>(null);
  const layerSprites = useMemo(
    () =>
      LAYERS.map((l) => {
        const s = textSprite(l.name, '#9fc4d8', 0.024);
        s.position.set(-RCOL - 2, depthY((l.top + l.bot) / 2), RCOL * 0.3);
        s.center.set(1, 0.5);
        return s;
      }).concat(
        (() => {
          const out: THREE.Sprite[] = [];
          const add = (t: string, c: string, p: [number, number, number], cx = 0.5) => {
            const s = textSprite(t, c, 0.024);
            s.position.set(...p);
            s.center.set(cx, 0.5);
            out.push(s);
          };
          add('White matter', '#9fc4d8', [-RCOL - 2, -4, RCOL * 0.3], 1);
          add('Thalamus (input p(t))', '#ffcf7a', [0, -31, 0]);
          add('CSF', '#7fb6ff', [RCOL + 6, H + 1.8, 0], 0);
          add('Skull', '#e8dcc4', [RCOL + 6, H + 5, 0], 0);
          add('Scalp', '#f0b8a8', [RCOL + 6, H + 8.7, 0], 0);
          add('EEG electrode', '#cfe8f5', [4, H + 13, 0], 0);
          add('Equivalent current dipole', '#7ff3ff', [RCOL + 9, H * 0.5 + 6, 0]);
          return out;
        })(),
      ),
    [],
  );
  const rateLabel = useMemo(() => liveLabel(560, 0.026), []);
  useMemo(() => rateLabel.sprite.position.set(0, -35, 0), [rateLabel]);
  // cable from the amplifier to the trace display
  const ampWire = useMemo(
    () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(3, H + 24, 0), new THREE.Vector3(18, H + 26, -6), new THREE.Vector3(31, H + 4, -14)]), 40, 0.15, 6),
    [],
  );
  const tmp = useMemo(() => new THREE.Color(), []);

  useFrame((_, dtRaw) => {
    const dt = Math.min(0.05, dtRaw);
    const jr = ctl.current.jr;
    const rates = jr.rates();
    const e0 = jr.p.e0;
    mats.forEach((m, k) => (m.emissiveIntensity = 0.06 + 1.5 * (rates[k] / (2 * e0)) ** 1.5));
    const dtSim = lastT.current < 0 || jr.t < lastT.current ? 0 : jr.t - lastT.current;
    lastT.current = jr.t;
    const eeg = jr.eeg;
    updateStats(stats, eeg, Math.max(dtSim, 1e-4) * 4);
    const dev = (eeg - stats.mean) / (stats.spread * 2.5);

    // spikes: each drawn cell fires as a Poisson process at its population's model rate
    const col3 = sparks.g.getAttribute('color') as THREE.BufferAttribute;
    sparks.all.forEach((a, i) => {
      if (Math.random() < rates[a.k] * dtSim) sparks.flash[i] = 1;
      sparks.flash[i] = Math.max(0, sparks.flash[i] - dt * 6);
      const f = sparks.flash[i];
      const b = sparks.base[a.k];
      col3.setXYZ(i, b.r * f, b.g * f, b.b * f);
    });
    col3.needsUpdate = true;

    // thalamic input particles ∝ p(t)
    thal.acc += Math.max(0, jr.input) * dtSim * 0.35;
    while (thal.acc >= 1) {
      thal.acc -= 1;
      const k = thal.next++ % thal.P;
      thal.u[k] = 0;
      thal.path[k] = Math.floor(Math.random() * col.thalamic.length);
    }
    const tp = thal.g.getAttribute('position') as THREE.BufferAttribute;
    const pv = new THREE.Vector3();
    for (let k = 0; k < thal.P; k++) {
      if (thal.u[k] < 0) continue;
      thal.u[k] += dt * 0.8;
      if (thal.u[k] > 1) {
        thal.u[k] = -1;
        tp.setXYZ(k, 1e4, 1e4, 1e4);
        continue;
      }
      col.thalamic[thal.path[k]].getPoint(thal.u[k], pv);
      tp.setXYZ(k, pv.x, pv.y, pv.z);
    }
    tp.needsUpdate = true;

    // apical primary current ∝ deviation of y1 − y2
    const ap = apical.g.getAttribute('position') as THREE.BufferAttribute;
    const ac = apical.g.getAttribute('color') as THREE.BufferAttribute;
    const v = Math.max(-1.5, Math.min(1.5, dev));
    divergingColor(v, tmp);
    const bright = 0.25 + Math.min(1, Math.abs(v)) * 0.9;
    for (let i = 0; i < apical.P; i++) {
      apical.u[i] = (((apical.u[i] + v * dt * 0.6) % 1) + 1) % 1;
      const a = col.apicals[apical.which[i]];
      const u = apical.u[i];
      ap.setXYZ(i, a.from.x + (a.to.x - a.from.x) * u + apical.jit[i * 2], a.from.y + (a.to.y - a.from.y) * u, a.from.z + (a.to.z - a.from.z) * u + apical.jit[i * 2 + 1]);
      ac.setXYZ(i, tmp.r * bright, tmp.g * bright, tmp.b * bright);
    }
    ap.needsUpdate = true;
    ac.needsUpdate = true;

    if (dipole.current) {
      const s = Math.max(0.05, Math.min(1.6, Math.abs(v)));
      dipole.current.scale.set(1, s, 1);
      dipole.current.rotation.z = v >= 0 ? 0 : Math.PI;
      if (dipoleMat.current) dipoleMat.current.color.copy(tmp).multiplyScalar(1.6);
    }
    rateLabel.draw(
      `Rates (model): pyr ${rates[0].toFixed(2)} · exc ${rates[1].toFixed(2)} · inh ${rates[2].toFixed(2)} s⁻¹ · input ${Math.round(jr.input)} /s`,
      '#e6f4fa',
      '#284a5e',
    );
  });

  const onHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const y = e.point.y;
    const jr = ctl.current.jr;
    const r = jr.rates();
    const f = 1 - y / H;
    const layer = LAYERS.find((l) => f >= l.top && f < l.bot);
    const pops =
      layer?.id === 'L4'
        ? `Excitatory interneurons (stellate): ${r[1].toFixed(2)} spikes/s\nThalamic input p(t): ${Math.round(jr.input)} pulses/s`
        : `Pyramidal cells: ${r[0].toFixed(2)} spikes/s\nInhibitory interneurons: ${r[2].toFixed(2)} spikes/s`;
    oscHover.current = `${layer ? layer.name : y < 0 ? 'White matter' : 'Pia / CSF'}\n${pops}\nMean pyramidal PSP y₁ − y₂ = ${jr.eeg.toFixed(2)} mV`;
  };

  return (
    <>
      <color attach="background" args={['#04060a']} />
      <fog attach="fog" args={['#04060a', 160, 320]} />
      <ambientLight intensity={0.35} />
      <hemisphereLight args={['#9fd8ff', '#1a0f2a', 0.5]} />
      <directionalLight position={[30, 80, 60]} intensity={1.1} />
      <pointLight position={[-40, 30, 40]} intensity={1500} distance={160} color="#3ee0f0" />

      {/* cortical layers: translucent shells, boundary rings */}
      {LAYERS.map((l) => (
        <group key={l.id}>
          <mesh position={[0, depthY((l.top + l.bot) / 2), 0]}>
            <cylinderGeometry args={[RCOL, RCOL, H * (l.bot - l.top), 64, 1, true]} />
            <meshBasicMaterial color={l.color} transparent opacity={0.13} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          <mesh position={[0, depthY(l.top), 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[RCOL, 0.12, 6, 96]} />
            <meshBasicMaterial color="#3a6f86" />
          </mesh>
        </group>
      ))}
      <mesh position={[0, -4, 0]}>
        <cylinderGeometry args={[RCOL, RCOL, 8, 64, 1, true]} />
        <meshBasicMaterial color="#c8d4e0" transparent opacity={0.06} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh position={[0, H / 2, 0]} onPointerMove={onHover} onPointerOut={() => (oscHover.current = null)}>
        <cylinderGeometry args={[RCOL, RCOL, H + 8, 24, 1]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {col.pops.map((p, k) => (
        <mesh key={k} geometry={p.geo} material={mats[k]} />
      ))}
      <points geometry={sparks.g}>
        <pointsMaterial vertexColors size={4.2} map={glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>

      {/* thalamus and thalamocortical afferents */}
      <mesh position={[0, -28, 0]} scale={[9, 4, 6]}>
        <sphereGeometry args={[1, 32, 20]} />
        <meshStandardMaterial color="#d0860a" emissive="#6a3c00" emissiveIntensity={0.7} roughness={0.5} transparent opacity={0.85} />
      </mesh>
      <mesh geometry={thal.tubes}>
        <meshStandardMaterial color="#8a5a10" emissive="#3a2200" roughness={0.6} />
      </mesh>
      <points geometry={thal.g}>
        <pointsMaterial color="#ffcf7a" size={1.6} map={glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <points geometry={apical.g}>
        <pointsMaterial vertexColors size={1.2} map={glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>

      {/* equivalent current dipole */}
      <group position={[RCOL + 9, H * 0.5, 0]}>
        <group ref={dipole}>
          <mesh position={[0, 5, 0]}>
            <cylinderGeometry args={[0.55, 0.55, 10, 12]} />
            <meshBasicMaterial ref={dipoleMat} color="#3ee0f0" />
          </mesh>
          <mesh position={[0, 11.5, 0]}>
            <coneGeometry args={[1.6, 3, 16]} />
            <meshBasicMaterial color="#bdfcff" />
          </mesh>
        </group>
        <mesh>
          <sphereGeometry args={[0.9, 16, 12]} />
          <meshBasicMaterial color="#7f9fb5" />
        </mesh>
      </group>

      {/* CSF, skull, scalp and electrode */}
      <mesh position={[0, H + 1.6, 0]}>
        <cylinderGeometry args={[RCOL + 4, RCOL + 4, 2.4, 64]} />
        <meshPhysicalMaterial color="#4a86e8" transparent opacity={0.18} roughness={0.1} depthWrite={false} />
      </mesh>
      <mesh position={[0, H + 5, 0]}>
        <cylinderGeometry args={[RCOL + 4, RCOL + 4, 4.4, 64]} />
        <meshStandardMaterial color="#e8dcc4" transparent opacity={0.35} roughness={0.8} depthWrite={false} />
      </mesh>
      <mesh position={[0, H + 8.7, 0]}>
        <cylinderGeometry args={[RCOL + 4, RCOL + 4, 3, 64]} />
        <meshStandardMaterial color="#c98b7a" transparent opacity={0.3} roughness={0.7} depthWrite={false} />
      </mesh>
      <mesh position={[0, H + 10.5, 0]}>
        <cylinderGeometry args={[2.2, 2.2, 0.6, 32]} />
        <meshStandardMaterial color="#c9ced6" metalness={0.9} roughness={0.25} />
      </mesh>
      <mesh position={[0, H + 17, 0]}>
        <cylinderGeometry args={[0.15, 0.15, 12.5, 6]} />
        <meshStandardMaterial color="#c9ced6" metalness={0.8} roughness={0.3} />
      </mesh>
      <mesh position={[0, H + 24, 0]}>
        <boxGeometry args={[6, 2.6, 3]} />
        <meshStandardMaterial color="#1b2733" metalness={0.5} roughness={0.4} emissive="#0a2a33" />
      </mesh>

      <EEGTrace ctl={ctl} origin={[32, H + 4, -14]} width={44} height={12} title="EEG proxy y₁ − y₂ (model output, last 4 s)" />
      <mesh geometry={ampWire}>
        <meshStandardMaterial color="#c9ced6" metalness={0.8} roughness={0.3} />
      </mesh>
      <Spectrogram ctl={ctl} origin={[32, 0, 18]} />

      {labels && layerSprites.map((s, i) => <primitive key={i} object={s} />)}
      <primitive object={rateLabel.sprite} />
      <OrbitControls makeDefault enableDamping target={[20, 22, -2]} minDistance={10} maxDistance={320} />
    </>
  );
}

/* ------------------------------------------------------------------ sheet view */

const SW = 70; // sheet extent
const fold = (x: number, z: number) => 6 * Math.sin(x * 0.17 + 0.9 * Math.sin(z * 0.06)) + 1.5 * Math.sin(z * 0.13);

export function SheetView({ ctl, labels }: { ctl: { readonly current: OscCtl }; labels: boolean }) {
  const NV = 110;
  const surf = useMemo(() => {
    const g = new THREE.PlaneGeometry(SW, SW, NV - 1, NV - 1);
    g.rotateX(-Math.PI / 2);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const base = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      p.setY(i, fold(x, z));
    }
    g.computeVertexNormals();
    base.set(p.array as Float32Array);
    const nrm = new Float32Array((g.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3), 3));
    return { g, base, nrm };
  }, []);
  const stats = useRunningStats();
  const ring = useRef<THREE.Mesh>(null);
  const ringT = useRef(10);
  const tmp = useMemo(() => new THREE.Color(), []);
  const vals = useMemo(() => new Float32Array(144), []);
  const sprites = useMemo(() => {
    const t = textSprite('Cortical sheet: 12 × 12 coupled Jansen–Rit columns (click to stimulate)', '#9fdcf0', 0.026);
    t.position.set(0, -12, SW / 2 + 4);
    const a = textSprite('gyrus', '#7f9fb5', 0.022, false);
    a.position.set(-27, 9, SW / 2 + 2);
    const b = textSprite('sulcus', '#7f9fb5', 0.022, false);
    b.position.set(-18, -7, SW / 2 + 2);
    return [t, a, b];
  }, []);

  useFrame((_, dtRaw) => {
    const dt = Math.min(0.05, dtRaw);
    const sh = ctl.current.sheet;
    if (!sh) return;
    let m = 0;
    for (let k = 0; k < sh.n; k++) {
      vals[k] = sh.eeg(k);
      m += vals[k];
    }
    m /= sh.n;
    updateStats(stats, m, dt * 0.6);
    let spread = 0;
    for (let k = 0; k < sh.n; k++) spread += Math.abs(vals[k] - stats.mean);
    spread = Math.max(0.5, spread / sh.n);
    const p = surf.g.getAttribute('position') as THREE.BufferAttribute;
    const c = surf.g.getAttribute('color') as THREE.BufferAttribute;
    const pa = p.array as Float32Array;
    for (let j = 0; j < NV; j++)
      for (let i = 0; i < NV; i++) {
        const vi = j * NV + i;
        // bilinear sample of the 12×12 column grid
        const gx = (i / (NV - 1)) * (sh.nx - 1);
        const gz = (j / (NV - 1)) * (sh.ny - 1);
        const x0 = Math.floor(gx);
        const z0 = Math.floor(gz);
        const x1 = Math.min(sh.nx - 1, x0 + 1);
        const z1 = Math.min(sh.ny - 1, z0 + 1);
        const fx = gx - x0;
        const fz = gz - z0;
        const v =
          (vals[z0 * sh.nx + x0] * (1 - fx) + vals[z0 * sh.nx + x1] * fx) * (1 - fz) + (vals[z1 * sh.nx + x0] * (1 - fx) + vals[z1 * sh.nx + x1] * fx) * fz;
        const u = (v - stats.mean) / (spread * 2.2);
        const d = Math.max(-1.4, Math.min(1.4, u)) * 1.6;
        pa[vi * 3] = surf.base[vi * 3] + surf.nrm[vi * 3] * d;
        pa[vi * 3 + 1] = surf.base[vi * 3 + 1] + surf.nrm[vi * 3 + 1] * d;
        pa[vi * 3 + 2] = surf.base[vi * 3 + 2] + surf.nrm[vi * 3 + 2] * d;
        divergingColor(u, tmp);
        c.setXYZ(vi, tmp.r * 1.3 + 0.03, tmp.g * 1.3 + 0.03, tmp.b * 1.3 + 0.05);
      }
    p.needsUpdate = true;
    c.needsUpdate = true;
    ringT.current += dt;
    if (ring.current) {
      const s = 1 + ringT.current * 14;
      ring.current.scale.set(s, s, s);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - ringT.current * 1.2);
    }
  });

  const colAt = (x: number, z: number) => {
    const sh = ctl.current.sheet!;
    return [Math.round(((x + SW / 2) / SW) * (sh.nx - 1)), Math.round(((z + SW / 2) / SW) * (sh.ny - 1))];
  };
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    const sh = ctl.current.sheet;
    if (!sh) return;
    const [i, j] = colAt(e.point.x, e.point.z);
    sh.stimulate(i, j);
    ringT.current = 0;
    if (ring.current) ring.current.position.set(e.point.x, e.point.y + 0.6, e.point.z);
  };
  const onHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const sh = ctl.current.sheet;
    if (!sh) return;
    const [i, j] = colAt(e.point.x, e.point.z);
    const k = j * sh.nx + i;
    oscHover.current = `Column (${i + 1}, ${j + 1})\ny₁ − y₂ = ${sh.eeg(k).toFixed(2)} mV\nPyramidal rate ${sh.rate[k].toFixed(2)} spikes/s\nClick to deliver a 15 ms input pulse`;
  };

  return (
    <>
      <color attach="background" args={['#04060a']} />
      <ambientLight intensity={0.4} />
      <hemisphereLight args={['#9fd8ff', '#1a0f2a', 0.6]} />
      <directionalLight position={[20, 60, 40]} intensity={1.2} />
      <mesh geometry={surf.g} onClick={onClick} onPointerMove={onHover} onPointerOut={() => (oscHover.current = null)}>
        <meshStandardMaterial vertexColors roughness={0.55} side={THREE.DoubleSide} />
      </mesh>
      {/* white-matter underside */}
      <mesh position={[0, -12, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[SW, SW]} />
        <meshStandardMaterial color="#c8d4e0" transparent opacity={0.08} />
      </mesh>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, -100, 0]}>
        <ringGeometry args={[0.8, 1, 48]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <EEGTrace ctl={ctl} origin={[-30, 22, -42]} width={60} height={10} title="Sheet-average y₁ − y₂ (a distant electrode's view, last 4 s)" />
      {labels && sprites.map((s, i) => <primitive key={i} object={s} />)}
      <OrbitControls makeDefault enableDamping target={[0, 6, -6]} minDistance={10} maxDistance={250} />
    </>
  );
}
