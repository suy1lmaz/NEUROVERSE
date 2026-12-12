import { OrbitControls } from '@react-three/drei';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { GBParams, GBSimulation } from '../../sim/activity/plasticity';
import { glowTexture, liveLabel, seeded, textSprite } from './sceneKit';

/**
 * 3D view of the Graupner–Brunel protocol: a dendrite carrying the 100 simulated synapses.
 *
 * From the model: each spine's head size and AMPA-receptor count follow its efficacy ρ
 * (DOWN ≈ 0 → thin spine, 2 receptors; UP ≈ 1 → mushroom spine, 10 receptors — the model's
 * b = w_UP / w_DOWN = 5); the spine-head glow follows the shared calcium trace c(t) and its
 * zone (below θ_d, between θ_d and θ_p, above θ_p); boutons flash at presynaptic spikes and a
 * back-propagating wave runs along the dendrite at each postsynaptic spike (spike times from the protocol).
 *
 * Illustrative: geometry, spine placement, glutamate puffs and the bAP's visual speed.
 */

export const spineHover: { current: string | null } = { current: null };

const M = 100;
const X0 = -38;
const X1 = 38;
const RD = 1.5; // dendrite radius
const MAXR = 10; // receptors drawn on an UP spine

interface SpineGeo {
  base: THREE.Vector3;
  dir: THREE.Vector3;
  neck: number;
}

