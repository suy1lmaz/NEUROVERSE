import * as THREE from 'three';
import { BrunelNetwork } from '../../sim/network/brunel';

/** Shared state and helpers for the Network 3D scenes. */

export const netHover: { current: string | null } = { current: null };

export function neuronInfo(n: BrunelNetwork, i: number): string {
  const exc = i < n.NE;
  const since = n.t - n.lastSpike[i];
  const refr = n.t < n.refUntil[i];
  const out = n.outStart[i + 1] - n.outStart[i];
  const lines = [
    `${exc ? 'Excitatory' : 'Inhibitory'} neuron #${i}${n.silenced[i] ? ' (silenced)' : ''}`,
    `V = ${n.V[i].toFixed(1)} mV above rest (θ = ${n.p.theta} mV)${refr ? ' · refractory' : ''}`,
    `rate (500-ms average) = ${n.rateEMA[i].toFixed(1)} Hz`,
    `last spike: ${since < 1e6 ? `${since.toFixed(1)} ms ago` : 'none yet'}`,
    `inputs ${n.CE} E + ${n.CI} I · outputs ${out}`,
  ];
  if (n.stimUntil[i] > n.t) lines.push(`stimulated: +${n.stimDrive[i]} mV/ms for ${(n.stimUntil[i] - n.t).toFixed(0)} ms more`);
  return lines.join('\n');
}

/** Float texture holding each neuron's last spike time (R) and V/θ (G), laid out 256 wide. */
export function makeStateTexture(N: number) {
  const W = 256;
  const H = Math.ceil(N / W);
  const data = new Float32Array(W * H * 4).fill(-1e6);
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  const fill = (n: BrunelNetwork) => {
    const th = n.p.theta;
    for (let i = 0; i < n.N; i++) {
      data[i * 4] = n.lastSpike[i];
      data[i * 4 + 1] = n.V[i] / th;
    }
    tex.needsUpdate = true;
  };
  return { tex, W, H, fill };
}

/**
 * Synapse lines that carry a pulse from pre to post exactly one synaptic delay after the
 * presynaptic spike (model time). Per-vertex: aPre (neuron id), aT (0 at pre, 1 at post), aType.
 */
export const synapseVS = /* glsl */ `
  attribute float aPre;
  attribute float aT;
  attribute float aType;
  attribute float aGain;
  uniform sampler2D uState;
  uniform vec2 uTexSize;
  uniform float uNow;
  uniform float uDelay;
  varying float vI;
  varying float vType;
  varying float vGain;
  void main() {
    vec2 uv = vec2((mod(aPre, uTexSize.x) + 0.5) / uTexSize.x, (floor(aPre / uTexSize.x) + 0.5) / uTexSize.y);
    float since = uNow - texture2D(uState, uv).r;
    float p = since / uDelay;
    float pulse = (since >= 0.0 && p < 1.15) ? exp(-pow((aT - p) / 0.08, 2.0)) : 0.0;
    float trail = (since >= 0.0 && aT < p && p < 3.0) ? 0.3 * exp(-(p - aT) * 2.0) : 0.0;
    vI = pulse + trail;
    vType = aType;
    vGain = aGain;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
export const synapseFS = /* glsl */ `
  uniform vec3 uExc;
  uniform vec3 uInh;
  uniform float uBase;
  varying float vI;
  varying float vType;
  varying float vGain;
  void main() {
    vec3 base = mix(uExc, uInh, vType);
    gl_FragColor = vec4(base * (0.4 + 2.4 * vI), (uBase + (1.0 - uBase) * vI) * vGain);
  }`;

export function synapseMaterial(tex: THREE.Texture, W: number, H: number, base = 0.1) {
  return new THREE.ShaderMaterial({
    vertexShader: synapseVS,
    fragmentShader: synapseFS,
    uniforms: {
      uState: { value: tex },
      uTexSize: { value: new THREE.Vector2(W, H) },
      uNow: { value: 0 },
      uDelay: { value: 1.5 },
      uBase: { value: base },
      uExc: { value: new THREE.Color('#0aa8bb') },
      uInh: { value: new THREE.Color('#8b6cf0') },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Build line geometry for synapses (pre → post) with `seg` segments each, optionally arched. */
export function synapseGeometry(
  list: { pre: number; a: THREE.Vector3; b: THREE.Vector3; exc: boolean; gain?: number }[],
  seg: number,
  lift: (a: THREE.Vector3, b: THREE.Vector3) => THREE.Vector3,
) {
  const n = list.length * seg * 2;
  const pos = new Float32Array(n * 3);
  const aPre = new Float32Array(n);
  const aT = new Float32Array(n);
  const aType = new Float32Array(n);
  const aGain = new Float32Array(n);
  let o = 0;
  const p = new THREE.Vector3();
  for (const s of list) {
    const c = s.a.clone().lerp(s.b, 0.5).add(lift(s.a, s.b));
    const curve = new THREE.QuadraticBezierCurve3(s.a, c, s.b);
    for (let k = 0; k < seg; k++) {
      for (const u of [k / seg, (k + 1) / seg]) {
        curve.getPoint(u, p);
        pos[o * 3] = p.x;
        pos[o * 3 + 1] = p.y;
        pos[o * 3 + 2] = p.z;
        aPre[o] = s.pre;
        aT[o] = u;
        aType[o] = s.exc ? 0 : 1;
        aGain[o] = s.gain ?? 1;
        o++;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aPre', new THREE.BufferAttribute(aPre, 1));
  g.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
  g.setAttribute('aType', new THREE.BufferAttribute(aType, 1));
  g.setAttribute('aGain', new THREE.BufferAttribute(aGain, 1));
  return g;
}
