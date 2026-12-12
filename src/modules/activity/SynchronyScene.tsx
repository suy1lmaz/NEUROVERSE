import { OrbitControls } from '@react-three/drei';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Kuramoto } from '../../sim/activity/kuramoto';
import { glowTexture, liveLabel, seeded, textSprite } from './sceneKit';

/**
 * 3D view of the Kuramoto model — every position and flash is computed from the model state.
 *
 * Phase cylinder: oscillator i sits at angle θ_i − 2π f₀ t (a frame rotating at the mean
 * frequency, so a locked cluster stands still) and at height ∝ its natural-frequency
 * deviation (ω_i − ω₀). Locked oscillators line up into a vertical stripe; drifting ones
 * circulate above and below it. The white arrow is the order parameter R e^{iψ} in the same frame.
 *
 * Firefly population: the same oscillators placed (arbitrarily) in a cluster; each flashes
 * when its phase crosses 0 — i.e. when that unit "fires". The halo brightness is the mean field R cos ψ.
 */

export const syncHover: { current: string | null } = { current: null };

const RC = 9;
const HY = 5; // height per σ of frequency deviation
const T = 26; // trail length (frames)
const FX = 30; // x of the firefly cluster

export function SynchronyScene({ k: kRef, labels }: { k: { readonly current: Kuramoto }; labels: boolean }) {
  const k0 = kRef.current;
  const N = k0.theta.length;
  const glow = useMemo(glowTexture, []);

  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(new THREE.SphereGeometry(0.38, 12, 8), new THREE.MeshStandardMaterial({ roughness: 0.35, emissive: '#ffffff', emissiveIntensity: 0.25 }), N);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    m.frustumCulled = false;
    return m;
  }, [N]);
  const trails = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * (T - 1) * 2 * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * (T - 1) * 2 * 3), 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    l.frustumCulled = false;
    return { l, hist: new Float32Array(N * T * 3), filled: 0 };
  }, [N]);

  const flies = useMemo(() => {
    const rnd = seeded(13);
    const pos: number[] = [];
    for (let i = 0; i < N; i++) {
      const v = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(8 * Math.cbrt(rnd()));
      pos.push(FX + v.x, v.y, v.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const bodies = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshStandardMaterial({ color: '#2a5a6c', roughness: 0.6, emissive: '#0c2630' }), N);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < N; i++) {
      m4.makeTranslation(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      bodies.setMatrixAt(i, m4);
    }
    return { g, bodies, flash: new Float32Array(N), prev: new Float64Array(k0.theta) };
  }, [N, k0]);
  const halo = useRef<THREE.MeshBasicMaterial>(null);
  const arrow = useRef<THREE.Group>(null);
  const rRing = useRef<THREE.Mesh>(null);
  const info = useMemo(() => liveLabel(520, 0.026), []);
  useMemo(() => info.sprite.position.set(0, -HY * 2.6 - 4, 0), [info]);

  const staticLabels = useMemo(() => {
    const out: THREE.Sprite[] = [];
    const add = (t: string, c: string, p: [number, number, number]) => {
      const s = textSprite(t, c, 0.026);
      s.position.set(...p);
      out.push(s);
    };
    add('Phase cylinder (frame rotating at f₀)', '#9fdcf0', [0, HY * 2.6 + 1.5, 0]);
    add('faster than f₀ ↑', '#7ff3ff', [-RC - 4, HY * 2, 0]);
    add('slower than f₀ ↓', '#c4b5fd', [-RC - 4, -HY * 2, 0]);
    add('Same oscillators as a population: flash = phase crosses 0', '#9fdcf0', [FX, 12, 0]);
    return out;
  }, []);

  const tmp = useMemo(() => new THREE.Color(), []);
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const fast = useMemo(() => new THREE.Color('#3ee0f0'), []);
  const slow = useMemo(() => new THREE.Color('#a78bfa'), []);
  const mid = useMemo(() => new THREE.Color('#dfefff'), []);

  useFrame((_, dtRaw) => {
    const dt = Math.min(0.05, dtRaw);
    const k = kRef.current;
    if (k.theta.length !== N) return;
    const w0 = 2 * Math.PI * k.p.f0;
    const frame = w0 * k.t;
    const sig = 2 * Math.PI * Math.max(0.05, k.p.sigmaHz);
    const h = trails.hist;
    // shift trail history
    h.copyWithin(N * 3, 0, N * (T - 1) * 3);
    for (let i = 0; i < N; i++) {
      const phi = k.theta[i] - frame;
      const dev = Math.max(-2.6, Math.min(2.6, (k.omega[i] - w0) / sig));
      const x = Math.cos(phi) * RC;
      const z = -Math.sin(phi) * RC;
      const y = dev * HY;
      m4.makeTranslation(x, y, z);
      mesh.setMatrixAt(i, m4);
      const u = Math.min(1, Math.abs(dev) / 2);
      tmp.copy(mid).lerp(dev >= 0 ? fast : slow, 0.35 + 0.65 * u);
      mesh.setColorAt(i, tmp);
      h[i * 3] = x;
      h[i * 3 + 1] = y;
      h[i * 3 + 2] = z;
    }
    trails.filled = Math.min(T, trails.filled + 1);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;

    const tp = trails.l.geometry.getAttribute('position') as THREE.BufferAttribute;
    const tc = trails.l.geometry.getAttribute('color') as THREE.BufferAttribute;
    const pa = tp.array as Float32Array;
    const ca = tc.array as Float32Array;
    let o = 0;
    for (let i = 0; i < N; i++) {
      const dev = (k.omega[i] - w0) / sig;
      const base = dev >= 0 ? fast : slow;
      for (let s = 0; s < T - 1; s++) {
        const a = (s * N + i) * 3;
        const b = ((s + 1) * N + i) * 3;
        const valid = s + 1 < trails.filled && Math.hypot(h[a] - h[b], h[a + 2] - h[b + 2]) < RC * 0.8; // skip wrap jumps
        const f = valid ? (1 - s / (T - 1)) * 0.55 : 0;
        pa[o] = h[a];
        pa[o + 1] = h[a + 1];
        pa[o + 2] = h[a + 2];
        pa[o + 3] = h[b];
        pa[o + 4] = h[b + 1];
        pa[o + 5] = h[b + 2];
        ca[o] = ca[o + 3] = base.r * f;
        ca[o + 1] = ca[o + 4] = base.g * f;
        ca[o + 2] = ca[o + 5] = base.b * f;
        o += 6;
      }
    }
    tp.needsUpdate = true;
    tc.needsUpdate = true;

    // order parameter in the rotating frame
    if (arrow.current) {
      arrow.current.rotation.y = k.psi - frame;
      arrow.current.scale.set(Math.max(0.02, k.R), 1, 1);
    }
    if (rRing.current) rRing.current.scale.setScalar(Math.max(0.02, k.R));

    // fireflies: flash at phase crossings of 0 (2π)
    const fc = flies.g.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < N; i++) {
      const prev = flies.prev[i];
      const cur = k.theta[i];
      if (prev - cur > Math.PI) flies.flash[i] = 1; // wrapped forward through 2π → 0
      flies.prev[i] = cur;
      flies.flash[i] = Math.max(0, flies.flash[i] - dt * 7);
      const f = flies.flash[i];
      fc.setXYZ(i, 0.55 * f + 0.02, 0.95 * f + 0.03, 1.0 * f + 0.04);
    }
    fc.needsUpdate = true;
    if (halo.current) halo.current.opacity = 0.03 + 0.14 * Math.max(0, k.field + k.R) / 2;
    info.draw(`R = ${k.R.toFixed(3)} · K = ${k.p.K.toFixed(2)} rad/s (${(k.p.K / k.Kc).toFixed(2)} K_c) · t = ${k.t.toFixed(2)} s`, '#e6f4fa', '#284a5e');
  });

  const onHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const i = e.instanceId;
    if (i == null) return;
    const k = kRef.current;
    const f = k.omega[i] / (2 * Math.PI);
    const rel = (((k.theta[i] - k.psi + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    syncHover.current = `Oscillator #${i}\nnatural frequency ${f.toFixed(2)} Hz (${f >= k.p.f0 ? '+' : ''}${(f - k.p.f0).toFixed(2)} Hz vs f₀)\nphase relative to the mean ψ: ${rel.toFixed(2)} rad\n${Math.abs(k.omega[i] - 2 * Math.PI * k.p.f0) < k.p.K * k.R ? 'can lock: |ω − ω₀| < K·R' : 'drifts: |ω − ω₀| > K·R'}`;
  };

  return (
    <>
      <color attach="background" args={['#04060a']} />
      <ambientLight intensity={0.5} />
      <directionalLight position={[10, 30, 20]} intensity={1.1} />
      <pointLight position={[-20, 10, 20]} intensity={600} distance={120} color="#3ee0f0" />

      {/* cylinder guides */}
      <mesh>
        <cylinderGeometry args={[RC, RC, HY * 5.2, 64, 1, true]} />
        <meshBasicMaterial color="#1a3a4a" transparent opacity={0.08} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {[-2, -1, 0, 1, 2].map((d) => (
        <mesh key={d} position={[0, d * HY, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[RC, d === 0 ? 0.07 : 0.035, 6, 96]} />
          <meshBasicMaterial color={d === 0 ? '#3a8fa8' : '#1f4a5c'} />
        </mesh>
      ))}
      <mesh>
        <cylinderGeometry args={[0.06, 0.06, HY * 5.2, 6]} />
        <meshBasicMaterial color="#2a5a6c" />
      </mesh>
      <mesh ref={rRing} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[RC, 0.12, 8, 96]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.35} />
      </mesh>
      <group ref={arrow}>
        <mesh position={[RC / 2, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
          <cylinderGeometry args={[0.16, 0.16, RC, 10]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
        <mesh position={[RC, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
          <coneGeometry args={[0.5, 1.4, 14]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      </group>
      <primitive object={mesh} onPointerMove={onHover} onPointerOut={() => (syncHover.current = null)} />
      <primitive object={trails.l} />

      {/* firefly population */}
      <primitive object={flies.bodies} />
      <points geometry={flies.g}>
        <pointsMaterial vertexColors size={2.2} map={glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <mesh position={[FX, 0, 0]}>
        <sphereGeometry args={[9.5, 40, 28]} />
        <meshBasicMaterial ref={halo} color="#3ee0f0" transparent opacity={0.05} depthWrite={false} side={THREE.BackSide} />
      </mesh>

      {labels && staticLabels.map((s, i) => <primitive key={i} object={s} />)}
      <primitive object={info.sprite} />
      <OrbitControls makeDefault enableDamping target={[13, 0, 0]} minDistance={8} maxDistance={160} />
    </>
  );
}
