import * as THREE from 'three';
import { FUNCTIONAL_AREAS, areaAt } from '../../data/functionalAreas';
import type { BuildPart, HemisphereResult } from './brainBuild';
import { LOBE_IDS } from './cortexShape';
import { cacheGet, cachePut } from '../meshCache';

export interface HemisphereSurface {
  side: 'left' | 'right';
  /** per-vertex shading factor from sulcal depth */
  shade: Float32Array;
  /** per-vertex functional area index (−1 = unassigned association cortex) */
  area: Int8Array;
  /** the colour attribute shared by all lobe meshes of this hemisphere (repainted in place) */
  color: THREE.BufferAttribute;
  positions: Float32Array;
}

export interface BrainGeometry {
  /** lobe geometries per hemisphere: key `${side}:${lobe}` */
  lobes: Map<string, THREE.BufferGeometry>;
  lobeCentroids: Map<string, THREE.Vector3>;
  /** label anchors of functional areas: key `${areaId}:${side}` */
  areaCentroids: Map<string, THREE.Vector3>;
  hemispheres: HemisphereSurface[];
  cerebellum: THREE.BufferGeometry;
  buildMs: number;
}

let cache: Promise<BrainGeometry> | null = null;

function paintShade(shade: Float32Array, out: Float32Array) {
  for (let i = 0; i < shade.length; i++) {
    const s = shade[i];
    // slightly cooler tint in the depths of sulci
    out[i * 3] = s * s;
    out[i * 3 + 1] = s * (0.92 + 0.08 * s);
    out[i * 3 + 2] = s * (0.96 + 0.04 * s) + (1 - s) * 0.08;
  }
}

const AREA_RGB = FUNCTIONAL_AREAS.map((a) => new THREE.Color(a.color));

/**
 * Repaint the cortex colour buffers: plain sulcal shading, or the functional-area map
 * (optionally emphasising one area).
 */
export function paintCortex(g: BrainGeometry, functional: boolean, selectedArea: string | null) {
  const selIdx = FUNCTIONAL_AREAS.findIndex((a) => a.id === selectedArea);
  for (const h of g.hemispheres) {
    const out = h.color.array as Float32Array;
    if (!functional) paintShade(h.shade, out);
    else {
      for (let i = 0; i < h.shade.length; i++) {
        const s = h.shade[i];
        const a = h.area[i];
        let r = 0.5 * s;
        let gg = 0.52 * s;
        let b = 0.56 * s;
        if (a >= 0) {
          const c = AREA_RGB[a];
          const k = selIdx < 0 ? 0.85 : a === selIdx ? 1.25 : 0.22;
          r = c.r * s * k + r * (1 - Math.min(1, k)) * 0.6;
          gg = c.g * s * k + gg * (1 - Math.min(1, k)) * 0.6;
          b = c.b * s * k + b * (1 - Math.min(1, k)) * 0.6;
        } else if (selIdx >= 0) {
          r *= 0.55;
          gg *= 0.55;
          b *= 0.55;
        }
        out[i * 3] = r;
        out[i * 3 + 1] = gg;
        out[i * 3 + 2] = b;
      }
    }
    h.color.needsUpdate = true;
  }
}

/**
 * Builds the procedural cortex and cerebellum in three parallel Web Workers
 * (left hemisphere, right hemisphere, cerebellum). Result is cached for the session.
 */
