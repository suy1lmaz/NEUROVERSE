import * as THREE from 'three';
import type { CompKind, MorphoCable } from '../../sim/neuron/compartmental';
import type { PartId } from '../../data/neurons';

/** Which compartment kinds each drawn part is coloured from. */
export const PART_KINDS: Partial<Record<PartId, CompKind[]>> = {
  dendrites: ['dendrite', 'spiny'],
  spines: ['spiny', 'dendrite'],
  receptorEndings: ['ending'],
  soma: ['soma'],
  nucleus: ['soma'],
  hillock: ['hillock'],
  ais: ['ais'],
  axon: ['axon', 'internode', 'node'],
  myelin: ['internode'],
  nodes: ['node'],
  terminals: ['terminal'],
  boutons: ['terminal', 'axon', 'node'],
};

/** Spatial hash of compartment segments for fast nearest-compartment lookups. */
export class CompartmentIndex {
  private cells = new Map<string, number[]>();
  private size = 1.5;
  constructor(
    private cable: MorphoCable,
    private kinds: CompKind[],
  ) {
    const s = this.size;
    for (let i = 0; i < cable.N; i++) {
      if (!kinds.includes(cable.kindOf(i))) continue;
      const a = [cable.a[i * 3], cable.a[i * 3 + 1], cable.a[i * 3 + 2]];
      const b = [cable.b[i * 3], cable.b[i * 3 + 1], cable.b[i * 3 + 2]];
      const lo = a.map((v, k) => Math.floor((Math.min(v, b[k]) - 0.5) / s));
      const hi = a.map((v, k) => Math.floor((Math.max(v, b[k]) + 0.5) / s));
      for (let x = lo[0]; x <= hi[0]; x++)
        for (let y = lo[1]; y <= hi[1]; y++)
          for (let z = lo[2]; z <= hi[2]; z++) {
            const key = `${x},${y},${z}`;
            const c = this.cells.get(key);
            if (c) c.push(i);
            else this.cells.set(key, [i]);
          }
    }
  }
  private dist2(i: number, px: number, py: number, pz: number) {
    const c = this.cable;
    const ax = c.a[i * 3];
    const ay = c.a[i * 3 + 1];
    const az = c.a[i * 3 + 2];
    const dx = c.b[i * 3] - ax;
    const dy = c.b[i * 3 + 1] - ay;
    const dz = c.b[i * 3 + 2] - az;
    const l2 = dx * dx + dy * dy + dz * dz;
    let u = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / l2 : 0;
    u = Math.max(0, Math.min(1, u));
    return (ax + dx * u - px) ** 2 + (ay + dy * u - py) ** 2 + (az + dz * u - pz) ** 2;
  }
  nearest(px: number, py: number, pz: number): number {
    const s = this.size;
    const cx = Math.floor(px / s);
    const cy = Math.floor(py / s);
    const cz = Math.floor(pz / s);
    for (let r = 0; r <= 6; r++) {
      let best = -1;
      let bd = Infinity;
      for (let x = cx - r; x <= cx + r; x++)
        for (let y = cy - r; y <= cy + r; y++)
          for (let z = cz - r; z <= cz + r; z++) {
            if (r > 0 && Math.abs(x - cx) < r && Math.abs(y - cy) < r && Math.abs(z - cz) < r) continue;
            const list = this.cells.get(`${x},${y},${z}`);
            if (!list) continue;
            for (const i of list) {
              const d = this.dist2(i, px, py, pz);
              if (d < bd) {
                bd = d;
                best = i;
              }
            }
          }
      if (best >= 0) return best;
    }
    return this.cable.nearest(new THREE.Vector3(px, py, pz), (k) => this.kinds.includes(k));
  }
}

/** Per-vertex compartment index for a part's merged geometry. */
export function compartmentAttribute(geo: THREE.BufferGeometry, cable: MorphoCable, part: PartId): THREE.BufferAttribute | null {
  const kinds = PART_KINDS[part];
  if (!kinds) return null;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const out = new Float32Array(pos.count);
  if (kinds.length === 1 && kinds[0] === 'soma') return new THREE.BufferAttribute(out, 1);
  const idx = new CompartmentIndex(cable, kinds);
  for (let v = 0; v < pos.count; v++) out[v] = idx.nearest(pos.getX(v), pos.getY(v), pos.getZ(v));
  return new THREE.BufferAttribute(out, 1);
}

/** Shared uniforms: voltage texture and display mode. */
export function voltageUniforms(N: number) {
  const W = 256;
  const H = Math.max(1, Math.ceil(N / W));
  const data = new Float32Array(W * H * 4).fill(-65);
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  return {
    data,
    uniforms: { uVolt: { value: tex }, uVSize: { value: new THREE.Vector2(W, H) }, uVMode: { value: 0 } },
  };
}

/** GLSL colour map for membrane potential (mV); also mirrored in JS below. */
export const VOLT_GLSL = /* glsl */ `
  vec3 voltColor(float v) {
    vec3 c0 = vec3(0.10, 0.12, 0.55);  // -85
    vec3 c1 = vec3(0.05, 0.20, 0.30);  // -65 rest
    vec3 c2 = vec3(0.10, 0.75, 0.90);  // -45
    vec3 c3 = vec3(0.70, 1.00, 0.90);  // -10
    vec3 c4 = vec3(1.00, 0.92, 0.55);  // +35
    if (v < -65.0) return mix(c0, c1, clamp((v + 85.0) / 20.0, 0.0, 1.0));
    if (v < -45.0) return mix(c1, c2, (v + 65.0) / 20.0);
    if (v < -10.0) return mix(c2, c3, (v + 45.0) / 35.0);
    return mix(c3, c4, clamp((v + 10.0) / 45.0, 0.0, 1.0));
  }`;

export function voltColorJS(v: number, out: THREE.Color) {
  const stops: [number, number, number, number][] = [
    [-85, 0.1, 0.12, 0.55],
    [-65, 0.05, 0.2, 0.3],
    [-45, 0.1, 0.75, 0.9],
    [-10, 0.7, 1, 0.9],
    [35, 1, 0.92, 0.55],
  ];
  if (v <= stops[0][0]) return out.setRGB(stops[0][1], stops[0][2], stops[0][3]);
  for (let k = 1; k < stops.length; k++)
    if (v <= stops[k][0]) {
      const a = stops[k - 1];
      const b = stops[k];
      const u = (v - a[0]) / (b[0] - a[0]);
      return out.setRGB(a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u);
    }
  const l = stops[stops.length - 1];
  return out.setRGB(l[1], l[2], l[3]);
}

/** Patch a standard/physical material so it can be coloured by the voltage texture. */
export function injectVoltage(mat: THREE.Material, uniforms: ReturnType<typeof voltageUniforms>['uniforms'], instanced = false) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aComp;
        uniform sampler2D uVolt;
        uniform vec2 uVSize;
        varying float vVolt;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vVolt = texture2D(uVolt, vec2((mod(aComp, uVSize.x) + 0.5) / uVSize.x, (floor(aComp / uVSize.x) + 0.5) / uVSize.y)).r;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uVMode;
        varying float vVolt;
        ${VOLT_GLSL}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec3 vc = voltColor(vVolt);
        diffuseColor.rgb = mix(diffuseColor.rgb, vc * 0.35, uVMode);
        totalEmissiveRadiance = mix(totalEmissiveRadiance, vc * (0.55 + 1.3 * smoothstep(-62.0, 0.0, vVolt)), uVMode);`,
      );
  };
  mat.customProgramCacheKey = () => `volt${instanced ? 'I' : ''}`;
  mat.needsUpdate = true;
}