export function SpineScene({ sim, params }: { sim: { readonly current: GBSimulation | null }; params: GBParams }) {
  const glow = useMemo(glowTexture, []);
  const spines = useMemo<SpineGeo[]>(() => {
    const rnd = seeded(3);
    return Array.from({ length: M }, (_, i) => {
      const x = X0 + 1 + ((i + rnd() * 0.6) / M) * (X1 - X0 - 2);
      const a = i * 2.39996 + rnd() * 0.3; // golden-angle spiral
      const dir = new THREE.Vector3((rnd() - 0.5) * 0.25, Math.cos(a), Math.sin(a)).normalize();
      return { base: new THREE.Vector3(x, Math.cos(a) * RD * 0.9, Math.sin(a) * RD * 0.9), dir, neck: 1.4 + rnd() * 1.1 };
    });
  }, []);

  /* dendrite with a travelling back-propagating AP glow */
  const dend = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 24; k++) {
      const x = X0 - 8 + (k / 24) * (X1 - X0 + 12);
      pts.push(new THREE.Vector3(x, Math.sin(x * 0.07) * 0.6, Math.cos(x * 0.05) * 0.5));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const g = new THREE.TubeGeometry(curve, 200, RD, 28, false);
    const mat = new THREE.MeshStandardMaterial({ color: '#2b6f86', roughness: 0.45, emissive: '#0a2a36' });
    const u = { uWave: { value: -1000 }, uAmp: { value: 0 } };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWave = u.uWave;
      sh.uniforms.uAmp = u.uAmp;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWX;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWX = (modelMatrix * vec4(position, 1.0)).x;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vWX;\nuniform float uWave;\nuniform float uAmp;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.95, 0.35, 0.62) * uAmp * exp(-pow((vWX - uWave) / 3.0, 2.0));');
    };
    return { g, mat, u };
  }, []);

  /* spine necks, heads, PSDs, receptors, boutons */
  const inst = useMemo(() => {
    const neck = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.26, 1, 8), new THREE.MeshStandardMaterial({ color: '#2b6f86', roughness: 0.5 }), M);
    const head = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshStandardMaterial({ roughness: 0.35, emissive: '#000000' }), M);
    head.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(M * 3), 3);
    const psd = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 0.12, 16), new THREE.MeshStandardMaterial({ color: '#7a1f3a', roughness: 0.6, emissive: '#2a0612' }), M);
    const rec = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.11, 0.34, 6), new THREE.MeshStandardMaterial({ color: '#ffcf7a', emissive: '#6a3c00', emissiveIntensity: 0.6 }), M * MAXR);
    const bout = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshStandardMaterial({ color: '#8a5a10', roughness: 0.45, emissive: '#d0860a', emissiveIntensity: 0.05 }), M);
    const axon = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.16, 1, 6), new THREE.MeshStandardMaterial({ color: '#6a4a18', roughness: 0.6 }), M);
    for (const m of [neck, head, psd, rec, bout, axon]) m.frustumCulled = false;
    // static parts: necks, boutons and their axons
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    spines.forEach((s, i) => {
      q.setFromUnitVectors(up, s.dir);
      m4.compose(s.base.clone().addScaledVector(s.dir, s.neck / 2 + 0.3), q, new THREE.Vector3(1, s.neck + 0.6, 1));
      neck.setMatrixAt(i, m4);
      const bp = s.base.clone().addScaledVector(s.dir, s.neck + 0.3 + 0.9 * 2 + 0.55 + 0.75);
      m4.compose(bp, q, new THREE.Vector3(0.75, 0.62, 0.75));
      bout.setMatrixAt(i, m4);
      // en-passant axon through the bouton, roughly perpendicular to the spine
      const t = new THREE.Vector3(1, 0, 0).cross(s.dir).normalize();
      const qa = new THREE.Quaternion().setFromUnitVectors(up, t.lengthSq() > 0 ? t : new THREE.Vector3(0, 0, 1));
      m4.compose(bp.clone().addScaledVector(s.dir, 0.4), qa, new THREE.Vector3(1, 3.6, 1));
      axon.setMatrixAt(i, m4);
    });
    return { neck, head, psd, rec, bout, axon };
  }, [spines]);

  /* glutamate puffs (illustrative) */
  const puffs = useMemo(() => {
    const P = 900;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P * 3).fill(1e4), 3));
    return { g, P, vel: new Float32Array(P * 3), life: new Float32Array(P), next: 0 };
  }, []);

  const labelSprites = useMemo(() => {
    const out: THREE.Sprite[] = [];
    const add = (t: string, c: string, p: [number, number, number]) => {
      const s = textSprite(t, c, 0.026);
      s.position.set(...p);
      out.push(s);
    };
    add('Soma — post spike → back-propagating AP', '#f39bc6', [X0 - 12, 10, 0]);
    add('Dendrite with the 100 simulated synapses', '#9fdcf0', [0, -11, 0]);
    add('Spine head: size & AMPARs ∝ ρ · glow = Ca²⁺', '#7ff3ff', [16, 12, 0]);
    add('Presynaptic boutons flash at pre spikes', '#ffcf7a', [-16, 12, 0]);
    return out;
  }, []);
  const caLabel = useMemo(() => liveLabel(700, 0.028), []);
  useMemo(() => caLabel.sprite.position.set(0, 15, 0), [caLabel]);

  const st = useRef({ lastT: -1, pre: 0, post: 0, bap: 10, preFlash: 0, simRef: null as GBSimulation | null });
  const tmp = useMemo(() => new THREE.Color(), []);
  const cUp = useMemo(() => new THREE.Color('#14c8d8'), []);
  const cDown = useMemo(() => new THREE.Color('#5b6474'), []);
  const zoneD = useMemo(() => new THREE.Color('#8b6cf0'), []);
  const zoneP = useMemo(() => new THREE.Color('#7ff3ff'), []);
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const qr = useMemo(() => new THREE.Quaternion(), []);
  const v3 = useMemo(() => new THREE.Vector3(), []);
  const s3 = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  useFrame((_, dtRaw) => {
    const dt = Math.min(0.05, dtRaw);
    const s = sim.current;
    const p = params;
    const S = st.current;
    if (s !== S.simRef) {
      S.simRef = s;
      S.lastT = -1;
      S.pre = 0;
      S.post = 0;
    }
    // efficacies: from the running simulation, otherwise the initial state (fraction β UP)
    const rhoAt = (i: number) => (s ? s.rho[i] : i < Math.round(p.beta * M) ? 1 : 0);
    const c = s ? s.c : 0;

    // spike events since the last frame
    if (s) {
      const t = s.t;
      while (S.pre < s.preTimes.length && s.preTimes[S.pre] <= t) {
        if (s.preTimes[S.pre] > S.lastT) {
          S.preFlash = 1;
          // glutamate puff at a random ~35 % of synapses (illustrative release)
          const pa = puffs.g.getAttribute('position') as THREE.BufferAttribute;
          for (let i = 0; i < M; i++) {
            if (Math.random() > 0.35) continue;
            const sp = spines[i];
            const r = 0.35 + 0.45 * Math.max(0, Math.min(1, rhoAt(i)));
            for (let n = 0; n < 6; n++) {
              const k = puffs.next++ % puffs.P;
              const cl = sp.base.clone().addScaledVector(sp.dir, sp.neck + 0.3 + 2 * r + 0.25);
              pa.setXYZ(k, cl.x, cl.y, cl.z);
              puffs.vel[k * 3] = (Math.random() - 0.5) * 1.6;
              puffs.vel[k * 3 + 1] = (Math.random() - 0.5) * 1.6 - sp.dir.y * 0.6;
              puffs.vel[k * 3 + 2] = (Math.random() - 0.5) * 1.6 - sp.dir.z * 0.6;
              puffs.life[k] = 0.35;
            }
          }
        }
        S.pre++;
      }
      while (S.post < s.postTimes.length && s.postTimes[S.post] <= t) {
        if (s.postTimes[S.post] > S.lastT) S.bap = 0;
        S.post++;
      }
      S.lastT = t;
    }

    // bAP wave
    S.bap += dt;
    dend.u.uWave.value = X0 - 10 + S.bap * 160;
    dend.u.uAmp.value = S.bap < 0.7 ? 1.6 * (1 - S.bap / 0.7) : 0;

    // boutons
    S.preFlash = Math.max(0, S.preFlash - dt * 6);
    (inst.bout.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.05 + 1.8 * S.preFlash;

    // calcium zone → shared head glow
    const hm = inst.head.material as THREE.MeshStandardMaterial;
    const zone = c > p.thetaP ? 2 : c > p.thetaD ? 1 : 0;
    const inten = Math.min(1.6, c / Math.max(0.5, p.thetaP));
    hm.emissive.copy(zone === 2 ? zoneP : zone === 1 ? zoneD : cDown).multiplyScalar(zone === 0 ? inten * 0.25 : 0.35 + 0.7 * inten);

    // per-synapse size, colour and receptor count from ρ
    for (let i = 0; i < M; i++) {
      const sp = spines[i];
      const rho = Math.max(0, Math.min(1, rhoAt(i)));
      const r = 0.35 + 0.45 * rho;
      q.setFromUnitVectors(up, sp.dir);
      v3.copy(sp.base).addScaledVector(sp.dir, sp.neck + 0.3 + r);
      m4.compose(v3, q, s3.set(r * 1.05, r, r * 1.05));
      inst.head.setMatrixAt(i, m4);
      tmp.copy(cDown).lerp(cUp, rho);
      inst.head.setColorAt(i, tmp);
      v3.copy(sp.base).addScaledVector(sp.dir, sp.neck + 0.3 + 2 * r - 0.02);
      m4.compose(v3, q, s3.set(r * 0.6, 1, r * 0.6));
      inst.psd.setMatrixAt(i, m4);
      const nRec = Math.round(2 + 8 * rho); // b = 5: UP carries 5× the receptors of DOWN
      for (let j = 0; j < MAXR; j++) {
        const k = i * MAXR + j;
        if (j >= nRec) {
          m4.makeScale(0, 0, 0);
          inst.rec.setMatrixAt(k, m4);
          continue;
        }
        // receptors on the cap facing the bouton (local frame: y = spine axis)
        const ang = j * 2.39996;
        const rr = r * 0.55 * Math.sqrt((j + 0.5) / MAXR);
        const local = new THREE.Vector3(Math.cos(ang) * rr, 2 * r + 0.08, Math.sin(ang) * rr);
        local.applyQuaternion(q);
        v3.copy(sp.base).addScaledVector(sp.dir, sp.neck + 0.3).add(local);
        qr.copy(q);
        m4.compose(v3, qr, s3.set(1, 1, 1));
        inst.rec.setMatrixAt(k, m4);
      }
    }
    inst.head.instanceMatrix.needsUpdate = true;
    inst.head.instanceColor!.needsUpdate = true;
    inst.psd.instanceMatrix.needsUpdate = true;
    inst.rec.instanceMatrix.needsUpdate = true;

    // puffs
    const pa = puffs.g.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < puffs.P; k++) {
      if (puffs.life[k] <= 0) continue;
      puffs.life[k] -= dt;
      if (puffs.life[k] <= 0) {
        pa.setXYZ(k, 1e4, 1e4, 1e4);
        continue;
      }
      pa.setXYZ(k, pa.getX(k) + puffs.vel[k * 3] * dt, pa.getY(k) + puffs.vel[k * 3 + 1] * dt, pa.getZ(k) + puffs.vel[k * 3 + 2] * dt);
    }
    pa.needsUpdate = true;

    let up_ = 0;
    for (let i = 0; i < M; i++) if (rhoAt(i) > p.rhoStar) up_++;
    caLabel.draw(
      `Ca²⁺ c = ${c.toFixed(2)} · ${zone === 2 ? 'above θ_p → potentiation drive' : zone === 1 ? 'between θ_d and θ_p → depression drive' : 'below θ_d → no drive'} · UP ${up_}/${M}`,
      '#e6f4fa',
      zone === 2 ? '#7ff3ff' : zone === 1 ? '#8b6cf0' : '#284a5e',
    );
  });

  const onHover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const i = e.instanceId;
    if (i == null) return;
    const s = sim.current;
    const rho = s ? s.rho[i] : i < Math.round(params.beta * M) ? 1 : 0;
    const startedUp = s ? s.initialUp[i] === 1 : rho > 0.5;
    spineHover.current = `Synapse #${i + 1}\nefficacy ρ = ${rho.toFixed(3)} → ${rho > params.rhoStar ? 'UP (strong)' : 'DOWN (weak)'}\nstarted ${startedUp ? 'UP' : 'DOWN'}${s ? (startedUp !== rho > params.rhoStar ? ' — switched!' : ' — unchanged') : ''}\nAMPA receptors drawn: ${Math.round(2 + 8 * Math.max(0, Math.min(1, rho)))}`;
  };

  return (
    <>
      <color attach="background" args={['#04060a']} />
      <ambientLight intensity={0.45} />
      <hemisphereLight args={['#9fd8ff', '#1a0f2a', 0.6]} />
      <directionalLight position={[10, 30, 25]} intensity={1.2} />
      <pointLight position={[-20, 15, 20]} intensity={500} distance={120} color="#3ee0f0" />
      <mesh geometry={dend.g} material={dend.mat} />
      {/* soma */}
      <mesh position={[X0 - 12, 0, 0]} scale={[4.2, 5, 4.2]}>
        <sphereGeometry args={[1, 32, 24]} />
        <primitive object={dend.mat} attach="material" />
      </mesh>
      <primitive object={inst.neck} />
      <primitive object={inst.head} onPointerMove={onHover} onPointerOut={() => (spineHover.current = null)} />
      <primitive object={inst.psd} />
      <primitive object={inst.rec} />
      <primitive object={inst.bout} />
      <primitive object={inst.axon} />
      <points geometry={puffs.g}>
        <pointsMaterial color="#ffe08a" size={0.5} map={glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      {labelSprites.map((s, i) => (
        <primitive key={i} object={s} />
      ))}
      <primitive object={caLabel.sprite} />
      <OrbitControls makeDefault enableDamping target={[-4, 0, 0]} minDistance={4} maxDistance={160} />
    </>
  );
}