export function loadBrainGeometry(onProgress?: (p: number) => void): Promise<BrainGeometry> {
  if (cache) return cache;
  const step = 0.07; // ≈ 0.7 mm voxels — high-detail cortex
  const t0 = performance.now();
  const parts: BuildPart[] = ['left', 'right', 'cerebellum'];
  let done = 0;
  const KEY = `brain-v3-step${step}`;
  const build = () =>
    parts.map(
      (part) =>
        new Promise<{ part: BuildPart; data: unknown }>((resolve, reject) => {
        const w = new Worker(new URL('./brain.worker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (e) => {
          done++;
          onProgress?.(done / parts.length);
          resolve(e.data);
          w.terminate();
        };
        w.onerror = (err) => {
          reject(err);
          w.terminate();
        };
        w.postMessage({ step, part });
      }),
    );
  const getResults = async () => {
    const hit = await cacheGet<{ part: BuildPart; data: unknown }[]>(KEY);
    if (hit) {
      onProgress?.(1);
      return hit;
    }
    const res = await Promise.all(build());
    void cachePut(KEY, res); // best-effort; the arrays are only read afterwards, never mutated
    return res;
  };
  cache = getResults().then((results) => {
    const lobes = new Map<string, THREE.BufferGeometry>();
    const lobeCentroids = new Map<string, THREE.Vector3>();
    const areaCentroids = new Map<string, THREE.Vector3>();
    const hemispheres: HemisphereSurface[] = [];
    const cerebellum = new THREE.BufferGeometry();
    for (const r of results) {
      if (r.part === 'cerebellum') {
        const c = r.data as { positions: Float32Array; indices: Uint32Array; shade: Float32Array };
        const col = new Float32Array(c.shade.length * 3);
        paintShade(c.shade, col);
        cerebellum.setAttribute('position', new THREE.BufferAttribute(c.positions, 3));
        cerebellum.setAttribute('color', new THREE.BufferAttribute(col, 3));
        cerebellum.setIndex(new THREE.BufferAttribute(c.indices, 1));
        cerebellum.computeVertexNormals();
        cerebellum.computeBoundingSphere();
      } else {
        const h = r.data as HemisphereResult;
        // one shared vertex buffer per hemisphere; normals from the full mesh → seamless lobes
        const full = new THREE.BufferGeometry();
        const posAttr = new THREE.BufferAttribute(h.positions, 3);
        full.setAttribute('position', posAttr);
        const all = new Uint32Array(h.lobeIndices.reduce((s, l) => s + l.length, 0));
        let o = 0;
        for (const l of h.lobeIndices) {
          all.set(l, o);
          o += l.length;
        }
        full.setIndex(new THREE.BufferAttribute(all, 1));
        full.computeVertexNormals();
        const nrm = full.getAttribute('normal');
        const colArr = new Float32Array(h.shade.length * 3);
        paintShade(h.shade, colArr);
        const col = new THREE.BufferAttribute(colArr, 3);
        // functional areas per vertex + label anchors (lateral-most third of each area)
        const nv = h.positions.length / 3;
        const area = new Int8Array(nv);
        const acc = FUNCTIONAL_AREAS.map(() => [0, 0, 0, 0]);
        const P = h.positions;
        for (let i = 0; i < nv; i++) {
          const x = P[i * 3];
          const a = areaAt(Math.abs(x), P[i * 3 + 1], P[i * 3 + 2], h.side);
          area[i] = a;
          if (a >= 0) {
            const s = acc[a];
            s[0] += x;
            s[1] += P[i * 3 + 1];
            s[2] += P[i * 3 + 2];
            s[3]++;
          }
        }
        acc.forEach(([x, y, z, n], k) => {
          if (n > 30) areaCentroids.set(`${FUNCTIONAL_AREAS[k].id}:${h.side}`, new THREE.Vector3(x / n, y / n, z / n));
        });
        hemispheres.push({ side: h.side, shade: h.shade, area, color: col, positions: h.positions });
        LOBE_IDS.forEach((lobe, k) => {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', posAttr);
          g.setAttribute('normal', nrm);
          g.setAttribute('color', col);
          g.setIndex(new THREE.BufferAttribute(h.lobeIndices[k], 1));
          g.computeBoundingSphere();
          g.userData.side = h.side;
          lobes.set(`${h.side}:${lobe}`, g);
          lobeCentroids.set(`${h.side}:${lobe}`, new THREE.Vector3(...h.centroids[k]));
        });
      }
    }
    return { lobes, lobeCentroids, areaCentroids, hemispheres, cerebellum, buildMs: performance.now() - t0 };
  });
  cache.catch(() => {
    cache = null;
  });
  return cache;
}
