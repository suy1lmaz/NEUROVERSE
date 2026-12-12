import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ReceptorState, SynapseSim, nmdaUnblocked } from '../../sim/synapse/synapse';
import { TransmitterParams } from '../../sim/synapse/transmitters';
import { glowTexture, liveLabel, textSprite } from '../activity/sceneKit';
import { AZ_R, LEAF, NM_PER_UNIT, POST_Y, PRE_Y, SynCam } from './synapseLayout';

/**
 * Model-driven overlays for the synapse ultrastructure scene.
 *  - Ca²⁺ nanodomains: glow size/brightness ∝ [Ca²⁺] at the release sites; residual Ca²⁺ fills the bouton.
 *  - Ion flux through open postsynaptic channels: particle rate ∝ |I| of each receptor type, direction
 *    and ion species from the sign of the current and the reversal potential.
 *  - NMDA Mg²⁺ block: fraction of pores plugged = 1 − unblocked(V_post, [Mg²⁺]o).
 *  - Second messengers: particle density ∝ GPCR messenger activation.
 *  - Cleft / extrasynaptic glow ∝ log concentration of the well-mixed compartments.
 */

type Sim = { readonly current: SynapseSim };
type OrbitImpl = { target: THREE.Vector3; update: () => void };
export type RLayout = { r: ReceptorState; pts: THREE.Vector3[] }[];

/* ---------------------------------------------------------------- Ca²⁺ nanodomains */

export function CaNanodomains({ sim }: { sim: Sim }) {
  const domains = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2;
        const s = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: glowTexture(), color: '#fff2b0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
        );
        s.position.set(Math.cos(a) * (AZ_R + 0.4), PRE_Y + LEAF + 0.35, Math.sin(a) * (AZ_R + 0.4));
        s.raycast = () => null;
        return s;
      }),
    [],
  );
  const residual = useMemo(() => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffe9a0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.set(0, PRE_Y + 3.8, 0);
    s.scale.setScalar(9);
    s.raycast = () => null;
    return s;
  }, []);
  useFrame(() => {
    const s = sim.current;
    const u = Math.min(1, s.caLocal / 60);
    for (const d of domains) {
      d.scale.setScalar(0.4 + 2.4 * u);
      (d.material as THREE.SpriteMaterial).opacity = Math.min(0.9, s.caLocal / 25);
    }
    (residual.material as THREE.SpriteMaterial).opacity = Math.min(0.35, s.caRes * 0.5);
  });
  return (
    <>
      {domains.map((d, i) => (
        <primitive key={i} object={d} />
      ))}
      <primitive object={residual} />
    </>
  );
}

/* ---------------------------------------------------------------- cleft glow */

export function CleftGlow({ sim, color }: { sim: Sim; color: string }) {
  const cleft = useRef<THREE.MeshBasicMaterial>(null);
  const halo = useRef<THREE.MeshBasicMaterial>(null);
  const logU = (c: number, lo: number) => Math.max(0, Math.min(1, (Math.log10(Math.max(c, 1e-12)) - lo) / 4));
  useFrame(() => {
    const s = sim.current;
    if (cleft.current) cleft.current.opacity = 0.32 * logU(s.Tc, -4);
    if (halo.current) halo.current.opacity = 0.16 * logU(s.Te, -6);
  });
  return (
    <>
      <mesh position={[0, 0, 0]} raycast={() => null}>
        <cylinderGeometry args={[AZ_R + 1.4, AZ_R + 1.4, PRE_Y - POST_Y - 0.15, 48]} />
        <meshBasicMaterial ref={cleft} color={color} transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0, 0]} raycast={() => null}>
        <cylinderGeometry args={[9, 9, 7, 48, 1, true]} />
        <meshBasicMaterial ref={halo} color={color} transparent opacity={0} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </>
  );
}

/* ---------------------------------------------------------------- ion flux */

const ION_COLORS = { Na: new THREE.Color('#ffb347'), K: new THREE.Color('#ff6b9d'), Cl: new THREE.Color('#7dff9a'), Ca: new THREE.Color('#ffffff') };
type Ion = keyof typeof ION_COLORS;
const MAXI = 900;
/** 1 particle per this many pA·ms (4 fC ≈ 25 000 monovalent ions). */
export const PA_MS_PER_PARTICLE = 4;

function ionFor(r: ReceptorState): { ion: Ion; inward: boolean } | null {
  const p = r.p;
  if (p.kind === 'gpcr-messenger' || Math.abs(r.I) < 1e-3) return null;
  if (p.kind === 'gpcr-girk') return { ion: 'K', inward: r.I < 0 };
  if (p.Erev < -40) return { ion: 'Cl', inward: r.I > 0 }; // Cl⁻ influx = outward current
  if (r.I < 0) return { ion: p.mgBlock && Math.random() < 0.12 ? 'Ca' : 'Na', inward: true };
  return { ion: 'K', inward: false };
}

