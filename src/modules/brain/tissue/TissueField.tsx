import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { NeuronTypeId } from '../../../state/appStore';
import { glowTexture } from '../../activity/sceneKit';
import { buildGlassNeuron } from './glassNeuron';
import { TissueNet } from './tissueNet';
import { click } from '../../../ui/bus';

/**
 * The tissue you arrive in after diving into the atlas: a field of translucent neurons
 * with glowing nuclei, drawn like a fluorescence/SEM-style rendering. Every flash and
 * travelling pulse comes from TissueNet (a small LIF network in slowed display time);
 * shapes, colours and translucency are illustrative.
 */

export const tissueHover: { current: string | null } = { current: null };
export type TissuePhase = 'entering' | 'inside' | 'leaving';

const TYPE_NAME: Record<NeuronTypeId, string> = {
  pyramidal: 'Pyramidal neuron',
  purkinje: 'Purkinje cell',
  interneuron: 'Interneuron (GABAergic)',
  motor: 'Motor neuron',
  sensory: 'Sensory ganglion neuron',
};

/** pulse speed along processes, scene units per display second (shared with TissueNet) */
const PULSE_SPEED = 30;
const INTRO_S = 2.6;
const CAM_START = new THREE.Vector3(4, 6, 110);
const CAM_END = new THREE.Vector3(2, 1, 14);
const TARGET = new THREE.Vector3(0, -2, -18);

export const NOISE = /* glsl */ `
float hash3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
`;

