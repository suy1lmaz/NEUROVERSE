import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Optional replacement of procedural meshes by real atlas-derived meshes.
 *
 * Place files in `public/models/brain/` with a `manifest.json` such as:
 *
 * {
 *   "space": "MNI",            // coordinates in MNI-152 millimetres (RAS: x right, y anterior, z superior)
 *   "items": {
 *     "right:frontal": "frontal_rh.glb",
 *     "left:frontal": "frontal_lh.glb",
 *     "thalamus": "thalamus_bilateral.glb",
 *     "cerebellum": "cerebellum.glb"
 *   }
 * }
 *
 * Keys are scene item keys: `${hemisphere}:${lobe}` for cortical lobes
 * (prefrontal, frontal, parietal, temporal, occipital), and `cerebellum`, `brainstem`,
 * `thalamus`, `hypothalamus`, `hippocampus`, `amygdala`, `caudate`, `putamen`, `pallidus`,
 * `nigra`, `corpusCallosum` for the rest. Meshes can come from e.g. FreeSurfer fsaverage
 * surfaces or segmentations of a licensed atlas, exported to glTF.
 * Any item not listed keeps its procedural geometry. If no manifest exists, nothing happens.
 */
export async function loadAtlasOverrides(base = '/models/brain/'): Promise<Map<string, THREE.BufferGeometry>> {
  const out = new Map<string, THREE.BufferGeometry>();
  let manifest: { space?: string; items?: Record<string, string> };
  try {
    const res = await fetch(`${base}manifest.json`, { cache: 'no-cache' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return out;
    manifest = await res.json();
  } catch {
    return out;
  }
  const loader = new GLTFLoader();
  // MNI (x right, y anterior, z superior; mm) → scene (x right, y superior, z anterior; cm)
  const mniToScene = new THREE.Matrix4().set(0.1, 0, 0, 0, 0, 0, 0.1, 0, 0, 0.1, 0, 0, 0, 0, 0, 1);
  await Promise.all(
    Object.entries(manifest.items ?? {}).map(async ([key, file]) => {
      try {
        const gltf = await loader.loadAsync(base + file);
        const parts: THREE.BufferGeometry[] = [];
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const g = m.geometry.clone();
          g.applyMatrix4(m.matrixWorld);
          for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
          parts.push(g.index ? g : g);
        });
        if (!parts.length) return;
        const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
        if (!merged) return;
        if ((manifest.space ?? 'MNI') === 'MNI') {
          merged.applyMatrix4(mniToScene);
          // the axis swap mirrors handedness → restore triangle winding
          const idx = merged.getIndex();
          if (idx) {
            const a = idx.array as Uint32Array;
            for (let i = 0; i < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]];
          } else {
            const p = merged.getAttribute('position') as THREE.BufferAttribute;
            for (let i = 0; i < p.count; i += 3) {
              const x = p.getX(i + 1), y = p.getY(i + 1), z = p.getZ(i + 1);
              p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
              p.setXYZ(i + 2, x, y, z);
            }
          }
        }
        merged.computeVertexNormals();
        merged.computeBoundingSphere();
        out.set(key, merged);
      } catch (e) {
        console.warn(`[atlas] could not load ${file} for ${key}:`, e);
      }
    }),
  );
  return out;
}
