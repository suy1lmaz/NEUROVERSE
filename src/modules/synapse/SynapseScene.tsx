import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ReceptorState, SynapseSim, nmdaUnblocked, releaseRatePerMs } from '../../sim/synapse/synapse';
import { TransmitterParams } from '../../sim/synapse/transmitters';
import { AZ_R, LEAF, POST_Y, PRE_Y, SynCam, synHover } from './synapseLayout';
import { CaNanodomains, CameraRig, CleftGlow, IonFlux, MgBlock, Messenger, SynLabels } from './SynapseExtras';
import { useApp } from '../../state/appStore';
import { glowTexture } from '../activity/sceneKit';
import { TissueAtmosphere } from '../brain/tissue/TissueField';
import { glassMaterial } from '../neuron/glassMaterial';

/**
 * Synapse ultrastructure (≈ 67 nm per scene unit; the cleft is widened ~8× and proteins
 * ~2.5× for visibility).
 *
 * Driven by the model: docked vesicles, release (fusion) events, vesicle refilling,
 * Ca²⁺ influx, transmitter numbers per clearance path, receptor activation, G-protein
 * activation. Illustrative: positions, shapes, protein motion, endocytosis timing
 * (real clathrin-mediated endocytosis takes ~10–20 s; shown faster).
 */

const MAXP = 1000;

/* ---------------------------------------------------------------- shared helpers */

function lathe(profile: [number, number][], segments = 72, phiLength = Math.PI * 2) {
  const pts = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(profile.length * 8);
  return new THREE.LatheGeometry(pts, segments, 0, phiLength);
}

const BOUTON_PROFILE: [number, number][] = [
  [0.01, PRE_Y + 0.0],
  [4.8, PRE_Y + 0.0],
  [5.6, PRE_Y + 0.7],
  [6.0, PRE_Y + 3.0],
  [5.4, PRE_Y + 6.0],
  [3.6, PRE_Y + 8.4],
  [1.5, PRE_Y + 9.6],
  [1.25, PRE_Y + 12.5],
];
const SPINE_PROFILE: [number, number][] = [
  [1.0, POST_Y - 9.0],
  [1.05, POST_Y - 7.0],
  [1.6, POST_Y - 5.4],
  [3.6, POST_Y - 4.4],
  [5.1, POST_Y - 2.6],
  [5.3, POST_Y - 0.8],
  [4.7, POST_Y - 0.0],
  [0.01, POST_Y + 0.0],
];

function insideBouton(p: THREE.Vector3) {
  const y = p.y - PRE_Y;
  if (y < 0.6 || y > 9.2) return false;
  const rMax = y < 3 ? 5.2 : y < 6 ? 5.0 - (y - 3) * 0.2 : 4.4 - (y - 6) * 1.0;
  return Math.hypot(p.x, p.z) < rMax - 0.5;
}

function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const dotTexture = (() => {
  let tex: THREE.Texture | null = null;
  return () => {
    if (tex) return tex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.45, 'rgba(255,255,255,0.85)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    tex = new THREE.CanvasTexture(c);
    return tex;
  };
})();

/* ---------------------------------------------------------------- membranes */

const PRE_REST = new THREE.Color('#2a8aa3');
const PRE_HOT = new THREE.Color('#ffe08a');
const POST_REST = new THREE.Color('#5b3fa8');
const POST_DEP = new THREE.Color('#e4d4ff');
const POST_HYP = new THREE.Color('#1e2a8a');

/** Membrane colour for a voltage: presynaptic −70 → +40 mV; postsynaptic −80 … −45 mV. */
function preColor(V: number, out: THREE.Color) {
  return out.copy(PRE_REST).lerp(PRE_HOT, Math.max(0, Math.min(1, (V + 65) / 100)));
}
function postColor(V: number, out: THREE.Color) {
  if (V >= -70) return out.copy(POST_REST).lerp(POST_DEP, Math.min(1, (V + 70) / 22));
  return out.copy(POST_REST).lerp(POST_HYP, Math.min(1, (-70 - V) / 10));
}

function useGlassMembranes(enabled: boolean, clip: THREE.Plane[]) {
  const mats = useMemo(() => {
    if (!enabled) return null;
    const mk = (deep: string, rim: string, gain: number, seed: number) => {
      const m = glassMaterial({ deep, rim, gain, seed, noiseScale: 2.2, clipping: true });
      m.uniforms.uNear.value = 0.3;
      return m;
    };
    return {
      pre: mk('#1f6fd6', '#c4f1ff', 1.15, 1),
      preInner: mk('#163f9a', '#7fb6e6', 0.35, 2),
      post: mk('#5a3ad6', '#e6dcff', 1.15, 3),
      postInner: mk('#2c1f80', '#a896e8', 0.35, 4),
      shaft: mk('#4630b8', '#cfc2ff', 0.8, 5),
      astro: mk('#178a5e', '#c2f5dc', 0.7, 6),
    };
  }, [enabled]);
  useEffect(
    () => () => {
      if (mats) Object.values(mats).forEach((m) => m.dispose());
    },
    [mats],
  );
  if (mats) for (const m of Object.values(mats)) m.clippingPlanes = clip;
  return mats;
}

