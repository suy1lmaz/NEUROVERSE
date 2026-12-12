import { OrbitControls } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { BrunelNetwork, meanFieldInput, stationaryDensity } from '../../sim/network/brunel';
import { liveLabel, textSprite } from '../activity/sceneKit';
import { netHover } from './netKit';

/**
 * Population-state view (all computed from the running network):
 *  - Left: waterfall of the membrane-potential distribution P(V, t) across all non-refractory
 *    neurons, with the stationary diffusion-approximation density (Brunel 2000) drawn on the front
 *    edge using the measured rates. They agree in the asynchronous state, not in synchronous ones.
 *  - Right: population trajectory in a delay embedding (ν_E(t), ν_E(t − 2 ms), ⟨V⟩_E(t)).
 */

const B = 60; // V bins
const SPAN = 50; // mV shown below θ
const R = 90; // rows
const ROW_DT = 2; // ms model time per row
const X0 = -42;
const X1 = -8;
const Z0 = 12;
const Z1 = -22;
const HY = 14;
// trajectory box
const TX0 = 6;
const TX1 = 30;
const TZ0 = 12;
const TZ1 = -12;
const TY = 20;
const TRAJ = 400;
const LAG = 2;

const xOfBin = (b: number) => X0 + ((b + 0.5) / B) * (X1 - X0);
const zOfRow = (r: number) => Z0 + (r / (R - 1)) * (Z1 - Z0);

function niceCeil(v: number) {
  for (const s of [5, 10, 20, 50, 100, 200, 500, 1000]) if (v <= s) return s;
  return Math.ceil(v / 1000) * 1000;
}