export function IonFlux({ sim, layout }: { sim: Sim; layout: RLayout }) {
  const P = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXI * 3).fill(1e4), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXI * 3), 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, POST_Y, 0), 20);
    return { g, vel: new Float32Array(MAXI * 3), life: new Float32Array(MAXI), base: new Float32Array(MAXI * 3), next: 0, lastT: -1, acc: new Float32Array(8) };
  }, []);
  useFrame((_, dt) => {
    const s = sim.current;
    const dtM = P.lastT < 0 || s.t < P.lastT ? 0 : Math.min(50, s.t - P.lastT);
    P.lastT = s.t;
    const pos = (P.g.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const col = (P.g.getAttribute('color') as THREE.BufferAttribute).array as Float32Array;
    layout.forEach((rl, k) => {
      const io = ionFor(rl.r);
      if (!io) return;
      P.acc[k] += (Math.abs(rl.r.I) * dtM) / PA_MS_PER_PARTICLE;
      let n = Math.min(40, Math.floor(P.acc[k]));
      P.acc[k] -= n;
      if (P.acc[k] > 40) P.acc[k] = 0;
      while (n-- > 0) {
        const i = P.next;
        P.next = (P.next + 1) % MAXI;
        const ion = ionFor(rl.r)!;
        const q = rl.pts[Math.floor(Math.random() * rl.pts.length)];
        const y0 = ion.inward ? POST_Y + 0.7 : POST_Y - 0.6;
        pos[i * 3] = q.x + (Math.random() - 0.5) * 0.15;
        pos[i * 3 + 1] = y0;
        pos[i * 3 + 2] = q.z + (Math.random() - 0.5) * 0.15;
        const a = Math.random() * Math.PI * 2;
        const sp = 0.4 + Math.random() * 0.6;
        P.vel[i * 3] = Math.cos(a) * sp * 0.4;
        P.vel[i * 3 + 1] = (ion.inward ? -1 : 1) * (2 + Math.random() * 1.2);
        P.vel[i * 3 + 2] = Math.sin(a) * sp * 0.4;
        P.life[i] = 1.1;
        const c = ION_COLORS[ion.ion];
        P.base.set([c.r, c.g, c.b], i * 3);
      }
    });
    for (let i = 0; i < MAXI; i++) {
      if (P.life[i] <= 0) {
        pos[i * 3 + 1] = 1e4;
        continue;
      }
      P.life[i] -= dt;
      // fast through the pore, then diffusing and spreading
      const yv = P.vel[i * 3 + 1];
      P.vel[i * 3 + 1] = yv * (1 - dt * 1.6);
      P.vel[i * 3] += (Math.random() - 0.5) * 6 * dt;
      P.vel[i * 3 + 2] += (Math.random() - 0.5) * 6 * dt;
      pos[i * 3] += P.vel[i * 3] * dt;
      pos[i * 3 + 1] += P.vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt;
      const f = Math.max(0, Math.min(1, P.life[i] / 0.5));
      col[i * 3] = P.base[i * 3] * f;
      col[i * 3 + 1] = P.base[i * 3 + 1] * f;
      col[i * 3 + 2] = P.base[i * 3 + 2] * f;
    }
    (P.g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (P.g.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  });
  return (
    <points geometry={P.g} raycast={() => null}>
      <pointsMaterial vertexColors size={0.27} map={glowTexture()} transparent blending={THREE.AdditiveBlending} depthWrite={false} />
    </points>
  );
}

/* ---------------------------------------------------------------- NMDA Mg²⁺ block */

export function MgBlock({ sim, layout }: { sim: Sim; layout: RLayout }) {
  const pts = useMemo(() => layout.filter((l) => l.r.p.mgBlock).flatMap((l) => l.pts), [layout]);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const y = useMemo(() => new Float32Array(pts.length).fill(POST_Y + 0.05), [pts]);
  const o = useMemo(() => new THREE.Object3D(), []);
  useFrame((_, dt) => {
    const m = mesh.current;
    if (!m || !pts.length) return;
    const s = sim.current;
    const blocked = 1 - nmdaUnblocked(s.Vpost, s.cfg.mgOut);
    pts.forEach((p, k) => {
      const plugged = (k + 0.5) / pts.length < blocked;
      const ty = plugged ? POST_Y + 0.05 : POST_Y + 1.0 + ((k * 0.37) % 0.3);
      y[k] += (ty - y[k]) * Math.min(1, dt * 5);
      o.position.set(p.x + (plugged ? 0 : Math.sin(k * 2.1) * 0.25), y[k], p.z + (plugged ? 0 : Math.cos(k * 2.1) * 0.25));
      o.scale.setScalar(s.cfg.mgOut > 0 ? 1 : 0.0001);
      o.updateMatrix();
      m.setMatrixAt(k, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  if (!pts.length) return null;
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, pts.length]} raycast={() => null}>
      <sphereGeometry args={[0.12, 12, 8]} />
      <meshStandardMaterial color="#b6ff5a" emissive="#6a9a20" emissiveIntensity={0.8} />
    </instancedMesh>
  );
}

/* ---------------------------------------------------------------- second messengers */

const MAXM = 400;
export function Messenger({ layout }: { sim: Sim; layout: RLayout }) {
  const src = useMemo(() => layout.filter((l) => l.r.p.kind === 'gpcr-messenger'), [layout]);
  const P = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXM * 3).fill(1e4), 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, POST_Y - 3, 0), 20);
    return { g, life: new Float32Array(MAXM), next: 0, acc: 0 };
  }, []);
  useFrame((_, dt) => {
    if (!src.length) return;
    const pos = (P.g.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    for (const rl of src) {
      P.acc += rl.r.out * dt * 60;
      while (P.acc >= 1) {
        P.acc -= 1;
        const i = P.next;
        P.next = (P.next + 1) % MAXM;
        const q = rl.pts[Math.floor(Math.random() * rl.pts.length)];
        pos.set([q.x, POST_Y - 0.6, q.z], i * 3);
        P.life[i] = 2.5;
      }
    }
    for (let i = 0; i < MAXM; i++) {
      if (P.life[i] <= 0) {
        pos[i * 3 + 1] = 1e4;
        continue;
      }
      P.life[i] -= dt;
      pos[i * 3] += ((Math.random() - 0.5) * 3 - pos[i * 3] * 0.3) * dt;
      pos[i * 3 + 1] += ((Math.random() - 0.5) * 3 - 0.8) * dt;
      pos[i * 3 + 2] += ((Math.random() - 0.5) * 3 - pos[i * 3 + 2] * 0.3) * dt;
      if (pos[i * 3 + 1] < POST_Y - 5) pos[i * 3 + 1] = POST_Y - 5;
    }
    (P.g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  });
  if (!src.length) return null;
  return (
    <points geometry={P.g} raycast={() => null}>
      <pointsMaterial color="#ffd166" size={0.22} map={glowTexture()} transparent blending={THREE.AdditiveBlending} depthWrite={false} />
    </points>
  );
}

/* ---------------------------------------------------------------- labels */

const fmtC = (c: number) => (c >= 0.01 ? c.toFixed(c >= 1 ? 2 : 3) : c > 0 ? c.toExponential(1) : '0');

export function SynLabels({
  sim,
  tx,
  labels,
  glial,
  layout,
  coarse,
}: {
  sim: Sim;
  tx: TransmitterParams;
  labels: boolean;
  glial: boolean;
  layout: RLayout;
  coarse: boolean;
}) {
  const statics = useMemo(() => {
    const out: THREE.Sprite[] = [];
    const add = (t: string, c: string, p: [number, number, number], h = 0.022, big = false) => {
      const s = textSprite(t, c, h);
      s.position.set(...p);
      s.userData.coarse = big;
      out.push(s);
    };
    add('Axon (presynaptic neuron)', '#7fd6e8', [14, PRE_Y + 32, -8], 0.024, true);
    add('Presynaptic bouton', '#7fd6e8', [-7.6, PRE_Y + 4.2, 0], 0.022, true);
    add('Mitochondrion (ATP)', '#f0a070', [-3.6, PRE_Y + 6.9, 2.4]);
    add('Reserve pool (synapsin-tethered)', tx.color, [3.2, PRE_Y + 9.6, 1.5]);
    add('Docked vesicles · readily releasable pool', tx.color, [-6.4, PRE_Y + 2.0, 3.2]);
    add('Ca²⁺ channels + nanodomains', '#fff2b0', [AZ_R + 3.2, PRE_Y + 1.2, 2.5]);
    add('Synaptic cleft (~20 nm; drawn ~8× wider)', '#cfe8f5', [-9.5, 0, 0]);
    add('Neurexin–neuroligin adhesion', '#38e1c8', [AZ_R + 3.4, 0, -3]);
    add('Postsynaptic density + CaMKII', '#b9a6ff', [-7, POST_Y - 2.2, 1]);
    add('Dendritic spine', '#b9a6ff', [-7.4, POST_Y - 5.2, 0], 0.022, true);
    add('Dendrite shaft (postsynaptic neuron)', '#b9a6ff', [-24, POST_Y - 12, 3], 0.024, true);
    if (glial) add('Astrocyte process', '#5fd68a', [-8.5, 4.6, -4.5], 0.022, true);
    for (const rl of layout) {
      const p = rl.pts[0];
      const extra = rl.r.p.kind === 'ionotropic' ? '' : rl.r.p.kind === 'gpcr-girk' ? ' (GPCR → K⁺)' : ' (GPCR → 2nd messenger)';
      add(`${rl.r.p.name}${extra}`, '#e6f4fa', [p.x * 1.35 + 1.5, POST_Y - 1.0, p.z * 1.35 + 1.5], 0.02);
    }
    if (layout.some((l) => l.r.p.mgBlock)) add('Mg²⁺ (NMDA pore block)', '#b6ff5a', [2.5, POST_Y + 1.6, 3.6], 0.02);
    if (layout.some((l) => l.r.p.kind === 'gpcr-messenger')) add('cAMP / IP₃ (2nd messenger)', '#ffd166', [3, POST_Y - 4.2, 3], 0.02);
    const sb = textSprite(`${Math.round(1.5 * NM_PER_UNIT)} nm`, '#cfe8f5', 0.02, false);
    sb.position.set(-9.25, POST_Y - 8.4, 6);
    out.push(sb);
    return out;
  }, [tx.color, glial, layout]);
  const scaleBar = useMemo(() => {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-10, POST_Y - 9, 6), new THREE.Vector3(-8.5, POST_Y - 9, 6)]);
    return new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#cfe8f5' }));
  }, []);
  const pre = useMemo(() => liveLabel(620, 0.026), []);
  const cleft = useMemo(() => liveLabel(720, 0.026), []);
  const post = useMemo(() => liveLabel(620, 0.026), []);
  useEffect(() => {
    pre.sprite.position.set(8, PRE_Y + 8, 0);
    cleft.sprite.position.set(11, 0.2, 0);
    post.sprite.position.set(9, POST_Y - 6, 0);
  }, [pre, cleft, post]);
  useFrame(() => {
    const s = sim.current;
    pre.draw(`V_pre ${s.pre.V.toFixed(0)} mV · [Ca²⁺] ${(s.caLocal + s.caRes).toFixed(1)} µM`, '#ffe9a0', '#d0a040');
    cleft.draw(`[${tx.short}] cleft ${fmtC(s.Tc)} mM · extrasynaptic ${fmtC(s.Te)} mM`, '#e6f4fa', tx.color);
    post.draw(`V_post ${s.Vpost.toFixed(1)} mV · I_syn ${s.Isyn.toFixed(1)} pA`, '#e4d4ff', '#8b6cf0');
  });
  return (
    <>
      {labels && statics.filter((s) => !coarse || s.userData.coarse).map((s, i) => <primitive key={i} object={s} />)}
      {labels && !coarse && <primitive object={scaleBar} />}
      {!coarse && <primitive object={pre.sprite} />}
      {!coarse && <primitive object={cleft.sprite} />}
      {!coarse && <primitive object={post.sprite} />}
    </>
  );
}