function Membranes({ glial, sim, clip, glass }: { glial: boolean; sim: { readonly current: SynapseSim }; clip: THREE.Plane[]; glass: boolean }) {
  const gm = useGlassMembranes(glass, clip);
  const geo = useMemo(
    () => ({
      boutonOuter: lathe(BOUTON_PROFILE),
      boutonInner: lathe(BOUTON_PROFILE.map(([r, y]) => [Math.max(0.01, r - LEAF), y + (y === PRE_Y ? LEAF : 0)] as [number, number])),
      spineOuter: lathe(SPINE_PROFILE),
      spineInner: lathe(SPINE_PROFILE.map(([r, y]) => [Math.max(0.01, r - LEAF), y - (y === POST_Y ? LEAF : 0)] as [number, number])),
      shaft: (() => {
        const g = new THREE.CylinderGeometry(3.2, 3.2, 64, 64, 1, true);
        g.rotateZ(Math.PI / 2);
        g.translate(0, POST_Y - 12.0, 0);
        return g;
      })(),
      axon: (() => {
        const c = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, PRE_Y + 12.3, 0),
          new THREE.Vector3(0.4, PRE_Y + 17, -0.6),
          new THREE.Vector3(3, PRE_Y + 23, -3),
          new THREE.Vector3(9, PRE_Y + 28, -6),
          new THREE.Vector3(20, PRE_Y + 31, -9),
        ]);
        return new THREE.TubeGeometry(c, 60, 1.25, 24, false);
      })(),
      astro: (() => {
        // irregular perisynaptic astrocytic sheath wrapping ~300° around the cleft
        const g = lathe(
          [
            [7.2, -3.6],
            [6.4, -1.6],
            [6.1, 0.0],
            [6.4, 1.8],
            [7.4, 3.8],
          ],
          64,
          Math.PI * 1.65,
        );
        const p = g.getAttribute('position') as THREE.BufferAttribute;
        const v = new THREE.Vector3();
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i);
          const a = Math.atan2(v.z, v.x);
          const k = 1 + 0.08 * Math.sin(a * 5 + v.y) + 0.05 * Math.sin(a * 11 - v.y * 2);
          p.setXYZ(i, v.x * k, v.y, v.z * k);
        }
        g.computeVertexNormals();
        g.rotateY(0.6);
        return g;
      })(),
    }),
    [],
  );
  const preMats = useRef<THREE.MeshPhysicalMaterial[]>([]);
  const postMats = useRef<THREE.MeshPhysicalMaterial[]>([]);
  const c = useMemo(() => new THREE.Color(), []);
  useFrame((state) => {
    const s = sim.current;
    if (gm) {
      // the bouton glows warm with the presynaptic spike; the spine with its depolarisation
      const hPre = Math.max(0, Math.min(1, (s.pre.V + 55) / 80));
      const hPost = Math.max(0, Math.min(1, (s.Vpost + 70) / 25)) * 0.8;
      gm.pre.uniforms.uHeat.value = hPre;
      gm.preInner.uniforms.uHeat.value = hPre * 0.5;
      gm.post.uniforms.uHeat.value = hPost;
      gm.postInner.uniforms.uHeat.value = hPost * 0.5;
      gm.shaft.uniforms.uHeat.value = hPost * 0.4;
      // hyperpolarisation (inhibitory transmitters) dims the spine instead
      gm.post.uniforms.uBright.value = s.Vpost < -70 ? Math.max(0.55, 1 - (-70 - s.Vpost) / 15) : 1;
      for (const m of Object.values(gm)) m.uniforms.uTime.value = state.clock.elapsedTime;
      return;
    }
    preColor(s.pre.V, c);
    const uPre = Math.max(0, Math.min(1, (s.pre.V + 65) / 100));
    for (const m of preMats.current) {
      if (!m) continue;
      m.color.copy(c);
      m.emissive.copy(c);
      m.emissiveIntensity = 0.05 + 0.9 * uPre;
    }
    postColor(s.Vpost, c);
    const uPost = Math.max(0, Math.min(1, (s.Vpost + 70) / 22));
    for (const m of postMats.current) {
      if (!m) continue;
      m.color.copy(c);
      m.emissive.copy(c);
      m.emissiveIntensity = 0.04 + 0.6 * uPost;
    }
  });
  const pre = (i: number) => (m: THREE.MeshPhysicalMaterial | null) => void (m && (preMats.current[i] = m));
  const post = (i: number) => (m: THREE.MeshPhysicalMaterial | null) => void (m && (postMats.current[i] = m));
  const hov = (fn: () => string) => ({
    onPointerMove: (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      synHover.current = fn();
    },
    onPointerOut: () => (synHover.current = null),
  });
  const preTip = () => `Presynaptic bouton membrane\nV_pre = ${sim.current.pre.V.toFixed(1)} mV (Hodgkin–Huxley spike generator)\ncolour: teal = rest → yellow = action potential`;
  const postTip = () =>
    `Postsynaptic spine / dendrite membrane\nV_post = ${sim.current.Vpost.toFixed(1)} mV · I_syn = ${sim.current.Isyn.toFixed(1)} pA\ncolour: violet = −70 mV, pale = depolarised, deep blue = hyperpolarised`;
  return (
    <>
      <mesh geometry={geo.boutonOuter} {...hov(preTip)}>
        {gm ? (
          <primitive object={gm.pre} attach="material" />
        ) : (
          <meshPhysicalMaterial ref={pre(0)} color="#2a8aa3" transparent opacity={0.2} roughness={0.25} clearcoat={0.6} side={THREE.DoubleSide} depthWrite={false} clippingPlanes={clip} />
        )}
      </mesh>
      <mesh geometry={geo.boutonInner} raycast={() => null}>
        {gm ? (
          <primitive object={gm.preInner} attach="material" />
        ) : (
          <meshPhysicalMaterial color="#1a5d70" transparent opacity={0.1} roughness={0.4} side={THREE.DoubleSide} depthWrite={false} clippingPlanes={clip} />
        )}
      </mesh>
      <mesh geometry={geo.axon} {...hov(preTip)}>
        {gm ? (
          <primitive object={gm.pre} attach="material" />
        ) : (
          <meshPhysicalMaterial ref={pre(1)} color="#2a8aa3" transparent opacity={0.22} roughness={0.25} clearcoat={0.6} side={THREE.DoubleSide} depthWrite={false} clippingPlanes={clip} />
        )}
      </mesh>
      <mesh geometry={geo.spineOuter} {...hov(postTip)}>
        {gm ? (
          <primitive object={gm.post} attach="material" />
        ) : (
          <meshPhysicalMaterial ref={post(0)} color="#5b3fa8" transparent opacity={0.22} roughness={0.25} clearcoat={0.6} side={THREE.DoubleSide} depthWrite={false} clippingPlanes={clip} />
        )}
      </mesh>
      <mesh geometry={geo.spineInner} raycast={() => null}>
        {gm ? (
          <primitive object={gm.postInner} attach="material" />
        ) : (
          <meshPhysicalMaterial color="#3a2a70" transparent opacity={0.1} side={THREE.DoubleSide} depthWrite={false} clippingPlanes={clip} />
        )}
      </mesh>
      <mesh geometry={geo.shaft} {...hov(postTip)}>
        {gm ? (
          <primitive object={gm.shaft} attach="material" />
        ) : (
          <meshPhysicalMaterial ref={post(1)} color="#4b3590" transparent opacity={0.13} side={THREE.DoubleSide} depthWrite={false} clippingPlanes={clip} />
        )}
      </mesh>
      {glial && (
        <mesh
          geometry={geo.astro}
          {...hov(() => `Perisynaptic astrocyte process\ncarries most transporters for ${sim.current.tx.short} (uptake ${(sim.current.flux.uptake * 1000).toFixed(2)} µM cumulative)`)}
        >
          {gm ? (
            <primitive object={gm.astro} attach="material" />
          ) : (
            <meshPhysicalMaterial color="#2fae5a" transparent opacity={0.2} roughness={0.5} side={THREE.DoubleSide} depthWrite={false} clippingPlanes={clip} />
          )}
        </mesh>
      )}
    </>
  );
}

/** Lipid head-groups of both leaflets on the pre- and postsynaptic membranes. */
function Bilayers() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const pts = useMemo(() => {
    const out: { p: THREE.Vector3; pre: boolean }[] = [];
    const step = 0.21;
    for (const [y, pre] of [
      [PRE_Y, true],
      [PRE_Y + LEAF, true],
      [POST_Y, false],
      [POST_Y - LEAF, false],
    ] as [number, boolean][])
      for (let x = -5; x <= 5; x += step)
        for (let z = -5; z <= 5; z += step) {
          const off = (Math.round((x + 5) / step) % 2) * step * 0.5;
          const zz = z + off;
          if (x * x + zz * zz < (pre ? 4.7 : 4.6) ** 2) out.push({ p: new THREE.Vector3(x, y, zz), pre });
        }
    return out;
  }, []);
  const geo = useMemo(() => new THREE.SphereGeometry(0.085, 6, 4), []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.5 }), []);
  useEffect(() => {
    const m = ref.current!;
    const o = new THREE.Object3D();
    const cPre = new THREE.Color('#6fd3e6');
    const cPost = new THREE.Color('#a48cf2');
    pts.forEach((d, i) => {
      o.position.copy(d.p);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, d.pre ? cPre : cPost);
    });
    m.instanceMatrix.needsUpdate = true;
    m.instanceColor!.needsUpdate = true;
  }, [pts]);
  return <instancedMesh ref={ref} args={[geo, mat, pts.length]} raycast={() => null} />;
}

