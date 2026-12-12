import * as THREE from 'three';
import type { PartId } from '../../data/neurons';
import { VOLT_GLSL, voltageUniforms } from '../../geometry/neuron/voltageMap';
import { NOISE } from '../brain/tissue/TissueField';

/**
 * Translucent "glass" look for the single-neuron model, matching the tissue fly-in.
 * Unlike the tissue view, the light here is not decorative: wherever the compartment
 * voltage depolarises (from the cable model), the membrane glows warm, so a spike is
 * seen travelling along the real simulated cell. In "Membrane voltage" mode the colour
 * map replaces the glass tint.
 */

type VU = ReturnType<typeof voltageUniforms>['uniforms'];

const TINT: Partial<Record<PartId, [string, string]>> = {
  // [deep, rim]
  myelin: ['#4e5fc4', '#eef0ff'],
  nodes: ['#1aa6d8', '#c8fbff'],
  ais: ['#2a6fe0', '#bdf2ff'],
  hillock: ['#3248d8', '#d6dcff'],
  boutons: ['#5a3ad6', '#ffd2f2'],
  terminals: ['#4a3ad6', '#e2d4ff'],
  receptorEndings: ['#2f62d8', '#c8f0ff'],
  targets: ['#283080', '#8a96d8'],
};

export interface GlassUniforms {
  uBright: { value: number };
  uSeed: { value: number };
  uTime: { value: number };
}

export function glassPartMaterial(part: PartId, vu: VU | null, seed = 1) {
  const [deep, rim] = TINT[part] ?? ['#2a38d6', '#cdd3ff'];
  // thin processes cover few pixels, so they need more gain to read as glowing glass
  const gain = part === 'soma' || part === 'nucleus' ? 1 : part === 'myelin' ? 1.3 : 2.1;
  return glassMaterial({ deep, rim, gain, seed, vu });
}

export interface GlassOptions {
  deep?: string;
  rim?: string;
  gain?: number;
  seed?: number;
  /** per-vertex voltage from the compartment texture (needs an aComp attribute) */
  vu?: VU | null;
  /** noise scale: larger for small scenes (the synapse is ~15 units across) */
  noiseScale?: number;
  /** honour renderer clipping planes (cut-away views) */
  clipping?: boolean;
}

/**
 * Fresnel-rimmed, additive "glass" membrane. Without a voltage texture, uHeat (0..1) lights the
 * whole surface warm, e.g. from a single-compartment model's membrane potential.
 */
export function glassMaterial({ deep = '#2a38d6', rim = '#cdd3ff', gain = 1, seed = 1, vu = null, noiseScale = 1, clipping = false }: GlassOptions) {
  const volt = !!vu;
  return new THREE.ShaderMaterial({
    defines: volt ? { USE_VOLT: '' } : {},
    clipping,
    uniforms: {
      ...(vu ?? {}),
      uDeep: { value: new THREE.Color(deep) },
      uRim: { value: new THREE.Color(rim) },
      uCyan: { value: new THREE.Color('#38c8ff') },
      uHot: { value: new THREE.Color('#ffd6a0') },
      uBright: { value: 1 },
      uSeed: { value: seed * 1.37 },
      uTime: { value: 0 },
      uNear: { value: 1.5 },
      uGain: { value: gain },
      uHeat: { value: 0 },
      uNoise: { value: noiseScale },
    },
    vertexShader: /* glsl */ `
      #ifdef USE_VOLT
      attribute float aComp;
      uniform sampler2D uVolt;
      uniform vec2 uVSize;
      #endif
      varying float vVolt;
      varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying float vDepth;
      #include <clipping_planes_pars_vertex>
      void main() {
        vec3 p = position;
        vec3 n = normal;
        #ifdef USE_INSTANCING
          p = (instanceMatrix * vec4(p, 1.0)).xyz;
          n = mat3(instanceMatrix) * n;
        #endif
        vObj = p;
        #ifdef USE_VOLT
          vVolt = texture2D(uVolt, vec2((mod(aComp, uVSize.x) + 0.5) / uVSize.x, (floor(aComp / uVSize.x) + 0.5) / uVSize.y)).r;
        #else
          vVolt = -65.0;
        #endif
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vec4 mvPosition = mv;
        #include <clipping_planes_vertex>
        vDepth = -mv.z;
        vN = normalize(normalMatrix * n);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uDeep, uRim, uCyan, uHot;
      uniform float uBright, uSeed, uTime, uNear, uGain, uHeat, uNoise;
      #include <clipping_planes_pars_fragment>
      #ifdef USE_VOLT
      uniform float uVMode;
      #endif
      varying float vVolt;
      varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying float vDepth;
      ${NOISE}
      ${VOLT_GLSL}
      void main() {
        #include <clipping_planes_fragment>
        float fres = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float rim = pow(fres, 1.7);
        float mott = fbm(vObj * 0.6 * uNoise + uSeed);
        float veins = 1.0 - smoothstep(0.0, 0.08, abs(fbm(vObj * 0.35 * uNoise + uSeed * 1.7 + vec3(0.0, uTime * 0.03, 0.0)) - 0.5));
        vec3 col = mix(uDeep, uRim, rim) * (0.12 + 0.9 * rim) * (0.6 + 0.8 * mott);
        col += uCyan * veins * 0.2 * (0.3 + rim);
        // the model's depolarisation lights the membrane: rest is dark, a spike glows warm
        float hot = max(smoothstep(-55.0, 15.0, vVolt), uHeat);
        col += uHot * hot * (0.3 + 0.9 * rim);
        #ifdef USE_VOLT
          vec3 vc = voltColor(vVolt);
          vec3 vcol = vc * (0.3 + 1.1 * rim) * (0.75 + 0.5 * mott) + vc * 0.55 * smoothstep(-62.0, 0.0, vVolt);
          col = mix(col, vcol, uVMode);
        #endif
        float fade = smoothstep(uNear, uNear * 3.0, vDepth);
        gl_FragColor = vec4(col * uGain * uBright * fade, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

/** Glowing red/yellow nucleus; flashes with the somatic voltage. */
export function glassNucleusMaterial(vu: VU) {
  return new THREE.ShaderMaterial({
    uniforms: { ...vu, uBright: { value: 1 }, uSeed: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uBright, uVMode;
      uniform sampler2D uVolt;
      uniform vec2 uVSize;
      varying vec3 vN; varying vec3 vV;
      ${VOLT_GLSL}
      void main() {
        float uSoma = texture2D(uVolt, vec2(0.5 / uVSize.x, 0.5 / uVSize.y)).r; // compartment 0 is the soma
        float fres = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        vec3 c = mix(vec3(1.0, 0.9, 0.62), vec3(1.0, 0.12, 0.34), smoothstep(0.0, 0.75, fres));
        float flash = smoothstep(-55.0, 20.0, uSoma);
        c *= 0.42 + 0.8 * flash;
        vec3 vc = voltColor(uSoma) * (0.5 + 0.8 * fres);
        gl_FragColor = vec4(mix(c, vc, uVMode * 0.6) * uBright, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}