/* ---------------------------------------------------------------- camera presets */

const PRESETS: Record<SynCam, { p: [number, number, number]; t: [number, number, number] }> = {
  overview: { p: [11, 4, 17], t: [0, 1.2, 0] },
  activezone: { p: [3.8, PRE_Y + 2.4, 6.2], t: [0, PRE_Y + 0.6, 0] },
  cleft: { p: [8.5, 0.15, 3], t: [0, 0, 0] },
  post: { p: [3, POST_Y - 6.5, 6.5], t: [0, POST_Y - 0.5, 0] },
  context: { p: [30, 12, 44], t: [3, 6, -3] },
};

export function CameraRig({ mode, nonce }: { mode: SynCam; nonce: number }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as OrbitImpl | null;
  const anim = useRef<{ fp: THREE.Vector3; ft: THREE.Vector3; tp: THREE.Vector3; tt: THREE.Vector3; k: number } | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (!controls) return;
    if (first.current) {
      first.current = false;
      if (mode === 'overview') return;
    }
    const pr = PRESETS[mode];
    anim.current = { fp: camera.position.clone(), ft: controls.target.clone(), tp: new THREE.Vector3(...pr.p), tt: new THREE.Vector3(...pr.t), k: 0 };
  }, [mode, nonce, controls, camera]);
  useFrame((_, dt) => {
    const a = anim.current;
    if (!a || !controls) return;
    a.k = Math.min(1, a.k + dt / 0.9);
    const e = a.k < 0.5 ? 2 * a.k * a.k : 1 - (-2 * a.k + 2) ** 2 / 2;
    camera.position.lerpVectors(a.fp, a.tp, e);
    controls.target.lerpVectors(a.ft, a.tt, e);
    controls.update();
    if (a.k >= 1) anim.current = null;
  });
  return null;
}