/* ---------------------------------------------------------------- presynaptic organelles */

function Mitochondria() {
  const items = useMemo(
    () => [
      { pos: new THREE.Vector3(-2.2, PRE_Y + 5.4, 0.8), rot: new THREE.Euler(0.3, 0.4, 1.2), len: 3.2 },
      { pos: new THREE.Vector3(2.0, PRE_Y + 6.6, -1.2), rot: new THREE.Euler(-0.2, 1.1, 0.9), len: 2.6 },
    ],
    [],
  );
  const cristae = useMemo(() => {
    const list: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 7; k++) {
      const g = new THREE.BoxGeometry(0.08, 1.15, 1.2);
      g.translate((k - 3) * 0.42, 0, 0);
      list.push(g);
    }
    return list;
  }, []);
  return (
    <>
      {items.map((m, i) => (
        <group key={i} position={m.pos} rotation={m.rot}>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <capsuleGeometry args={[0.85, m.len, 8, 24]} />
            <meshPhysicalMaterial color="#d97a4a" transparent opacity={0.35} roughness={0.3} clearcoat={0.5} depthWrite={false} />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <capsuleGeometry args={[0.72, m.len, 8, 24]} />
            <meshStandardMaterial color="#8a3d22" transparent opacity={0.25} depthWrite={false} />
          </mesh>
          {cristae.map((g, k) => (
            <mesh key={k} geometry={g} scale={[1, 1, 1 - Math.abs(k - 3) * 0.08]}>
              <meshStandardMaterial color="#f0a070" emissive="#7a2f10" emissiveIntensity={0.4} transparent opacity={0.75} />
            </mesh>
          ))}
        </group>
      ))}
    </>
  );
}

function ActiveZone({ caRef, sim }: { caRef: React.RefObject<THREE.MeshStandardMaterial | null>; sim: { readonly current: SynapseSim } }) {
  const caTip = () => {
    const s = sim.current;
    return `Voltage-gated Ca²⁺ channel (P/Q-type-like), 14 drawn\nactivation m² = ${(s.mCa * s.mCa).toFixed(3)} · influx ${s.ICa.toFixed(1)} µM/ms\n[Ca²⁺] at release sites ${(s.caLocal + s.caRes).toFixed(2)} µM (residual ${s.caRes.toFixed(3)} µM)`;
  };
  const projections = useMemo(() => {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const r = i === 0 ? 0 : 1.8 + (i % 2) * 0.6;
      out.push(new THREE.Vector3(Math.cos(a) * r, PRE_Y + LEAF + 0.35, Math.sin(a) * r));
    }
    return out;
  }, []);
  return (
    <>
      {projections.map((p, i) => (
        <mesh key={i} position={p}>
          <coneGeometry args={[0.32, 0.75, 7]} />
          <meshStandardMaterial color="#25586a" emissive="#0e3a48" transparent opacity={0.8} />
        </mesh>
      ))}
      {/* Ca²⁺ channel tetramers ringed around the active zone */}
      {Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2;
        return (
          <group
            key={i}
            position={[Math.cos(a) * (AZ_R + 0.55), PRE_Y + LEAF / 2, Math.sin(a) * (AZ_R + 0.55)]}
            onPointerMove={(e) => {
              e.stopPropagation();
              synHover.current = caTip();
            }}
            onPointerOut={() => (synHover.current = null)}
          >
            {[0, 1, 2, 3].map((k) => (
              <mesh key={k} position={[Math.cos((k * Math.PI) / 2) * 0.12, 0, Math.sin((k * Math.PI) / 2) * 0.12]}>
                <cylinderGeometry args={[0.08, 0.08, 0.62, 8]} />
                <meshStandardMaterial ref={i === 0 && k === 0 ? caRef : undefined} color="#f5f5f5" emissive="#ffffff" emissiveIntensity={0.2} />
              </mesh>
            ))}
          </group>
        );
      })}
    </>
  );
}

/** Reserve-pool vesicles tethered to each other by synapsin / actin (thin lines). */
function ReservePool({ color }: { color: string }) {
  const { pos, tethers } = useMemo(() => {
    const rnd = seeded(5);
    const pos: THREE.Vector3[] = [];
    let guard = 0;
    while (pos.length < 140 && guard++ < 20000) {
      const p = new THREE.Vector3((rnd() - 0.5) * 10, PRE_Y + 1.2 + rnd() * 7.5, (rnd() - 0.5) * 10);
      if (!insideBouton(p)) continue;
      // avoid mitochondria
      if (p.distanceTo(new THREE.Vector3(-2.2, PRE_Y + 5.4, 0.8)) < 2.2 || p.distanceTo(new THREE.Vector3(2.0, PRE_Y + 6.6, -1.2)) < 1.9) continue;
      if (pos.some((q) => q.distanceTo(p) < 0.62)) continue;
      pos.push(p);
    }
    const arr: number[] = [];
    pos.forEach((p, i) => {
      for (let j = i + 1; j < pos.length; j++) if (p.distanceTo(pos[j]) < 1.05) arr.push(p.x, p.y, p.z, pos[j].x, pos[j].y, pos[j].z);
    });
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    return { pos, tethers: tg };
  }, []);
  const ref = useRef<THREE.InstancedMesh>(null);
  const inner = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const o = new THREE.Object3D();
    pos.forEach((p, i) => {
      o.position.copy(p);
      o.scale.setScalar(0.3);
      o.updateMatrix();
      ref.current!.setMatrixAt(i, o.matrix);
      o.scale.setScalar(0.22);
      o.updateMatrix();
      inner.current!.setMatrixAt(i, o.matrix);
    });
    ref.current!.instanceMatrix.needsUpdate = true;
    inner.current!.instanceMatrix.needsUpdate = true;
  }, [pos]);
  return (
    <>
      <instancedMesh ref={ref} args={[undefined, undefined, pos.length]} raycast={() => null}>
        <sphereGeometry args={[1, 16, 12]} />
        <meshPhysicalMaterial color={color} transparent opacity={0.45} roughness={0.2} clearcoat={0.8} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={inner} args={[undefined, undefined, pos.length]} raycast={() => null}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.35} />
      </instancedMesh>
      <lineSegments geometry={tethers} raycast={() => null}>
        <lineBasicMaterial color="#5fa8b8" transparent opacity={0.35} />
      </lineSegments>
    </>
  );
}

