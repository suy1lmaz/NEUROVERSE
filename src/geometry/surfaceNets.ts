/**
 * Naive Surface Nets isosurface extraction (Gibson 1998 / Mikola Lysenko's formulation).
 * Produces a smooth, watertight quad mesh (triangulated) of the zero level set of a
 * scalar field sampled on a regular grid. Negative = inside.
 */

export interface Grid {
  nx: number;
  ny: number;
  nz: number;
  origin: [number, number, number];
  step: number;
  values: Float32Array; // index = x + nx*(y + ny*z)
}

export interface MeshData {
  positions: Float32Array;
  indices: Uint32Array;
}

/**
 * Detail field. Receives the coarse value and the coarse field's outward unit normal
 * (estimated from the already-sampled coarse grid), so it need not re-evaluate it.
 */
export type DetailFn = (x: number, y: number, z: number, c: number, nx: number, ny: number, nz: number) => number;

export function sampleGrid(
  f: DetailFn,
  min: [number, number, number],
  max: [number, number, number],
  step: number,
  coarse: (x: number, y: number, z: number) => number,
  /** detail is evaluated only where −bandIn < coarse < bandOut (detail may only carve inward) */
  bandIn = 1.5,
  bandOut = 0.05,
): Grid {
  const nx = Math.ceil((max[0] - min[0]) / step) + 1;
  const ny = Math.ceil((max[1] - min[1]) / step) + 1;
  const nz = Math.ceil((max[2] - min[2]) / step) + 1;
  const cg = new Float32Array(nx * ny * nz);
  // pass 1: cheap coarse field everywhere
  let o = 0;
  for (let k = 0; k < nz; k++) {
    const z = min[2] + k * step;
    for (let j = 0; j < ny; j++) {
      const y = min[1] + j * step;
      for (let i = 0; i < nx; i++, o++) cg[o] = coarse(min[0] + i * step, y, z);
    }
  }
  // pass 2: detail only in the band near the surface, with grid-gradient normals
  const values = new Float32Array(cg);
  const sy = nx;
  const sz = nx * ny;
  o = 0;
  for (let k = 0; k < nz; k++) {
    const z = min[2] + k * step;
    for (let j = 0; j < ny; j++) {
      const y = min[1] + j * step;
      for (let i = 0; i < nx; i++, o++) {
        const c = cg[o];
        if (c > bandOut || c < -bandIn) continue;
        const gx = (i > 0 && i < nx - 1 ? cg[o + 1] - cg[o - 1] : 0) || 1e-6;
        const gy = j > 0 && j < ny - 1 ? cg[o + sy] - cg[o - sy] : 0;
        const gz = k > 0 && k < nz - 1 ? cg[o + sz] - cg[o - sz] : 0;
        const gl = Math.sqrt(gx * gx + gy * gy + gz * gz);
        values[o] = f(min[0] + i * step, y, z, c, gx / gl, gy / gl, gz / gl);
      }
    }
  }
  return { nx, ny, nz, origin: min, step, values };
}

const CUBE_EDGES = (() => {
  // 12 edges of a unit cube as pairs of corner indices (corner bit i = x, 2 = y, 4 = z)
  const e: number[] = [];
  for (let i = 0; i < 8; i++)
    for (let j = 1; j <= 4; j <<= 1) {
      const p = i ^ j;
      if (i <= p) e.push(i, p);
    }
  return e;
})();

export function surfaceNets(g: Grid): MeshData {
  const { nx, ny, nz, values, origin, step } = g;
  const vIndex = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const idx: number[] = [];
  const corner = new Float32Array(8);
  const at = (i: number, j: number, k: number) => values[i + nx * (j + ny * k)];

  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const v = at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1));
          corner[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (let e = 0; e < 24; e += 2) {
          const a = CUBE_EDGES[e];
          const b = CUBE_EDGES[e + 1];
          const va = corner[a];
          const vb = corner[b];
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          sx += (a & 1) + t * ((b & 1) - (a & 1));
          sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
          sz += ((a >> 2) & 1) + t * (((b >> 2) & 1) - ((a >> 2) & 1));
          n++;
        }
        vIndex[i + nx * (j + ny * k)] = pos.length / 3;
        pos.push(origin[0] + (i + sx / n) * step, origin[1] + (j + sy / n) * step, origin[2] + (k + sz / n) * step);
      }

  // quads across sign-changing grid edges
  const cell = (i: number, j: number, k: number) => vIndex[i + nx * (j + ny * k)];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, d, c, a, c, b);
    else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const v0 = at(i, j, k) < 0;
        if (i < nx - 1 && v0 !== at(i + 1, j, k) < 0)
          quad(cell(i, j - 1, k - 1), cell(i, j, k - 1), cell(i, j, k), cell(i, j - 1, k), v0);
        if (j < ny - 1 && v0 !== at(i, j + 1, k) < 0)
          quad(cell(i - 1, j, k - 1), cell(i - 1, j, k), cell(i, j, k), cell(i, j, k - 1), v0);
        if (k < nz - 1 && v0 !== at(i, j, k + 1) < 0)
          quad(cell(i - 1, j - 1, k), cell(i, j - 1, k), cell(i, j, k), cell(i - 1, j, k), v0);
      }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

/** Laplacian smoothing (in place), keeps mesh shape but removes grid stair-stepping. */
export function smoothMesh(m: MeshData, iterations = 2, lambda = 0.5) {
  const nv = m.positions.length / 3;
  const nbrStart = new Int32Array(nv + 1);
  const ix = m.indices;
  for (let t = 0; t < ix.length; t++) nbrStart[ix[t] + 1] += 2;
  for (let i = 0; i < nv; i++) nbrStart[i + 1] += nbrStart[i];
  const nbr = new Int32Array(nbrStart[nv]);
  const fill = nbrStart.slice(0, nv);
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t];
    const b = ix[t + 1];
    const c = ix[t + 2];
    nbr[fill[a]++] = b;
    nbr[fill[a]++] = c;
    nbr[fill[b]++] = c;
    nbr[fill[b]++] = a;
    nbr[fill[c]++] = a;
    nbr[fill[c]++] = b;
  }
  const P = m.positions;
  const tmp = new Float32Array(P.length);
  for (let it = 0; it < iterations; it++) {
    for (let i = 0; i < nv; i++) {
      const s = nbrStart[i];
      const e = nbrStart[i + 1];
      if (e === s) {
        tmp[i * 3] = P[i * 3];
        tmp[i * 3 + 1] = P[i * 3 + 1];
        tmp[i * 3 + 2] = P[i * 3 + 2];
        continue;
      }
      let x = 0;
      let y = 0;
      let z = 0;
      for (let k = s; k < e; k++) {
        const n = nbr[k];
        x += P[n * 3];
        y += P[n * 3 + 1];
        z += P[n * 3 + 2];
      }
      const c = e - s;
      tmp[i * 3] = P[i * 3] + lambda * (x / c - P[i * 3]);
      tmp[i * 3 + 1] = P[i * 3 + 1] + lambda * (y / c - P[i * 3 + 1]);
      tmp[i * 3 + 2] = P[i * 3 + 2] + lambda * (z / c - P[i * 3 + 2]);
    }
    P.set(tmp);
  }
}
