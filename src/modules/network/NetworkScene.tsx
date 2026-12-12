import { OrbitControls } from '@react-three/drei';
import { ThreeEvent, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { BrunelNetwork } from '../../sim/network/brunel';
import { glowTexture, liveLabel, textSprite } from '../activity/sceneKit';
import { makeStateTexture, netHover, neuronInfo, synapseGeometry, synapseMaterial } from './netKit';
import { useApp } from '../../state/appStore';
import { TissueAtmosphere } from '../brain/tissue/TissueField';

/**
 * Cortical-sheet view of the Brunel network. Every one of the N model neurons is drawn.
 * Model-driven: cell colour = membrane potential V/θ, white flash = spike; the spike-history
 * cloud plots every spike of the last HIST ms at its neuron's position with height = age
 * (a 3D raster); the activity field below is the local firing rate computed from those spikes;
 * synapse lines carry pulses that arrive exactly one synaptic delay after the presynaptic spike.
 * The sheet layout itself is illustrative (the random Brunel network has no geometry).
 */

const W = 40;
const DEPTH = 5;
const HIST = 80; // ms of spike history drawn
const HIST_H = 16; // scene height of the history cloud
const TOP = DEPTH / 2 + 0.6;
const G = 32;
const FIELD_Y = -DEPTH / 2 - 7;
const FIELD_H = 3.5;
const MAXS = 60000;

export interface SheetProps {
  net: { readonly current: BrunelNetwork };
  selected: number;
  onSelect: (i: number) => void;
  onStimulateAt: (x01: number, z01: number) => void;
  labels: boolean;
  history: boolean;
  field: boolean;
}

export function NetworkScene({ net, selected, onSelect, onStimulateAt, labels, history, field }: SheetProps) {
  const glass = useApp((s) => s.look) === 'glass';
  const n0 = net.current;
  const N = n0.N;
  const NE = n0.NE;

  const pos = useMemo(() => {
    const p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      p[i * 3] = (n0.px[i] - 0.5) * W;
      p[i * 3 + 1] = (i < NE ? n0.py[i] * DEPTH : n0.py[i] * DEPTH * 1.2 - 0.5) - DEPTH / 2;
      p[i * 3 + 2] = (n0.pz[i] - 0.5) * W;
    }
    return p;
  }, [n0, N, NE]);

  // ---------- cells: E = small cones (pyramidal somata), I = spheres ----------
  const eMesh = useRef<THREE.InstancedMesh>(null);
  const iMesh = useRef<THREE.InstancedMesh>(null);
  const eGeo = useMemo(() => new THREE.ConeGeometry(0.2, 0.55, 6), []);
  const iGeo = useMemo(() => new THREE.SphereGeometry(0.24, 8, 6), []);
  const cellMat = useMemo(() => new THREE.MeshLambertMaterial({ color: '#ffffff', toneMapped: false }), []);
  useEffect(() => {
    const o = new THREE.Object3D();
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < N; i++) {
      const m = i < NE ? eMesh.current! : iMesh.current!;
      const k = i < NE ? i : i - NE;
      o.position.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      o.rotation.set(0, (i * 2.4) % 6.28, 0);
      o.updateMatrix();
      m.setMatrixAt(k, o.matrix);
      m.setColorAt(k, white);
    }
    for (const m of [eMesh.current!, iMesh.current!]) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [N, NE, pos]);

  // ---------- state texture + synapse lines ----------
  const state = useMemo(() => makeStateTexture(N), [N]);
  const bgMat = useMemo(() => synapseMaterial(state.tex, state.W, state.H, 0.05), [state]);
  const selMat = useMemo(() => synapseMaterial(state.tex, state.W, state.H, 0.22), [state]);
  const v3 = (i: number) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  const bgLines = useMemo(() => {
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const list = [];
    for (let k = 0; k < 1600; k++) {
      const i = Math.floor(rnd() * N);
      const a = n0.outStart[i];
      const e = n0.outStart[i + 1];
      if (e <= a) continue;
      const j = n0.outTarget[a + Math.floor(rnd() * (e - a))];
      list.push({ pre: i, a: v3(i), b: v3(j), exc: i < NE, gain: 0.7 });
    }
    return synapseGeometry(list, 6, (a, b) => new THREE.Vector3(0, 0.6 + a.distanceTo(b) * 0.12, 0));
  }, [n0, N, NE, pos]); // eslint-disable-line react-hooks/exhaustive-deps
  const selLines = useMemo(() => {
    if (selected < 0) return null;
    const { pre, post } = n0.partners(selected);
    const s = v3(selected);
    const list = [
      ...post.map((j) => ({ pre: selected, a: s, b: v3(j), exc: selected < NE, gain: 1 })),
      ...pre.map((i) => ({ pre: i, a: v3(i), b: s, exc: i < NE, gain: 0.55 })),
    ];
    return synapseGeometry(list, 10, (a, b) => new THREE.Vector3(0, 1 + a.distanceTo(b) * 0.2, 0));
  }, [selected, n0, NE, pos]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- spike history (3D raster) ----------
  const hist = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXS * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXS * 3), 3));
    g.setDrawRange(0, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, HIST_H / 2, 0), W);
    return g;
  }, []);
  const histMat = useMemo(
    () => new THREE.PointsMaterial({ size: 0.42, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    [],
  );

  // ---------- local activity field ----------
  const fieldData = useMemo(() => {
    const cell = new Int32Array(N);
    const count = new Float32Array(G * G);
    for (let i = 0; i < N; i++) {
      const c = Math.min(G - 1, Math.floor(n0.pz[i] * G)) * G + Math.min(G - 1, Math.floor(n0.px[i] * G));
      cell[i] = c;
      count[c]++;
    }
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(G * G * 3);
    for (let r = 0; r < G; r++)
      for (let c = 0; c < G; c++) {
        const k = r * G + c;
        p[k * 3] = ((c + 0.5) / G - 0.5) * W;
        p[k * 3 + 1] = FIELD_Y;
        p[k * 3 + 2] = ((r + 0.5) / G - 0.5) * W;
      }
    const idx: number[] = [];
    for (let r = 0; r < G - 1; r++)
      for (let c = 0; c < G - 1; c++) {
        const a = r * G + c;
        idx.push(a, a + G, a + 1, a + 1, a + G, a + G + 1);
      }
    g.setIndex(idx);
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(G * G * 3), 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, FIELD_Y, 0), W);
    return { cell, count, g, raw: new Float32Array(G * G), rate: new Float32Array(G * G), rmax: { v: 20 } };
  }, [n0, N]);

  // ---------- labels ----------
  const sprites = useMemo(() => {
    const out: THREE.Sprite[] = [];
    const add = (t: string, c: string, p: [number, number, number], h = 0.026) => {
      const s = textSprite(t, c, h);
      s.position.set(...p);
      out.push(s);
    };
    add('Excitatory cells (cones)', '#5fe6f5', [W / 2 + 6, 1.2, W / 2 - 4]);
    add('Inhibitory cells (spheres)', '#b9a4ff', [W / 2 + 6, -1.2, W / 2 - 4]);
    add('Local firing-rate field (computed from spikes)', '#9fdcf0', [W / 2 + 4, FIELD_Y, 0]);
    add('Spike history: height = time since the spike', '#cfe8f5', [-W / 2 - 1, TOP + HIST_H + 2.2, -W / 2 - 1]);
    for (let ms = 0; ms <= HIST; ms += 20) add(`${ms} ms`, '#8fb3c8', [-W / 2 - 3, TOP + (ms / HIST) * HIST_H, -W / 2 - 1], 0.02);
    return out;
  }, []);
  const axis = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const a: number[] = [-W / 2 - 1, TOP, -W / 2 - 1, -W / 2 - 1, TOP + HIST_H, -W / 2 - 1];
    for (let ms = 0; ms <= HIST; ms += 20) {
      const y = TOP + (ms / HIST) * HIST_H;
      a.push(-W / 2 - 1.6, y, -W / 2 - 1, -W / 2 - 0.4, y, -W / 2 - 1);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
    return g;
  }, []);
  const selLabel = useMemo(() => liveLabel(560, 0.028), []);
  const stimLabel = useMemo(() => liveLabel(460, 0.026), []);

  const ring = useRef<THREE.Mesh>(null);
  const probe = useRef<THREE.Line>(null);
  const stim = useRef<THREE.Group>(null);
  const tmp = useMemo(() => new THREE.Color(), []);
  const hover = useRef(-1);

  useFrame(({ clock }) => {
    const n = net.current;
    const em = eMesh.current;
    const im = iMesh.current;
    if (!em || !im) return;
    const t = n.t;
    state.fill(n);
    for (const m of [bgMat, selMat]) {
      m.uniforms.uNow.value = t;
      m.uniforms.uDelay.value = n.p.delay;
    }

    // cell colours: V/θ sets the base brightness, spikes flash white
    const th = n.p.theta;
    const ec = em.instanceColor!.array as Float32Array;
    const ic = im.instanceColor!.array as Float32Array;
    let stimCount = 0;
    let sx = 0;
    let sy = 0;
    let cx = 0;
    let cy = 0;
    let stimLeft = 0;
    let stimDrive = 0;
    for (let i = 0; i < N; i++) {
      const exc = i < NE;
      const arr = exc ? ec : ic;
      const k = (exc ? i : i - NE) * 3;
      if (n.silenced[i]) {
        arr[k] = arr[k + 1] = arr[k + 2] = 0.1;
        continue;
      }
      const dep = Math.max(0, Math.min(1, n.V[i] / th));
      const since = t - n.lastSpike[i];
      const f = since >= 0 && since < 14 ? Math.exp(-since / 3.5) : 0;
      if (exc) tmp.setRGB(0.03 + 0.05 * dep, 0.12 + 0.5 * dep, 0.16 + 0.55 * dep);
      else tmp.setRGB(0.12 + 0.35 * dep, 0.08 + 0.25 * dep, 0.22 + 0.6 * dep);
      arr[k] = tmp.r + f * 1.8;
      arr[k + 1] = tmp.g + f * 1.9;
      arr[k + 2] = tmp.b + f * 1.9;
      if (n.stimUntil[i] > t) {
        arr[k] += 0.55;
        arr[k + 1] += 0.2;
        stimCount++;
        const ax = n.px[i] * Math.PI * 2;
        const az = n.pz[i] * Math.PI * 2;
        sx += Math.cos(ax);
        sy += Math.sin(ax);
        cx += Math.cos(az);
        cy += Math.sin(az);
        stimLeft = n.stimUntil[i] - t;
        stimDrive = n.stimDrive[i];
      }
    }
    em.instanceColor!.needsUpdate = true;
    im.instanceColor!.needsUpdate = true;

    // stimulus zone (circular mean on the torus)
    if (stim.current) {
      stim.current.visible = stimCount > 0;
      if (stimCount > 0) {
        const x01 = ((Math.atan2(sy, sx) / (Math.PI * 2)) % 1 + 1) % 1;
        const z01 = ((Math.atan2(cy, cx) / (Math.PI * 2)) % 1 + 1) % 1;
        const r = Math.max(0.8, W * Math.sqrt(stimCount / N / Math.PI));
        stim.current.position.set((x01 - 0.5) * W, TOP - 0.3, (z01 - 0.5) * W);
        stim.current.scale.setScalar(r);
        const pulse = 1 + 0.08 * Math.sin(clock.elapsedTime * 8);
        stim.current.children[1].scale.setScalar(pulse);
        stimLabel.sprite.position.set((x01 - 0.5) * W, TOP + 3, (z01 - 0.5) * W);
        stimLabel.draw(`Stimulus: ${stimCount} cells · +${stimDrive} mV/ms · ${stimLeft.toFixed(0)} ms left`, '#ffd9a8', '#f0a050');
      }
      stimLabel.sprite.visible = stimCount > 0;
    }

    // spike history and field
    const st = n.spikeT;
    const sid = n.spikeId;
    const hp = (hist.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const hc = (hist.getAttribute('color') as THREE.BufferAttribute).array as Float32Array;
    const raw = fieldData.raw;
    raw.fill(0);
    let o = 0;
    for (let k = st.length - 1; k >= 0; k--) {
      const age = t - st[k];
      if (age > HIST) break;
      const i = sid[k];
      if (age < 9) raw[fieldData.cell[i]] += Math.exp(-age / 3);
      if (!history || o >= MAXS) {
        if (age >= 9) break;
        continue;
      }
      const fade = 1 - age / HIST;
      hp[o * 3] = pos[i * 3];
      hp[o * 3 + 1] = TOP + (age / HIST) * HIST_H;
      hp[o * 3 + 2] = pos[i * 3 + 2];
      const b = fade * fade * 0.9 + 0.05;
      if (i < NE) {
        hc[o * 3] = 0.25 * b;
        hc[o * 3 + 1] = 0.85 * b;
        hc[o * 3 + 2] = 0.95 * b;
      } else {
        hc[o * 3] = 0.65 * b;
        hc[o * 3 + 1] = 0.5 * b;
        hc[o * 3 + 2] = 1.0 * b;
      }
      o++;
    }
    hist.setDrawRange(0, o);
    (hist.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (hist.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;

    if (field) {
      const { count, rate, g } = fieldData;
      let mx = 0;
      for (let r = 0; r < G; r++)
        for (let c = 0; c < G; c++) {
          // 3×3 box smoothing on the torus; rate = Σ e^{−age/3ms} / (cells × 3 ms)
          let s = 0;
          let m = 0;
          for (let dr = -1; dr <= 1; dr++)
            for (let dc = -1; dc <= 1; dc++) {
              const kk = ((r + dr + G) % G) * G + ((c + dc + G) % G);
              s += raw[kk];
              m += count[kk];
            }
          const v = m ? (s / m / 3e-3) : 0;
          rate[r * G + c] = v;
          if (v > mx) mx = v;
        }
      fieldData.rmax.v += (Math.max(10, mx) - fieldData.rmax.v) * (mx > fieldData.rmax.v ? 0.3 : 0.03);
      const p = (g.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
      const col = (g.getAttribute('color') as THREE.BufferAttribute).array as Float32Array;
      for (let k = 0; k < G * G; k++) {
        const u = Math.min(1.2, rate[k] / fieldData.rmax.v);
        p[k * 3 + 1] = FIELD_Y + u * FIELD_H;
        col[k * 3] = 0.02 + 0.75 * u * u;
        col[k * 3 + 1] = 0.08 + 0.8 * u;
        col[k * 3 + 2] = 0.14 + 0.8 * u;
      }
      (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (g.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }


    if (ring.current) {
      ring.current.visible = selected >= 0;
      selLabel.sprite.visible = selected >= 0;
      if (probe.current) probe.current.visible = selected >= 0;
      if (selected >= 0) {
        const x = pos[selected * 3];
        const y = pos[selected * 3 + 1];
        const z = pos[selected * 3 + 2];
        ring.current.position.set(x, y, z);
        selLabel.sprite.position.set(x, TOP + 6, z);
        const lp = probe.current!.geometry.getAttribute('position') as THREE.BufferAttribute;
        lp.setXYZ(0, x, y + 0.4, z);
        lp.setXYZ(1, x, TOP + 5.3, z);
        lp.needsUpdate = true;
        const refr = t < n.refUntil[selected];
        selLabel.draw(
          `#${selected} ${selected < NE ? 'E' : 'I'} · V = ${n.V[selected].toFixed(1)} mV${refr ? ' (refractory)' : ''} · ${n.rateEMA[selected].toFixed(1)} Hz`,
          '#ffffff',
          selected < NE ? '#3ee0f0' : '#9d86ff',
        );
      }
    }
    if (hover.current >= 0) netHover.current = neuronInfo(n, hover.current);
  });

  const cellEvents = (offset: number) => ({
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 5 || e.instanceId === undefined) return;
      e.stopPropagation();
      onSelect(e.instanceId + offset);
    },
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      if (e.instanceId === undefined) return;
      e.stopPropagation();
      hover.current = e.instanceId + offset;
      document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      hover.current = -1;
      netHover.current = null;
      document.body.style.cursor = '';
    },
  });

  const probeGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    return g;
  }, []);
  const probeLine = useMemo(() => new THREE.Line(probeGeo, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6 })), [probeGeo]);

  return (
    <>
      {glass ? (
        <>
          <color attach="background" args={['#02040c']} />
          <TissueAtmosphere center={[0, 4, -10]} scale={0.7} />
        </>
      ) : (
        <>
          <color attach="background" args={['#04060a']} />
          <gridHelper args={[W + 2, 21, '#0f2a38', '#0a1822']} position={[0, FIELD_Y - 0.3, 0]} />
        </>
      )}
      <ambientLight intensity={1.1} />
      <directionalLight position={[10, 30, 14]} intensity={1.6} />
      <instancedMesh ref={eMesh} args={[eGeo, cellMat, NE]} {...cellEvents(0)} />
      <instancedMesh ref={iMesh} args={[iGeo, cellMat, N - NE]} {...cellEvents(NE)} />
      <lineSegments geometry={bgLines} material={bgMat} raycast={() => null} />
      {selLines && <lineSegments geometry={selLines} material={selMat} raycast={() => null} />}
      <points geometry={hist} material={histMat} visible={history} raycast={() => null} />
      {history && labels && <lineSegments geometry={axis} raycast={() => null}><lineBasicMaterial color="#4a7488" /></lineSegments>}
      <mesh
        geometry={fieldData.g}
        visible={field}
        onClick={(e) => {
          if (e.delta > 5 || !field) return;
          e.stopPropagation();
          onStimulateAt(e.point.x / W + 0.5, e.point.z / W + 0.5);
        }}
        onPointerMove={(e) => {
          if (!field) return;
          e.stopPropagation();
          const c = Math.max(0, Math.min(G - 1, Math.floor((e.point.x / W + 0.5) * G)));
          const r = Math.max(0, Math.min(G - 1, Math.floor((e.point.z / W + 0.5) * G)));
          hover.current = -1;
          netHover.current = `Local firing rate ≈ ${fieldData.rate[r * G + c].toFixed(1)} Hz\n(spikes in the last few ms, 3×3-cell neighbourhood)\nclick to stimulate this patch`;
          document.body.style.cursor = 'crosshair';
        }}
        onPointerOut={() => {
          netHover.current = null;
          document.body.style.cursor = '';
        }}
      >
        <meshBasicMaterial vertexColors transparent opacity={0.85} side={THREE.DoubleSide} />
      </mesh>
      {field && (
        <mesh geometry={fieldData.g} raycast={() => null}>
          <meshBasicMaterial color="#3ee0f0" wireframe transparent opacity={0.08} />
        </mesh>
      )}
      <group ref={stim} visible={false}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <circleGeometry args={[1, 48]} />
          <meshBasicMaterial color="#f0a050" transparent opacity={0.12} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <ringGeometry args={[0.96, 1.02, 64]} />
          <meshBasicMaterial color="#ffb060" transparent opacity={0.8} side={THREE.DoubleSide} />
        </mesh>
      </group>
      <mesh ref={ring} raycast={() => null}>
        <sphereGeometry args={[0.6, 16, 12]} />
        <meshBasicMaterial color="#ffffff" wireframe transparent opacity={0.8} />
      </mesh>
      <primitive object={probeLine} ref={probe} />
      <primitive object={selLabel.sprite} />
      <primitive object={stimLabel.sprite} />
      {labels && sprites.map((s, i) => <primitive key={i} object={s} />)}
      <mesh position={[0, -DEPTH / 2 - 0.7, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <planeGeometry args={[W + 2, W + 2]} />
        <meshBasicMaterial color="#0a1a26" transparent opacity={0.35} depthWrite={false} />
      </mesh>
      <OrbitControls makeDefault enableDamping target={[0, 4, -2]} minDistance={8} maxDistance={140} />
    </>
  );
}