/* ---------------------------------------------------------------- postsynaptic density */

function PSD() {
  const { lines, camk } = useMemo(() => {
    const rnd = seeded(9);
    const arr: number[] = [];
    for (let i = 0; i < 260; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * AZ_R;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y0 = POST_Y - LEAF - 0.05;
      const y1 = y0 - 0.4 - rnd() * 1.1;
      arr.push(x, y0, z, x + (rnd() - 0.5) * 0.8, y1, z + (rnd() - 0.5) * 0.8);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    const camk: THREE.Vector3[] = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.3;
      camk.push(new THREE.Vector3(Math.cos(a) * 1.9 * (0.5 + rnd() * 0.6), POST_Y - 1.9 - rnd() * 0.6, Math.sin(a) * 1.9 * (0.5 + rnd() * 0.6)));
    }
    return { lines: g, camk };
  }, []);
  return (
    <>
      <lineSegments geometry={lines} raycast={() => null}>
        <lineBasicMaterial color="#b9a6ff" transparent opacity={0.55} />
      </lineSegments>
      <mesh position={[0, POST_Y - LEAF - 0.35, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[AZ_R + 0.2, 48]} />
        <meshBasicMaterial color="#2a1c58" transparent opacity={0.6} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {/* CaMKII holoenzymes: two stacked hexameric rings */}
      {camk.map((c, i) => (
        <group key={i} position={c}>
          {Array.from({ length: 12 }, (_, k) => {
            const ring = k < 6 ? 0.14 : -0.14;
            const a = ((k % 6) / 6) * Math.PI * 2 + (k < 6 ? 0 : Math.PI / 6);
            return (
              <mesh key={k} position={[Math.cos(a) * 0.36, ring, Math.sin(a) * 0.36]}>
                <sphereGeometry args={[0.12, 8, 6]} />
                <meshStandardMaterial color="#f5c86b" emissive="#7a5a10" emissiveIntensity={0.35} />
              </mesh>
            );
          })}
        </group>
      ))}
    </>
  );
}

/** Trans-synaptic adhesion: neurexin (pre) – neuroligin (post) pairs bridging the cleft. */
function Adhesion() {
  const pairs = useMemo(() => Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2 + 0.1), []);
  const mid = (PRE_Y + POST_Y) / 2;
  return (
    <>
      {pairs.map((a, i) => {
        const x = Math.cos(a) * (AZ_R + 1.1);
        const z = Math.sin(a) * (AZ_R + 1.1);
        return (
          <group key={i}>
            <mesh position={[x, (PRE_Y + mid) / 2 + 0.05, z]}>
              <cylinderGeometry args={[0.07, 0.07, PRE_Y - mid, 6]} />
              <meshStandardMaterial color="#38e1c8" emissive="#0b4d44" />
            </mesh>
            <mesh position={[x, (POST_Y + mid) / 2 - 0.05, z]}>
              <cylinderGeometry args={[0.07, 0.07, mid - POST_Y, 6]} />
              <meshStandardMaterial color="#b18cff" emissive="#33206e" />
            </mesh>
            <mesh position={[x, mid, z]}>
              <sphereGeometry args={[0.13, 8, 6]} />
              <meshStandardMaterial color="#ffffff" emissive="#555555" />
            </mesh>
          </group>
        );
      })}
    </>
  );
}

/* ---------------------------------------------------------------- proteins */

const EFFECT_COLOR = { excitatory: '#0aa8bb', inhibitory: '#8b6cf0', modulatory: '#d0860a' } as const;

/** Ligand-gated channel: ring of subunits around a pore; subunits tilt open with activation. */
function receptorTip(r: ReceptorState, s: SynapseSim) {
  const p = r.p;
  const lines = [
    `${p.name} — ${p.kind === 'ionotropic' ? 'ligand-gated ion channel' : p.kind === 'gpcr-girk' ? 'GPCR → GIRK K⁺ channel' : 'GPCR → second messenger'} (${p.site})`,
    `${p.effect} · activation ${r.out.toFixed(3)}${p.kind !== 'ionotropic' ? ` · bound ${r.R.toFixed(3)}, G* ${r.G.toFixed(3)}` : ''}`,
  ];
  if (p.kind !== 'gpcr-messenger') lines.push(`current ${r.I.toFixed(1)} pA (E_rev ${p.Erev} mV, V_post ${s.Vpost.toFixed(1)} mV)`);
  if (p.mgBlock) lines.push(`Mg²⁺ block: ${(nmdaUnblocked(s.Vpost, s.cfg.mgOut) * 100).toFixed(1)} % unblocked at this voltage ([Mg²⁺]o ${s.cfg.mgOut} mM)`);
  return lines.join('\n');
}

function IonotropicReceptor({ pos, state, nSub, color }: { pos: THREE.Vector3; state: ReceptorState; nSub: number; color: string }) {
  const subs = useRef<THREE.Group[]>([]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.2, roughness: 0.4 }), [color]);
  const ecd = useMemo(() => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.1, roughness: 0.5, transparent: true, opacity: 0.85 }), [color]);
  useFrame(() => {
    const open = Math.min(1, state.out);
    mat.emissiveIntensity = 0.15 + open * 2.2;
    subs.current.forEach((g, k) => {
      if (!g) return;
      const a = (k / nSub) * Math.PI * 2;
      const r = 0.2 + 0.09 * open;
      g.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      g.rotation.set(Math.sin(a) * 0.25 * open, 0, -Math.cos(a) * 0.25 * open);
    });
  });
  return (
    <group position={pos}>
      {Array.from({ length: nSub }, (_, k) => (
        <group key={k} ref={(el) => void (el && (subs.current[k] = el))}>
          <mesh material={mat}>
            <capsuleGeometry args={[0.1, 0.5, 4, 8]} />
          </mesh>
          <mesh material={ecd} position={[0, 0.52, 0]}>
            <sphereGeometry args={[0.15, 10, 8]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** GPCR: 7 transmembrane helices + heterotrimeric G-protein that dissociates when active. */
function GPCR({ pos, state, color }: { pos: THREE.Vector3; state: ReceptorState; color: string }) {
  const alpha = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.2 }), [color]);
  const drift = useMemo(() => new THREE.Vector3(Math.random() - 0.5, -0.4, Math.random() - 0.5).normalize(), []);
  useFrame(() => {
    const act = Math.min(1, state.out);
    mat.emissiveIntensity = 0.15 + act * 2;
    if (alpha.current) alpha.current.position.copy(new THREE.Vector3(0.12, -0.55, 0).addScaledVector(drift, act * 0.9));
  });
  return (
    <group position={pos}>
      {Array.from({ length: 7 }, (_, k) => {
        const a = (k / 7) * Math.PI * 2;
        return (
          <mesh key={k} material={mat} position={[Math.cos(a) * 0.17, 0, Math.sin(a) * 0.17]} rotation={[Math.sin(a) * 0.2, 0, Math.cos(a) * 0.2]}>
            <cylinderGeometry args={[0.055, 0.055, 0.62, 6]} />
          </mesh>
        );
      })}
      {/* G-protein: α (moves away when activated), β and γ */}
      <mesh ref={alpha} position={[0.12, -0.55, 0]}>
        <sphereGeometry args={[0.15, 10, 8]} />
        <meshStandardMaterial color="#f472b6" emissive="#7a1d4a" />
      </mesh>
      <mesh position={[-0.12, -0.55, 0.05]}>
        <sphereGeometry args={[0.13, 10, 8]} />
        <meshStandardMaterial color="#fbbf24" emissive="#6b4a05" />
      </mesh>
      <mesh position={[-0.2, -0.42, -0.12]}>
        <sphereGeometry args={[0.07, 8, 6]} />
        <meshStandardMaterial color="#fde68a" />
      </mesh>
    </group>
  );
}

/** 12-transmembrane-helix transporter (e.g. DAT, SERT, EAAT). Glows with uptake flux. */
function Transporter({ pos, axis, glow }: { pos: THREE.Vector3; axis: THREE.Vector3; glow: React.RefObject<number> }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2fae5a', emissive: '#2fae5a', emissiveIntensity: 0.3 }), []);
  const q = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize()), [axis]);
  useFrame(() => {
    mat.emissiveIntensity = 0.25 + Math.min(2.5, glow.current ?? 0);
  });
  return (
    <group position={pos} quaternion={q}>
      {Array.from({ length: 12 }, (_, k) => (
        <mesh key={k} material={mat} position={[((k % 6) - 2.5) * 0.09, 0, (Math.floor(k / 6) - 0.5) * 0.12]}>
          <cylinderGeometry args={[0.04, 0.04, 0.55, 6]} />
        </mesh>
      ))}
    </group>
  );
}