function membraneMaterial(seed: number) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDeep: { value: new THREE.Color('#2a38d6') },
      uRim: { value: new THREE.Color('#cdd3ff') },
      uCyan: { value: new THREE.Color('#38c8ff') },
      uHot: { value: new THREE.Color('#ffd6a0') },
      uSince: { value: -1 },
      uSpeed: { value: PULSE_SPEED },
      uBright: { value: 1 },
      uSeed: { value: seed * 1.37 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aPath;
      varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying float vPath; varying float vDepth;
      void main() {
        vObj = position; vPath = aPath;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDepth = -mv.z;
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uDeep, uRim, uCyan, uHot;
      uniform float uSince, uSpeed, uBright, uSeed, uTime;
      varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying float vPath; varying float vDepth;
      ${NOISE}
      void main() {
        float fres = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float rim = pow(fres, 1.7);
        float mott = fbm(vObj * 0.85 + uSeed);
        float veins = 1.0 - smoothstep(0.0, 0.08, abs(fbm(vObj * 0.5 + uSeed * 1.7 + vec3(0.0, uTime * 0.03, 0.0)) - 0.5));
        vec3 col = mix(uDeep, uRim, rim) * (0.11 + 0.9 * rim) * (0.6 + 0.8 * mott);
        col += uCyan * veins * 0.2 * (0.3 + rim);
        col += uRim * 0.07 * (1.0 - smoothstep(0.0, 4.0, vPath));
        if (uSince >= 0.0) {
          float front = uSince * uSpeed;
          float band = exp(-pow((vPath - front) / 2.0, 2.0)) * exp(-uSince * 0.8);
          float soma = exp(-uSince * 3.2) * (1.0 - smoothstep(0.0, 2.5, vPath));
          col += uHot * (band * (0.35 + 0.8 * rim) + soma * 0.45);
        }
        float fade = smoothstep(3.0, 10.0, vDepth) * exp(-max(0.0, vDepth - 50.0) / 38.0);
        gl_FragColor = vec4(col * uBright * fade, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function nucleusMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uFlash: { value: 0 }, uBright: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying float vDepth;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDepth = -mv.z; vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uFlash, uBright;
      varying vec3 vN; varying vec3 vV; varying float vDepth;
      void main() {
        float fres = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        vec3 c = mix(vec3(1.0, 0.9, 0.62), vec3(1.0, 0.12, 0.34), smoothstep(0.0, 0.75, fres));
        float fade = smoothstep(3.0, 10.0, vDepth) * exp(-max(0.0, vDepth - 50.0) / 38.0);
        gl_FragColor = vec4(c * (0.4 + 0.75 * uFlash) * uBright * fade, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

function pointsMaterial(alpha: number, color: string) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAlpha: { value: alpha }, uColor: { value: new THREE.Color(color) }, uSize: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aSize; attribute float aSeed;
      uniform float uTime, uSize; varying float vA;
      void main() {
        vec3 p = position + vec3(sin(uTime * 0.07 + aSeed * 6.28) * 1.2, cos(uTime * 0.05 + aSeed * 3.1) * 1.0, sin(uTime * 0.04 + aSeed * 9.0) * 0.8);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float z = -mv.z;
        vA = smoothstep(uSize, 8.0 * uSize, z) * exp(-max(0.0, z - 70.0 * uSize) / (60.0 * uSize)) * (0.6 + 0.4 * fract(aSeed * 13.7));
        gl_PointSize = aSize * uSize * (320.0 / max(z, 0.2));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAlpha; uniform vec3 uColor; varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(uColor * a * vA * uAlpha, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % 100000 + 1;
}

function rng(seed: number) {
  let s = Math.max(1, Math.floor(seed)) % 2147483647;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

interface Cell {
  type: NeuronTypeId;
  inhibitory: boolean;
  pos: THREE.Vector3;
  rot: THREE.Euler;
  geometry: THREE.BufferGeometry;
  somaR: number;
  nucleus: THREE.Vector3;
  nucleusR: number;
  mem: THREE.ShaderMaterial;
  nuc: THREE.ShaderMaterial;
}

function buildCells(region: string, type: NeuronTypeId): Cell[] {
  const R = rng(hashStr(region + type));
  const cells: Cell[] = [];
  const upright = (t: NeuronTypeId) => t === 'pyramidal' || t === 'purkinje';
  let k = 0;
  for (let iz = 0; iz < 3; iz++)
    for (let iy = 0; iy < 2; iy++)
      for (let ix = 0; ix < 4; ix++) {
        if (R() < 0.12) continue;
        const mixIn = type === 'pyramidal' && R() < 0.16;
        const t: NeuronTypeId = mixIn ? 'interneuron' : type;
        const pos = new THREE.Vector3(-30 + ix * 20 + (R() - 0.5) * 10, -22 + iy * 19 + (R() - 0.5) * 8, -70 + iz * 28 + (R() - 0.5) * 10);
        const rot = upright(t)
          ? new THREE.Euler((R() - 0.5) * 0.5, R() * Math.PI * 2, (R() - 0.5) * 0.5)
          : new THREE.Euler(R() * Math.PI * 2, R() * Math.PI * 2, R() * Math.PI * 2);
        const g = buildGlassNeuron(t, hashStr(region) + k * 31);
        cells.push({
          type: t,
          inhibitory: t === 'interneuron' || t === 'purkinje',
          pos,
          rot,
          geometry: g.geometry,
          somaR: g.somaR,
          nucleus: g.nucleus,
          nucleusR: g.nucleusR,
          mem: membraneMaterial(k + 1),
          nuc: nucleusMaterial(),
        });
        k++;
      }
  return cells;
}

function makePoints(n: number, seed: number, sizeLo: number, sizeHi: number) {
  const R = rng(seed);
  const pos = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const sd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (R() - 0.5) * 150;
    pos[i * 3 + 1] = (R() - 0.5) * 95;
    pos[i * 3 + 2] = -120 + R() * 160;
    size[i] = sizeLo + Math.pow(R(), 3) * (sizeHi - sizeLo);
    sd[i] = R();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  return g;
}

function Backdrop() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; varying vec3 vDir;
          ${NOISE}
          void main() {
            vec3 d = normalize(vDir);
            float n = fbm(d * 2.4 + vec3(0.0, 0.0, uTime * 0.005));
            float n2 = fbm(d * 6.0 + 3.1);
            vec3 c = vec3(0.004, 0.007, 0.028);
            c += vec3(0.07, 0.13, 0.5) * smoothstep(0.4, 0.8, n);
            c += vec3(0.03, 0.22, 0.45) * smoothstep(0.58, 0.85, n2) * 0.7;
            gl_FragColor = vec4(c, 1.0);
          }`,
        side: THREE.BackSide,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );
  const ref = useRef<THREE.Mesh>(null);
  useFrame((s) => {
    mat.uniforms.uTime.value = s.clock.elapsedTime;
    // keep the sky centred on the camera so its far side never crosses the far plane
    ref.current?.position.copy(s.camera.position);
  });
  return (
    <mesh ref={ref} material={mat} renderOrder={-10} raycast={() => null} frustumCulled={false}>
      <sphereGeometry args={[400, 48, 32]} />
    </mesh>
  );
}

/** The navy backdrop, bokeh and drifting specks of the tissue view, for reuse in other scenes. */
export function TissueAtmosphere({ center = [0, 0, 0], scale = 1 }: { center?: [number, number, number]; scale?: number }) {
  const specks = useMemo(() => ({ geo: makePoints(1500, 5, 0.25, 1.2), mat: pointsMaterial(0.95, '#8fe6ff') }), []);
  const bokeh = useMemo(() => ({ geo: makePoints(180, 9, 6, 18), mat: pointsMaterial(0.2, '#3f73ff') }), []);
  specks.mat.uniforms.uSize.value = scale;
  bokeh.mat.uniforms.uSize.value = scale;
  useEffect(
    () => () => {
      specks.geo.dispose();
      specks.mat.dispose();
      bokeh.geo.dispose();
      bokeh.mat.dispose();
    },
    [specks, bokeh],
  );
  useFrame((s) => {
    specks.mat.uniforms.uTime.value = s.clock.elapsedTime;
    bokeh.mat.uniforms.uTime.value = s.clock.elapsedTime;
  });
  return (
    <>
      <Backdrop />
      <group position={center} scale={scale}>
        <points geometry={bokeh.geo} material={bokeh.mat} raycast={() => null} />
        <points geometry={specks.geo} material={specks.mat} raycast={() => null} />
      </group>
    </>
  );
}

export function TissueField({
  region,
  type,
  phase,
  onPick,
  onZoomOut,
}: {
  region: string;
  type: NeuronTypeId;
  phase: TissuePhase;
  onPick: (t: NeuronTypeId) => void;
  onZoomOut: () => void;
}) {
  const cells = useMemo(() => buildCells(region, type), [region, type]);
  const net = useMemo(
    () =>
      new TissueNet(
        cells.map((c) => [c.pos.x, c.pos.y, c.pos.z]),
        cells.map((c) => c.inhibitory),
        { speed: PULSE_SPEED, seed: hashStr(region) },
      ),
    [cells, region],
  );
  useEffect(
    () => () => {
      for (const c of cells) {
        c.geometry.dispose();
        c.mem.dispose();
        c.nuc.dispose();
      }
    },
    [cells],
  );
  const specks = useMemo(() => ({ geo: makePoints(1500, 5, 0.25, 1.2), mat: pointsMaterial(0.95, '#8fe6ff') }), []);
  const bokeh = useMemo(() => ({ geo: makePoints(180, 9, 6, 18), mat: pointsMaterial(0.2, '#3f73ff') }), []);
  const glowMats = useMemo(
    () =>
      cells.map(
        () =>
          new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffc27a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      ),
    [cells],
  );
  const glows = useRef<(THREE.Sprite | null)[]>([]);
  const hovered = useRef(-1);

  const { camera, gl } = useThree();
  const controls = useRef<{ target: THREE.Vector3; update: () => void; enabled: boolean; autoRotate: boolean } | null>(null);
  const intro = useRef(phase === 'entering' ? 0 : INTRO_S);
  const reduce = useMemo(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches, []);

  useEffect(() => {
    if (phase !== 'entering') camera.position.copy(CAM_END);
    else camera.position.copy(CAM_START);
    camera.lookAt(TARGET);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // scroll out past the far limit to return to the brain
  useEffect(() => {
    let pushes = 0;
    let last = 0;
    const onWheel = (e: WheelEvent) => {
      const c = controls.current;
      if (!c || e.deltaY <= 0) return;
      if (camera.position.distanceTo(c.target) < 72) return;
      const now = performance.now();
      pushes = now - last < 700 ? pushes + 1 : 1;
      last = now;
      if (pushes >= 2) {
        pushes = 0;
        onZoomOut();
      }
    };
    gl.domElement.addEventListener('wheel', onWheel, { passive: true });
    return () => gl.domElement.removeEventListener('wheel', onWheel);
  }, [gl, camera, onZoomOut]);

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const time = state.clock.elapsedTime;
    const c = controls.current;
    if (c) {
      if (phase === 'leaving') {
        c.enabled = false;
        const away = camera.position.clone().sub(c.target).normalize();
        camera.position.addScaledVector(away, dt * 60);
      } else if (intro.current < INTRO_S) {
        intro.current += Math.min(dtRaw, 0.25);
        const s = Math.min(1, intro.current / INTRO_S);
        const e = 1 - Math.pow(1 - s, 3);
        camera.position.lerpVectors(CAM_START, CAM_END, e);
        c.target.copy(TARGET);
        c.enabled = s >= 1;
      }
    }

    const fired = net.step(dt);
    for (let k = 0; k < fired.length; k++) click('tissue');
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const since = net.t - net.lastSpike[i];
      const flash = since < 6 ? Math.exp(-since * 3) : 0;
      const bright = hovered.current === i ? 1.75 : 1;
      cell.mem.uniforms.uSince.value = since < 5 ? since : -1;
      cell.mem.uniforms.uTime.value = time;
      cell.mem.uniforms.uBright.value = bright;
      cell.nuc.uniforms.uFlash.value = flash;
      cell.nuc.uniforms.uBright.value = bright;
      const gs = glows.current[i];
      if (gs) {
        const s = cell.somaR * 3.0 * (1 + 0.3 * flash);
        gs.scale.set(s, s, 1);
        glowMats[i].opacity = (0.3 + 0.7 * flash) * (hovered.current === i ? 1.3 : 1);
      }
    }
    specks.mat.uniforms.uTime.value = time;
    bokeh.mat.uniforms.uTime.value = time;

    if (hovered.current >= 0) {
      const i = hovered.current;
      const cell = cells[i];
      const since = net.t - net.lastSpike[i];
      const rate = net.t > 1 ? net.spikeCount[i] / net.t : 0;
      tissueHover.current = `${TYPE_NAME[cell.type]}${cell.inhibitory ? ' · inhibitory' : ' · excitatory'}\nlast spike ${since < 60 ? `${since.toFixed(1)} s` : '—'} ago · ${rate.toFixed(2)} Hz (display time)\nclick to study this cell type in the Neuron lab`;
    }
    c?.update();
  });

  return (
    <>
      <Backdrop />
      <points geometry={bokeh.geo} material={bokeh.mat} />
      <points geometry={specks.geo} material={specks.mat} />
      {cells.map((cell, i) => (
        <group key={i} position={cell.pos} rotation={cell.rot}>
          <mesh geometry={cell.geometry} material={cell.mem} />
          <mesh position={cell.nucleus} material={cell.nuc}>
            <sphereGeometry args={[cell.nucleusR, 24, 18]} />
          </mesh>
          <sprite ref={(s) => (glows.current[i] = s)} position={cell.nucleus} material={glowMats[i]} />
          {/* invisible hit target around the soma */}
          <mesh
            onPointerOver={(e) => {
              e.stopPropagation();
              hovered.current = i;
              gl.domElement.style.cursor = 'pointer';
            }}
            onPointerOut={() => {
              if (hovered.current === i) hovered.current = -1;
              tissueHover.current = null;
              gl.domElement.style.cursor = '';
            }}
            onClick={(e) => {
              e.stopPropagation();
              onPick(cell.type);
            }}
          >
            <sphereGeometry args={[cell.somaR * 1.9, 12, 10]} />
            <meshBasicMaterial colorWrite={false} depthWrite={false} />
          </mesh>
        </group>
      ))}
      <OrbitControls
        ref={controls as never}
        makeDefault
        target={TARGET}
        enableDamping
        dampingFactor={0.08}
        minDistance={6}
        maxDistance={74}
        autoRotate={!reduce && phase !== 'leaving'}
        autoRotateSpeed={0.25}
        onStart={() => {
          if (controls.current) controls.current.autoRotate = false;
        }}
      />
    </>
  );
}