export function PopulationScene({ net, labels }: { net: { readonly current: BrunelNetwork }; labels: boolean }) {
  // ---------- waterfall ----------
  const wf = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(R * B * 3);
    for (let r = 0; r < R; r++)
      for (let b = 0; b < B; b++) {
        const k = r * B + b;
        p[k * 3] = xOfBin(b);
        p[k * 3 + 2] = zOfRow(r);
      }
    const idx: number[] = [];
    for (let r = 0; r < R - 1; r++)
      for (let b = 0; b < B - 1; b++) {
        const a = r * B + b;
        idx.push(a, a + 1, a + B, a + 1, a + B + 1, a + B);
      }
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(R * B * 3), 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3((X0 + X1) / 2, HY / 2, (Z0 + Z1) / 2), 40);
    const front = new THREE.BufferGeometry();
    front.setAttribute('position', new THREE.BufferAttribute(new Float32Array(B * 3), 3));
    const theory = new THREE.BufferGeometry();
    theory.setAttribute('position', new THREE.BufferAttribute(new Float32Array(B * 3), 3));
    return {
      g,
      front,
      theory,
      rows: new Float32Array(R * B),
      ema: new Float32Array(B),
      longAvg: new Float32Array(B),
      inst: new Float32Array(B),
      P: new Float64Array(B),
      pmax: { v: 0.05 },
      lastRowT: { v: -1 },
      lastT: { v: -1 },
      fit: { r: 0, mu: 0, sigma: 0, nu: 0, ok: false, at: 0 },
    };
  }, []);

  // ---------- trajectory ----------
  const tr = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAJ * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAJ * 3), 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3((TX0 + TX1) / 2, TY / 2, 0), 30);
    const shadow = new THREE.BufferGeometry();
    shadow.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAJ * 3), 3));
    shadow.boundingSphere = g.boundingSphere.clone();
    const box = new THREE.BoxGeometry(TX1 - TX0, TY, TZ0 - TZ1);
    box.translate((TX0 + TX1) / 2, TY / 2, (TZ0 + TZ1) / 2);
    return { g, shadow, box: new THREE.EdgesGeometry(box), vmax: { v: 20 }, vlo: { v: 0 }, vhi: { v: 20 } };
  }, []);
  const trLine = useMemo(() => new THREE.Line(tr.g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 })), [tr]);
  const shLine = useMemo(() => new THREE.Line(tr.shadow, new THREE.LineBasicMaterial({ color: '#2a5566', transparent: true, opacity: 0.6 })), [tr]);
  const frontLine = useMemo(() => new THREE.Line(wf.front, new THREE.LineBasicMaterial({ color: '#e8fbff' })), [wf]);
  const theoryLine = useMemo(() => new THREE.Line(wf.theory, new THREE.LineBasicMaterial({ color: '#ff8a7a' })), [wf]);
  const head = useRef<THREE.Mesh>(null);

  // ---------- labels ----------
  const sprites = useMemo(() => {
    const out: THREE.Sprite[] = [];
    const add = (t: string, c: string, p: [number, number, number], h = 0.024) => {
      const s = textSprite(t, c, h);
      s.position.set(...p);
      out.push(s);
    };
    add('Membrane-potential distribution P(V, t), all neurons', '#cfe8f5', [(X0 + X1) / 2, HY + 4, Z1]);
    add('θ threshold', '#ff8a7a', [X1 + 1.5, HY + 1.5, Z1 + 2], 0.022);
    add('now', '#e8fbff', [X1 + 3, 0.5, Z0], 0.02);
    add(`${-R * ROW_DT} ms`, '#8fb3c8', [X1 + 3, 0.5, Z1], 0.02);
    add('white = simulated now · red = diffusion theory', '#ffb8ae', [(X0 + X1) / 2, -3.2, Z0 + 4], 0.022);
    add('Population trajectory (delay embedding)', '#cfe8f5', [(TX0 + TX1) / 2, TY + 4, TZ1]);
    return out;
  }, []);
  const vTicks = useMemo(() => Array.from({ length: 6 }, () => liveLabel(120, 0.02)), []);
  const resetLabel = useMemo(() => liveLabel(200, 0.022), []);
  const fitLabel = useMemo(() => liveLabel(1080, 0.027), []);
  const axX = useMemo(() => liveLabel(300, 0.022), []);
  const axZ = useMemo(() => liveLabel(360, 0.022), []);
  const axY = useMemo(() => liveLabel(300, 0.022), []);
  useEffect(() => {
    fitLabel.sprite.position.set((X0 + X1) / 2, HY + 7, Z1);
    axX.sprite.position.set((TX0 + TX1) / 2, -1.5, TZ0 + 2);
    axZ.sprite.position.set(TX1 + 5, -1.5, (TZ0 + TZ1) / 2);
    axY.sprite.position.set(TX0 - 2, TY + 1.5, TZ0);
  }, [fitLabel, axX, axZ, axY]);

  const resetGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    return g;
  }, []);
  const resetLine = useMemo(() => {
    const l = new THREE.Line(resetGeo, new THREE.LineDashedMaterial({ color: '#cfe8f5', dashSize: 0.8, gapSize: 0.6, transparent: true, opacity: 0.7 }));
    return l;
  }, [resetGeo]);

  const hoverOn = useRef(false);
  const cTmp = useMemo(() => new THREE.Color(), []);

  useFrame(() => {
    const n = net.current;
    const th = n.p.theta;
    const lo = th - SPAN;
    const bw = SPAN / B;

    // instantaneous histogram of non-refractory, non-silenced neurons (density per mV)
    const inst = wf.inst;
    inst.fill(0);
    let active = 0;
    for (let i = 0; i < n.N; i++) {
      if (n.silenced[i]) continue;
      active++;
      if (n.t < n.refUntil[i]) continue;
      const b = Math.floor((n.V[i] - lo) / bw);
      if (b >= 0 && b < B) inst[b]++;
    }
    const norm = 1 / (Math.max(1, active) * bw);
    const dtM = wf.lastT.v < 0 ? ROW_DT : Math.max(0, n.t - wf.lastT.v);
    const reset = wf.lastT.v < 0 || n.t < wf.lastT.v;
    wf.lastT.v = n.t;
    const a = reset ? 1 : 1 - Math.exp(-dtM / 2);
    const aL = reset ? 1 : 1 - Math.exp(-dtM / 100);
    let hmax = 0;
    for (let b = 0; b < B; b++) {
      const d = inst[b] * norm;
      wf.ema[b] += (d - wf.ema[b]) * a;
      wf.longAvg[b] += (d - wf.longAvg[b]) * aL;
      hmax = Math.max(hmax, wf.ema[b]);
    }

    // push rows every ROW_DT ms of model time
    if (reset) wf.lastRowT.v = n.t;
    let pushed = false;
    while (n.t - wf.lastRowT.v >= ROW_DT) {
      wf.rows.copyWithin(B, 0, (R - 1) * B);
      wf.rows.set(wf.ema, 0);
      wf.lastRowT.v += ROW_DT;
      pushed = true;
      if (n.t - wf.lastRowT.v > ROW_DT * R) wf.lastRowT.v = n.t;
    }

    // theory every ~250 ms of wall time
    const now = performance.now();
    if (now - wf.fit.at > 250 && n.rateE.length > 50) {
      wf.fit.at = now;
      const r = n.meanRate(200);
      const { mu, sigma } = meanFieldInput(n.p, n.CE, n.CI, r.E, r.I);
      const nu = (r.E * n.NE + r.I * n.NI) / n.N;
      const Vc = Array.from({ length: B }, (_, b) => lo + (b + 0.5) * bw);
      wf.P.set(stationaryDensity({ mu, sigma, theta: th, Vr: n.p.Vr, nu0Hz: nu, tauM: n.p.tauM }, Vc));
      // shape agreement (Pearson r) between long-average histogram and theory
      let mh = 0;
      let mp = 0;
      for (let b = 0; b < B; b++) {
        mh += wf.longAvg[b] / B;
        mp += wf.P[b] / B;
      }
      let sxy = 0;
      let sxx = 0;
      let syy = 0;
      for (let b = 0; b < B; b++) {
        sxy += (wf.longAvg[b] - mh) * (wf.P[b] - mp);
        sxx += (wf.longAvg[b] - mh) ** 2;
        syy += (wf.P[b] - mp) ** 2;
      }
      wf.fit = { r: sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0, mu, sigma, nu, ok: nu > 0.2, at: now };
    }
    let pmaxT = 0;
    for (let b = 0; b < B; b++) pmaxT = Math.max(pmaxT, wf.P[b]);
    wf.pmax.v += (Math.max(0.01, hmax, wf.fit.ok ? pmaxT : 0) - wf.pmax.v) * 0.05;
    const ys = HY / wf.pmax.v;

    if (pushed || reset) {
      const p = (wf.g.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
      const c = (wf.g.getAttribute('color') as THREE.BufferAttribute).array as Float32Array;
      for (let r = 0; r < R; r++) {
        const fade = 1 - (r / R) * 0.6;
        for (let b = 0; b < B; b++) {
          const k = r * B + b;
          const u = Math.min(1.3, wf.rows[k] * ys / HY);
          p[k * 3 + 1] = u * HY;
          cTmp.setRGB(0.02 + 0.8 * u * u, 0.1 + 0.75 * u, 0.16 + 0.75 * u).multiplyScalar(fade);
          c[k * 3] = cTmp.r;
          c[k * 3 + 1] = cTmp.g;
          c[k * 3 + 2] = cTmp.b;
        }
      }
      (wf.g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (wf.g.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
      wf.g.computeVertexNormals();
    }
    const fp = wf.front.getAttribute('position') as THREE.BufferAttribute;
    const tp = wf.theory.getAttribute('position') as THREE.BufferAttribute;
    for (let b = 0; b < B; b++) {
      fp.setXYZ(b, xOfBin(b), Math.min(1.3 * HY, wf.ema[b] * ys) + 0.05, Z0 + 0.2);
      tp.setXYZ(b, xOfBin(b), Math.min(1.3 * HY, wf.P[b] * ys) + 0.08, Z0 + 0.5);
    }
    fp.needsUpdate = true;
    tp.needsUpdate = true;
    theoryLine.visible = wf.fit.ok;

    // reset potential marker + V ticks
    const xv = (v: number) => X0 + ((v - lo) / SPAN) * (X1 - X0);
    const rp = resetGeo.getAttribute('position') as THREE.BufferAttribute;
    rp.setXYZ(0, xv(n.p.Vr), 0.05, Z0 + 0.6);
    rp.setXYZ(1, xv(n.p.Vr), 0.05, Z1);
    rp.needsUpdate = true;
    resetLine.computeLineDistances();
    resetLabel.sprite.position.set(xv(n.p.Vr), -1.4, Z1 - 1);
    resetLabel.draw(`V_r = ${n.p.Vr} mV`, '#cfe8f5', '#4a7488');
    vTicks.forEach((t, k) => {
      const v = lo + k * 10;
      t.sprite.position.set(xv(v), -1.2, Z0 + 1.6);
      t.draw(`${v} mV`, '#8fb3c8', '#24414f');
    });
    fitLabel.draw(
      wf.fit.ok
        ? `theory μ = ${wf.fit.mu.toFixed(1)} mV · σ = ${wf.fit.sigma.toFixed(1)} mV · ν₀ = ${wf.fit.nu.toFixed(1)} Hz · shape match r = ${wf.fit.r.toFixed(2)}`
        : 'theory: waiting for a non-zero firing rate',
      '#ffd2cc',
      wf.fit.r > 0.9 ? '#3ee0a0' : '#ff8a7a',
    );

    // trajectory
    const nb = n.rateE.length;
    const cnt = Math.min(TRAJ, nb - LAG - 3);
    if (head.current) head.current.visible = cnt > 1;
    tr.g.setDrawRange(TRAJ - Math.max(0, cnt), Math.max(0, cnt));
    tr.shadow.setDrawRange(TRAJ - Math.max(0, cnt), Math.max(0, cnt));
    if (cnt > 1) {
      const sm = (k: number) => (n.rateE[k] + n.rateE[k - 1] + n.rateE[k - 2]) / 3;
      let mx = 0;
      let vlo = Infinity;
      let vhi = -Infinity;
      for (let j = nb - cnt; j < nb; j++) {
        mx = Math.max(mx, sm(j));
        vlo = Math.min(vlo, n.meanV[j]);
        vhi = Math.max(vhi, n.meanV[j]);
      }
      tr.vmax.v = niceCeil(Math.max(5, mx));
      const l = Math.floor(vlo / 2) * 2;
      const h = Math.max(l + 4, Math.ceil(vhi / 2) * 2);
      tr.vlo.v += (l - tr.vlo.v) * 0.1;
      tr.vhi.v += (h - tr.vhi.v) * 0.1;
      const pp = tr.g.getAttribute('position') as THREE.BufferAttribute;
      const cc = tr.g.getAttribute('color') as THREE.BufferAttribute;
      const sp = tr.shadow.getAttribute('position') as THREE.BufferAttribute;
      for (let q = TRAJ - cnt; q < TRAJ; q++) {
        const j = nb - TRAJ + q;
        const x = TX0 + Math.min(1, sm(j) / tr.vmax.v) * (TX1 - TX0);
        const z = TZ0 + Math.min(1, sm(j - LAG) / tr.vmax.v) * (TZ1 - TZ0);
        const y = Math.max(0, Math.min(1, (n.meanV[j] - tr.vlo.v) / (tr.vhi.v - tr.vlo.v))) * TY;
        pp.setXYZ(q, x, y, z);
        sp.setXYZ(q, x, 0.02, z);
        const f = q / TRAJ;
        cc.setXYZ(q, 0.05 + 0.6 * f * f, 0.15 + 0.8 * f, 0.22 + 0.75 * f);
        if (q === TRAJ - 1) head.current?.position.set(x, y, z);
      }
      pp.needsUpdate = true;
      cc.needsUpdate = true;
      sp.needsUpdate = true;
      axX.draw(`ν_E(t): 0 – ${tr.vmax.v} Hz →`, '#5fe6f5', '#24414f');
      axZ.draw(`ν_E(t − ${LAG} ms): 0 – ${tr.vmax.v} Hz →`, '#5fe6f5', '#24414f');
      axY.draw(`⟨V⟩_E: ${tr.vlo.v.toFixed(0)} – ${tr.vhi.v.toFixed(0)} mV ↑`, '#5fe6f5', '#24414f');
    }
    if (!hoverOn.current && netHover.current?.startsWith('P(V')) netHover.current = null;
  });

  return (
    <>
      <color attach="background" args={['#04060a']} />
      <ambientLight intensity={0.6} />
      <directionalLight position={[-10, 30, 20]} intensity={1.4} />
      <mesh
        geometry={wf.g}
        onPointerMove={(e) => {
          e.stopPropagation();
          const n = net.current;
          const b = Math.max(0, Math.min(B - 1, Math.floor(((e.point.x - X0) / (X1 - X0)) * B)));
          const r = Math.max(0, Math.min(R - 1, Math.round(((e.point.z - Z0) / (Z1 - Z0)) * (R - 1))));
          const v = n.p.theta - SPAN + (b + 0.5) * (SPAN / B);
          hoverOn.current = true;
          netHover.current = `P(V) at V ≈ ${v.toFixed(1)} mV, ${r * ROW_DT} ms ago\n= ${(wf.rows[r * B + b] * 100).toFixed(2)} % of neurons per mV`;
        }}
        onPointerOut={() => {
          hoverOn.current = false;
          netHover.current = null;
        }}
      >
        <meshLambertMaterial vertexColors side={THREE.DoubleSide} transparent opacity={0.92} />
      </mesh>
      <primitive object={frontLine} />
      <primitive object={theoryLine} />
      <primitive object={resetLine} />
      <mesh position={[X1 + 0.3, HY / 2, (Z0 + Z1) / 2]} rotation={[0, Math.PI / 2, 0]} raycast={() => null}>
        <planeGeometry args={[Z0 - Z1, HY]} />
        <meshBasicMaterial color="#ff5a4a" transparent opacity={0.12} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <gridHelper args={[X1 - X0, 10, '#173544', '#0d1f2a']} position={[(X0 + X1) / 2, -0.02, (Z0 + Z1) / 2]} scale={[1, 1, (Z0 - Z1) / (X1 - X0)]} />
      <lineSegments geometry={tr.box} raycast={() => null}>
        <lineBasicMaterial color="#24414f" />
      </lineSegments>
      <primitive object={shLine} />
      <primitive object={trLine} />
      <mesh ref={head} raycast={() => null}>
        <sphereGeometry args={[0.5, 16, 12]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      {labels && sprites.map((s, i) => <primitive key={i} object={s} />)}
      {vTicks.map((t, i) => (
        <primitive key={`t${i}`} object={t.sprite} />
      ))}
      <primitive object={resetLabel.sprite} />
      <primitive object={fitLabel.sprite} />
      <primitive object={axX.sprite} />
      <primitive object={axZ.sprite} />
      <primitive object={axY.sprite} />
      <OrbitControls makeDefault enableDamping target={[-6, 6, -4]} minDistance={8} maxDistance={180} />
    </>
  );
}