/* ---------------------------------------------------------------- main scene */

type PState = 0 | 1 | 2 | 3 | 4; // dead, cleft, extrasynaptic, being taken up, being degraded

export interface SynapseView {
  labels: boolean;
  cutaway: boolean;
  ions: boolean;
  cam: SynCam;
  camNonce: number;
}

/** a short warm burst where each vesicle fuses (one per release event from the model) */
function FusionFlashes({ sim, dockPos, color }: { sim: { readonly current: SynapseSim }; dockPos: THREE.Vector3[]; color: string }) {
  const N = 12;
  const mats = useMemo(
    () =>
      Array.from(
        { length: N },
        () => new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(color).lerp(new THREE.Color('#ffe6b0'), 0.6), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      ),
    [color],
  );
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats]);
  const sprites = useRef<(THREE.Sprite | null)[]>([]);
  const live = useRef<{ t: number; slot: number }[]>([]);
  const seen = useRef(sim.current.events.length);
  useFrame((_, dt) => {
    const s = sim.current;
    if (seen.current > s.events.length) seen.current = s.events.length;
    while (seen.current < s.events.length) {
      const e = s.events[seen.current++];
      live.current.push({ t: 0, slot: Math.min(dockPos.length - 1, e.slot) });
    }
    live.current = live.current.map((f) => ({ ...f, t: f.t + dt })).filter((f) => f.t < 0.7).slice(-N);
    for (let k = 0; k < N; k++) {
      const sp = sprites.current[k];
      const f = live.current[k];
      if (!sp) continue;
      if (!f || !dockPos[f.slot]) {
        mats[k].opacity = 0;
        continue;
      }
      const u = f.t / 0.7;
      sp.position.copy(dockPos[f.slot]).setY(PRE_Y - 0.2);
      sp.scale.setScalar(0.8 + 2.6 * u);
      mats[k].opacity = Math.pow(1 - u, 2) * 0.9;
    }
  });
  return (
    <>
      {mats.map((m, k) => (
        <sprite key={k} ref={(el) => void (sprites.current[k] = el)} material={m} raycast={() => null} />
      ))}
    </>
  );
}

export function SynapseScene({ sim, tx, view }: { sim: { readonly current: SynapseSim }; tx: TransmitterParams; view: SynapseView }) {
  const glass = useApp((s) => s.look) === 'glass';
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    gl.localClippingEnabled = true;
  }, [gl]);
  const clipPlanes = useMemo(() => [new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)], []);
  const noClip = useMemo<THREE.Plane[]>(() => [], []);
  const clip = view.cutaway ? clipPlanes : noClip;
  const rrp = sim.current.docked.length;
  const glial = tx.id === 'glutamate' || tx.id === 'gaba';
  const hasEnzyme = tx.kEnzyme > 0;
  const hasUptake = tx.uptakeVmax > 0;
  const txColor = useMemo(() => new THREE.Color(tx.color), [tx.color]);

  const dockPos = useMemo(
    () =>
      Array.from({ length: rrp }, (_, i) => {
        const a = (i / rrp) * Math.PI * 2 + 0.35;
        const r = AZ_R * (0.3 + 0.5 * ((i * 0.618) % 1));
        return new THREE.Vector3(Math.cos(a) * r, PRE_Y + LEAF + 0.33, Math.sin(a) * r);
      }),
    [rrp],
  );

  /* --- refs ------------------------------------------------------------------ */
  const docked = useRef<THREE.InstancedMesh>(null);
  const snares = useRef<THREE.LineSegments>(null);
  const pores = useRef<THREE.InstancedMesh>(null);
  const fusing = useRef<{ i: number; t: number }[]>([]);
  const arriving = useRef<{ i: number; t: number; from: THREE.Vector3 }[]>([]);
  const prevDocked = useRef<Uint8Array>(new Uint8Array(sim.current.docked));
  const endo = useRef<{ t: number; pos: THREE.Vector3 }[]>([]);
  const endoMeshes = useRef<{ cage: THREE.Mesh | null; ves: THREE.Mesh | null; ring: THREE.Mesh | null }[]>([]);
  const eventsSeen = useRef(0);
  const caMat = useRef<THREE.MeshStandardMaterial>(null);
  const lastFlux = useRef({ ...sim.current.flux });
  const uptakeGlow = useRef(0);

  const parts = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3));
    return { g, state: new Uint8Array(MAXP), vel: new Float32Array(MAXP * 3), life: new Float32Array(MAXP), target: new Float32Array(MAXP * 3) };
  }, []);
  const ca = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(400 * 3), 3));
    return { g, life: new Float32Array(400), next: 0 };
  }, []);

  const transporters = useMemo(() => {
    const out: { pos: THREE.Vector3; axis: THREE.Vector3 }[] = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      if (glial) {
        const aa = 0.6 + (i / 14) * Math.PI * 1.6;
        out.push({ pos: new THREE.Vector3(Math.cos(aa) * 6.3, -1.6 + (i % 4) * 1.1, Math.sin(aa) * 6.3), axis: new THREE.Vector3(Math.cos(aa), 0, Math.sin(aa)) });
      } else out.push({ pos: new THREE.Vector3(Math.cos(a) * 5.75, PRE_Y + 1.0 + (i % 3) * 0.7, Math.sin(a) * 5.75), axis: new THREE.Vector3(Math.cos(a), 0.15, Math.sin(a)) });
    }
    return out;
  }, [glial]);
  const enzymePos = useMemo(
    () => Array.from({ length: hasEnzyme ? 14 : 0 }, (_, i) => new THREE.Vector3(Math.cos(i * 2.4) * (1 + (i % 4)), (i % 3 - 1) * 0.5, Math.sin(i * 2.4) * (1 + (i % 4)))),
    [hasEnzyme],
  );

  // receptors: ionotropic in the PSD, metabotropic perisynaptically
  const receptorLayout = useMemo(
    () =>
      sim.current.receptors.map((r, k) => {
        const n = r.p.kind === 'ionotropic' ? 14 : 9;
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + k * 0.45;
          const rad = r.p.site === 'synaptic' && r.p.kind === 'ionotropic' ? 0.8 + (((i * 7 + k * 3) % 5) / 5) * 2.2 : 3.8 + (i % 3) * 0.35;
          pts.push(new THREE.Vector3(Math.cos(a) * rad, POST_Y - LEAF / 2, Math.sin(a) * rad));
        }
        return { r, pts };
      }),
    [sim],
  );

  useEffect(() => {
    lastFlux.current = { ...sim.current.flux };
    eventsSeen.current = sim.current.events.length;
    prevDocked.current = new Uint8Array(sim.current.docked);
  }, [sim, tx]);

  /* --- particle helpers --------------------------------------------------------- */
  const spawn = (n: number, origin: THREE.Vector3, state: PState) => {
    const pos = parts.g.getAttribute('position') as THREE.BufferAttribute;
    const col = parts.g.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < MAXP && n > 0; i++) {
      if (parts.state[i] !== 0) continue;
      parts.state[i] = state;
      pos.setXYZ(i, origin.x + (Math.random() - 0.5) * 0.4, origin.y - Math.random() * 0.3, origin.z + (Math.random() - 0.5) * 0.4);
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 3;
      parts.vel.set([Math.cos(a) * sp, -1.5 - Math.random() * 2, Math.sin(a) * sp], i * 3);
      col.setXYZ(i, txColor.r, txColor.g, txColor.b);
      n--;
    }
  };
  const countState = (s: PState) => {
    let c = 0;
    for (let i = 0; i < MAXP; i++) if (parts.state[i] === s) c++;
    return c;
  };
  const convert = (from: PState, to: PState, n: number) => {
    for (let i = 0; i < MAXP && n > 0; i++) {
      if (parts.state[i] !== from) continue;
      parts.state[i] = to;
      parts.life[i] = 0.7;
      if (to === 3) {
        const t = transporters[Math.floor(Math.random() * transporters.length)];
        parts.target.set([t.pos.x, t.pos.y, t.pos.z], i * 3);
      }
      n--;
    }
  };

  const reserveEntry = useMemo(() => new THREE.Vector3(0, PRE_Y + 3.5, 0), []);

  useFrame((_, dt) => {
    const s = sim.current;
    const o = new THREE.Object3D();
    const pos = parts.g.getAttribute('position') as THREE.BufferAttribute;
    const col = parts.g.getAttribute('color') as THREE.BufferAttribute;

    // --- vesicle cycle: refill (arrival from reserve) ------------------------------
    for (let i = 0; i < rrp; i++) {
      if (s.docked[i] && !prevDocked.current[i]) arriving.current.push({ i, t: 0, from: reserveEntry.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 2, (Math.random() - 0.5) * 4)) });
      prevDocked.current[i] = s.docked[i];
    }
    arriving.current = arriving.current.map((a) => ({ ...a, t: a.t + dt })).filter((a) => a.t < 0.5);
    fusing.current = fusing.current.map((f) => ({ ...f, t: f.t + dt })).filter((f) => f.t < 0.6);

    // --- release events → fusion + transmitter + later endocytosis ----------------
    const perVesicle = Math.round(60 * Math.min(1, tx.quantum / 0.5) + 10);
    while (eventsSeen.current < s.events.length) {
      const e = s.events[eventsSeen.current++];
      const slot = Math.min(rrp - 1, e.slot);
      fusing.current.push({ i: slot, t: 0 });
      spawn(perVesicle, dockPos[slot].clone().setY(PRE_Y - 0.1), 1);
      const a = Math.random() * Math.PI * 2;
      endo.current.push({ t: -0.7 - Math.random() * 0.4, pos: new THREE.Vector3(Math.cos(a) * 4.3, PRE_Y + LEAF, Math.sin(a) * 4.3) });
    }
    if (eventsSeen.current > s.events.length) eventsSeen.current = s.events.length;
    endo.current = endo.current.map((e) => ({ ...e, t: e.t + dt })).filter((e) => e.t < 2.0).slice(-12);

    // docked & fusing vesicles
    const dm = docked.current;
    const pm = pores.current;
    if (dm && pm) {
      for (let i = 0; i < rrp; i++) {
        o.position.copy(dockPos[i]);
        o.scale.setScalar(0.3);
        o.rotation.set(0, 0, 0);
        const f = fusing.current.find((x) => x.i === i);
        const arr = arriving.current.find((x) => x.i === i);
        let poreR = 0;
        if (f) {
          // fusion: vesicle approaches, a pore opens, the membrane collapses into the plasma membrane
          const u = f.t / 0.6;
          o.position.y = dockPos[i].y - Math.min(1, u * 3) * 0.38;
          o.scale.set(0.3 * (1 + u * 0.4), 0.3 * Math.max(0.05, 1 - u * 1.3), 0.3 * (1 + u * 0.4));
          poreR = Math.sin(Math.min(1, u * 1.6) * Math.PI) * 0.32;
        } else if (arr) {
          o.position.lerpVectors(arr.from, dockPos[i], Math.min(1, arr.t / 0.5));
        } else if (!s.docked[i]) o.scale.setScalar(0.0001);
        o.updateMatrix();
        dm.setMatrixAt(i, o.matrix);
        o.position.set(dockPos[i].x, PRE_Y + LEAF * 0.5, dockPos[i].z);
        o.rotation.set(Math.PI / 2, 0, 0);
        o.scale.setScalar(Math.max(0.0001, poreR));
        o.updateMatrix();
        pm.setMatrixAt(i, o.matrix);
      }
      dm.instanceMatrix.needsUpdate = true;
      pm.instanceMatrix.needsUpdate = true;
    }
    // SNARE bundles on docked vesicles (4-helix zippers between vesicle and membrane)
    const sn = snares.current;
    if (sn) {
      const arr = (sn.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
      for (let i = 0; i < rrp; i++)
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2;
          const base = (i * 3 + k) * 6;
          const p = dockPos[i];
          const on = s.docked[i] && !fusing.current.some((f) => f.i === i) ? 1 : 0;
          arr.set(
            on
              ? [p.x + Math.cos(a) * 0.2, p.y - 0.18, p.z + Math.sin(a) * 0.2, p.x + Math.cos(a + 0.6) * 0.3, PRE_Y + LEAF, p.z + Math.sin(a + 0.6) * 0.3]
              : [0, -999, 0, 0, -999, 0],
            base,
          );
        }
      sn.geometry.getAttribute('position').needsUpdate = true;
    }

    // endocytosis: clathrin-coated pit grows at the periactive zone, dynamin pinches, vesicle uncoats
    endo.current.forEach((e, k) => {
      const m = endoMeshes.current[k];
      if (!m?.cage || !m.ves || !m.ring) return;
      const t = e.t;
      const vis = t > 0;
      m.cage.visible = m.ves.visible = vis && t < 1.9;
      m.ring.visible = vis && t > 0.35 && t < 0.65;
      if (!vis) return;
      const grow = Math.min(1, t / 0.4);
      const inward = Math.max(0, (t - 0.6) / 0.9);
      const p = e.pos.clone().add(new THREE.Vector3(0, 0.32 * grow, 0)).lerp(new THREE.Vector3(e.pos.x * 0.6, PRE_Y + 3.0, e.pos.z * 0.6), Math.min(1, inward));
      m.cage.position.copy(p);
      m.ves.position.copy(p);
      m.cage.scale.setScalar(0.42 * grow);
      m.ves.scale.setScalar(0.3 * grow);
      ((m.cage.material as THREE.MeshBasicMaterial).opacity = t > 1.4 ? Math.max(0, 1 - (t - 1.4) / 0.4) * 0.9 : 0.9);
      m.ring.position.set(e.pos.x, PRE_Y + LEAF + 0.05, e.pos.z);
    });
    for (let k = endo.current.length; k < endoMeshes.current.length; k++) {
      const m = endoMeshes.current[k];
      if (m?.cage) m.cage.visible = false;
      if (m?.ves) m.ves.visible = false;
      if (m?.ring) m.ring.visible = false;
    }

    // --- transmitter molecules: reconcile counts with the model --------------------
    const cleftTarget = Math.round((s.Tc / tx.quantum) * perVesicle);
    const extraTarget = Math.round((s.Te / (tx.quantum * tx.volumeRatio)) * perVesicle * 0.5);
    const df = {
      diffusion: s.flux.diffusion - lastFlux.current.diffusion,
      uptake: s.flux.uptake - lastFlux.current.uptake,
      enzyme: s.flux.enzyme - lastFlux.current.enzyme,
    };
    lastFlux.current = { ...s.flux };
    uptakeGlow.current = uptakeGlow.current * 0.9 + Math.min(3, df.uptake * 40);
    const nCleft = countState(1);
    const nExtra = countState(2);
    const excessC = nCleft - cleftTarget;
    if (excessC > 0) {
      const tot = df.diffusion + df.uptake + df.enzyme || 1;
      const nUp = Math.round((excessC * df.uptake) / tot);
      const nEnz = Math.round((excessC * df.enzyme) / tot);
      convert(1, 3, nUp);
      convert(1, 4, nEnz);
      convert(1, 2, Math.max(0, excessC - nUp - nEnz));
    }
    const excessE = countState(2) - extraTarget;
    if (excessE > 0) {
      const tot = df.uptake + df.enzyme || 1;
      const nUp = hasUptake ? Math.round((excessE * df.uptake) / tot) : 0;
      convert(2, hasEnzyme && nUp < excessE ? 4 : 3, excessE - nUp);
      convert(2, 3, nUp);
    } else if (excessE < 0 && nExtra < extraTarget) spawn(Math.min(40, -excessE), new THREE.Vector3((Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 6), 2);

    const gray = 0.35;
    const v = parts.vel;
    for (let i = 0; i < MAXP; i++) {
      const st = parts.state[i];
      if (st === 0) {
        pos.setY(i, 1e4);
        continue;
      }
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      if (st === 1) {
        v[i * 3] = (v[i * 3] + (Math.random() - 0.5) * 30 * dt) * 0.96;
        v[i * 3 + 1] = (v[i * 3 + 1] + (Math.random() - 0.5) * 30 * dt) * 0.96;
        v[i * 3 + 2] = (v[i * 3 + 2] + (Math.random() - 0.5) * 30 * dt) * 0.96;
        x += v[i * 3] * dt;
        y += v[i * 3 + 1] * dt;
        z += v[i * 3 + 2] * dt;
        if (y > PRE_Y - 0.08) {
          y = PRE_Y - 0.08;
          v[i * 3 + 1] *= -1;
        }
        if (y < POST_Y + 0.12) {
          y = POST_Y + 0.12;
          v[i * 3 + 1] *= -1;
        }
        const r = Math.hypot(x, z);
        if (r > 5) {
          x *= 5 / r;
          z *= 5 / r;
          v[i * 3] *= -0.5;
          v[i * 3 + 2] *= -0.5;
        }
      } else if (st === 2) {
        const r = Math.hypot(x, z) || 1;
        x += ((x / r) * 1.2 + (Math.random() - 0.5) * 4) * dt;
        z += ((z / r) * 1.2 + (Math.random() - 0.5) * 4) * dt;
        y += (Math.random() - 0.5) * 3 * dt;
        if (r > 11) {
          x *= 6 / r;
          z *= 6 / r;
        }
        y = Math.max(-4, Math.min(4, y));
      } else if (st === 3) {
        const k = Math.min(1, dt * 6);
        x += (parts.target[i * 3] - x) * k;
        y += (parts.target[i * 3 + 1] - y) * k;
        z += (parts.target[i * 3 + 2] - z) * k;
        parts.life[i] -= dt;
        if (parts.life[i] <= 0) parts.state[i] = 0;
      } else if (st === 4) {
        parts.life[i] -= dt;
        const f = Math.max(0, parts.life[i] / 0.7);
        col.setXYZ(i, txColor.r * f + gray * (1 - f), txColor.g * f + gray * (1 - f), txColor.b * f + gray * (1 - f));
        if (parts.life[i] <= 0) parts.state[i] = 0;
      }
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;

    // --- Ca²⁺ influx through the channels (count ∝ computed influx) --------------
    const cpos = ca.g.getAttribute('position') as THREE.BufferAttribute;
    const nNew = Math.min(24, Math.floor(s.ICa * 0.1 + Math.random() * Math.min(1, s.ICa * 0.1)));
    for (let k = 0; k < nNew; k++) {
      const i = ca.next++ % 400;
      const a = Math.random() * Math.PI * 2;
      const r = AZ_R + 0.4 + Math.random() * 0.4;
      cpos.setXYZ(i, Math.cos(a) * r, PRE_Y - 0.5, Math.sin(a) * r);
      ca.life[i] = 0.6;
    }
    for (let i = 0; i < 400; i++) {
      if (ca.life[i] <= 0) {
        cpos.setY(i, 1e4);
        continue;
      }
      ca.life[i] -= dt;
      cpos.setXYZ(i, cpos.getX(i) * (1 - dt * 0.9), cpos.getY(i) + dt * 3.2, cpos.getZ(i) * (1 - dt * 0.9));
    }
    cpos.needsUpdate = true;
    if (caMat.current) caMat.current.emissiveIntensity = 0.2 + Math.min(3, s.mCa * s.mCa * 6);
  });

  const snareGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(rrp * 3 * 6), 3));
    return g;
  }, [rrp]);

  return (
    <>
      {glass ? (
        <>
          <color attach="background" args={['#02040c']} />
          <TissueAtmosphere scale={0.22} center={[0, 1.2, 0]} />
          <FusionFlashes sim={sim} dockPos={dockPos} color={tx.color} />
        </>
      ) : (
        <color attach="background" args={['#04060a']} />
      )}
      <ambientLight intensity={glass ? 0.35 : 0.5} />
      <directionalLight position={[6, 12, 10]} intensity={glass ? 0.9 : 1.3} />
      <directionalLight position={[-8, -4, 6]} intensity={0.5} color="#8b6cf0" />
      <pointLight position={[0, 0, 12]} intensity={60} distance={40} color="#3ee0f0" />

      <Membranes glial={glial} sim={sim} clip={clip} glass={glass} />
      <Bilayers />
      <Mitochondria />
      <ActiveZone caRef={caMat} sim={sim} />
      <CaNanodomains sim={sim} />
      <CleftGlow sim={sim} color={tx.color} />
      {view.ions && <IonFlux sim={sim} layout={receptorLayout} />}
      <MgBlock sim={sim} layout={receptorLayout} />
      <Messenger sim={sim} layout={receptorLayout} />
      <SynLabels sim={sim} tx={tx} labels={view.labels} glial={glial} layout={receptorLayout} coarse={view.cam === 'context'} />
      <CameraRig mode={view.cam} nonce={view.camNonce} />
      <ReservePool color={tx.color} />
      <PSD />
      <Adhesion />

      {/* readily releasable (docked) vesicles — driven by the model */}
      <instancedMesh
        ref={docked}
        args={[undefined, undefined, rrp]}
        onPointerMove={(e) => {
          if (e.instanceId === undefined) return;
          e.stopPropagation();
          const s = sim.current;
          const i = e.instanceId;
          const ca = s.caLocal + s.caRes;
          synHover.current = s.docked[i]
            ? `Docked vesicle, release site #${i + 1} of ${s.docked.length}\nrelease rate now ${(releaseRatePerMs(ca) * 1000).toFixed(ca > 5 ? 0 : 2)} /s at [Ca²⁺] = ${ca.toFixed(2)} µM\n(4th-power Ca²⁺ sensor, synaptotagmin-like)`
            : `Release site #${i + 1}: empty — refilling from the reserve pool (τ_rec = ${s.cfg.recoveryTauMs} ms)`;
        }}
        onPointerOut={() => (synHover.current = null)}
      >
        <sphereGeometry args={[1, 18, 14]} />
        <meshPhysicalMaterial color={tx.color} emissive={tx.color} emissiveIntensity={0.55} clearcoat={0.8} roughness={0.2} />
      </instancedMesh>
      {/* fusion pores */}
      <instancedMesh ref={pores} args={[undefined, undefined, rrp]}>
        <torusGeometry args={[1, 0.25, 8, 24]} />
        <meshStandardMaterial color="#ffffff" emissive={tx.color} emissiveIntensity={1.2} />
      </instancedMesh>
      <lineSegments ref={snares} geometry={snareGeo}>
        <lineBasicMaterial color="#ff9ad5" />
      </lineSegments>
      {/* endocytic machinery pool: clathrin cage, vesicle, dynamin ring */}
      {Array.from({ length: 12 }, (_, k) => (
        <group key={k}>
          <mesh ref={(el) => void ((endoMeshes.current[k] ??= { cage: null, ves: null, ring: null }).cage = el)} visible={false}>
            <icosahedronGeometry args={[1, 1]} />
            <meshBasicMaterial color="#e5e7eb" wireframe transparent opacity={0.9} />
          </mesh>
          <mesh ref={(el) => void ((endoMeshes.current[k] ??= { cage: null, ves: null, ring: null }).ves = el)} visible={false}>
            <sphereGeometry args={[1, 12, 10]} />
            <meshStandardMaterial color={tx.color} transparent opacity={0.5} />
          </mesh>
          <mesh ref={(el) => void ((endoMeshes.current[k] ??= { cage: null, ves: null, ring: null }).ring = el)} rotation={[Math.PI / 2, 0, 0]} visible={false}>
            <torusGeometry args={[0.18, 0.06, 6, 16]} />
            <meshStandardMaterial color="#f59e0b" emissive="#7a4a05" />
          </mesh>
        </group>
      ))}

      <points geometry={ca.g}>
        <pointsMaterial color="#ffffff" size={0.26} map={dotTexture()} transparent opacity={0.95} blending={THREE.AdditiveBlending} depthWrite={false} />
      </points>
      <points geometry={parts.g}>
        <pointsMaterial vertexColors size={0.24} map={dotTexture()} transparent opacity={1} blending={THREE.AdditiveBlending} depthWrite={false} />
      </points>

      {receptorLayout.map((rl) => (
        <group
          key={rl.r.p.id}
          onPointerMove={(e) => {
            e.stopPropagation();
            synHover.current = receptorTip(rl.r, sim.current);
          }}
          onPointerOut={() => (synHover.current = null)}
        >
          {rl.pts.map((p, i) =>
            rl.r.p.kind === 'ionotropic' ? (
              <IonotropicReceptor key={`${rl.r.p.id}-${i}`} pos={p} state={rl.r} nSub={['nachr', 'gabaa', '5ht3'].includes(rl.r.p.id) ? 5 : 4} color={EFFECT_COLOR[rl.r.p.effect]} />
            ) : (
              <GPCR key={`${rl.r.p.id}-${i}`} pos={p} state={rl.r} color={EFFECT_COLOR[rl.r.p.effect]} />
            ),
          )}
        </group>
      ))}
      {hasUptake && (
        <group
          onPointerMove={(e) => {
            e.stopPropagation();
            const s = sim.current;
            synHover.current = `${s.tx.transporter} transporter (12 transmembrane helices)\nblock ${(s.cfg.transporterBlock * 100).toFixed(0)} % · cumulative uptake ${(s.flux.uptake * 1000).toFixed(2)} µM\nglow ∝ current uptake flux`;
          }}
          onPointerOut={() => (synHover.current = null)}
        >
          {transporters.map((t, i) => (
            <Transporter key={i} pos={t.pos} axis={t.axis} glow={uptakeGlow} />
          ))}
        </group>
      )}
      {enzymePos.map((p, i) => (
        <group key={i} position={p} rotation={[i, i * 2, 0]}>
          {[0, 1, 2, 3].map((k) => (
            <mesh key={k} position={[(k % 2) * 0.22 - 0.11, Math.floor(k / 2) * 0.22 - 0.11, 0]}>
              <sphereGeometry args={[0.13, 8, 6]} />
              <meshStandardMaterial color="#e0508f" emissive="#e0508f" emissiveIntensity={0.5} />
            </mesh>
          ))}
        </group>
      ))}
      <OrbitControls makeDefault enableDamping target={[0, 1.2, 0]} minDistance={2} maxDistance={120} />
    </>
  );
}
