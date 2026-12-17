import type { ScalarGrid } from '../vectors/types';
import type { Vec3 } from './vec3';

/** Samples fn at origin + spacing·(i, j, k); x varies fastest. Exact up to fn's own error. */
export function sampleGrid(
  fn: (p: Vec3) => number,
  origin: Vec3,
  spacing: number,
  n: [number, number, number],
): ScalarGrid {
  const [nx, ny, nz] = n;
  const values = new Float64Array(nx * ny * nz);
  const p: Vec3 = [0, 0, 0];
  let idx = 0;
  for (let k = 0; k < nz; k++) {
    p[2] = origin[2] + spacing * k;
    for (let j = 0; j < ny; j++) {
      p[1] = origin[1] + spacing * j;
      for (let i = 0; i < nx; i++) {
        p[0] = origin[0] + spacing * i;
        values[idx++] = fn(p);
      }
    }
  }
  return { nx, ny, nz, origin: [origin[0], origin[1], origin[2]], spacing, values };
}

// Kuhn decomposition of a cube into 6 tetrahedra around the diagonal 0–7 (corner bits: x=1, y=2, z=4).
// All cubes use the same split, so the face diagonals of neighbouring cubes coincide.
const TETS: number[][] = [
  [0, 1, 3, 7],
  [0, 1, 5, 7],
  [0, 2, 3, 7],
  [0, 2, 6, 7],
  [0, 4, 5, 7],
  [0, 4, 6, 7],
];

/**
 * Marching tetrahedra on the Kuhn split of every cell. Vertices sit on grid edges (linear
 * interpolation, error O(h²)) and are welded by edge, so closed surfaces are watertight.
 * A sample counts as "high" when value ≥ level. Counter-clockwise triangles face increasing values.
 */
export function extractIsosurface(
  grid: ScalarGrid,
  level: number,
): { positions: Float64Array; indices: Uint32Array } {
  const { nx, ny, nz, origin, spacing: h, values } = grid;
  const total = nx * ny * nz;
  const pos: number[] = [];
  const idx: number[] = [];
  const edgeMap = new Map<number, number>();
  const cornerOff = new Int32Array(8);
  for (let c = 0; c < 8; c++) cornerOff[c] = (c & 1) + nx * (((c >> 1) & 1) + ny * ((c >> 2) & 1));
  const cg = new Int32Array(4); // grid indices of the current tet's corners
  const cv = new Float64Array(4);

  const vertex = (a: number, b: number): number => {
    // a, b: grid indices of the edge ends (any order)
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = lo * total + hi;
    let id = edgeMap.get(key);
    if (id !== undefined) return id;
    const vl = values[lo];
    const vh = values[hi];
    const t = (level - vl) / (vh - vl);
    const lx = lo % nx, ly = ((lo / nx) | 0) % ny, lz = (lo / (nx * ny)) | 0;
    const hx = hi % nx, hy = ((hi / nx) | 0) % ny, hz = (hi / (nx * ny)) | 0;
    id = pos.length / 3;
    pos.push(
      origin[0] + h * (lx + t * (hx - lx)),
      origin[1] + h * (ly + t * (hy - ly)),
      origin[2] + h * (lz + t * (hz - lz)),
    );
    edgeMap.set(key, id);
    return id;
  };

  // Emit triangle (p,q,r) oriented so its normal has non-negative component along d = high − low.
  const emit = (p: number, q: number, r: number, dx: number, dy: number, dz: number) => {
    const ax = pos[3 * q] - pos[3 * p], ay = pos[3 * q + 1] - pos[3 * p + 1], az = pos[3 * q + 2] - pos[3 * p + 2];
    const bx = pos[3 * r] - pos[3 * p], by = pos[3 * r + 1] - pos[3 * p + 1], bz = pos[3 * r + 2] - pos[3 * p + 2];
    const d = (ay * bz - az * by) * dx + (az * bx - ax * bz) * dy + (ax * by - ay * bx) * dz;
    if (d >= 0) idx.push(p, q, r);
    else idx.push(p, r, q);
  };

  for (let k = 0; k + 1 < nz; k++) {
    for (let j = 0; j + 1 < ny; j++) {
      for (let i = 0; i + 1 < nx; i++) {
        const base = i + nx * (j + ny * k);
        let any = 0;
        for (let c = 0; c < 8; c++) any += values[base + cornerOff[c]] >= level ? 1 : 0;
        if (any === 0 || any === 8) continue;
        for (let t = 0; t < 6; t++) {
          const tet = TETS[t];
          let nh = 0;
          for (let m = 0; m < 4; m++) {
            cg[m] = base + cornerOff[tet[m]];
            cv[m] = values[cg[m]];
            if (cv[m] >= level) nh++;
          }
          if (nh === 0 || nh === 4) continue;
          // Corner coordinates in grid units for the direction vector.
          const hiIdx: number[] = [];
          const loIdx: number[] = [];
          for (let m = 0; m < 4; m++) (cv[m] >= level ? hiIdx : loIdx).push(m);
          let dx = 0, dy = 0, dz = 0;
          const nHi = hiIdx.length, nLo = loIdx.length;
          for (const m of hiIdx) {
            const c = tet[m];
            dx += (c & 1) / nHi; dy += ((c >> 1) & 1) / nHi; dz += ((c >> 2) & 1) / nHi;
          }
          for (const m of loIdx) {
            const c = tet[m];
            dx -= (c & 1) / nLo; dy -= ((c >> 1) & 1) / nLo; dz -= ((c >> 2) & 1) / nLo;
          }
          if (nHi === 1 || nLo === 1) {
            const s = nHi === 1 ? hiIdx[0] : loIdx[0];
            const others = nHi === 1 ? loIdx : hiIdx;
            const p = vertex(cg[s], cg[others[0]]);
            const q = vertex(cg[s], cg[others[1]]);
            const r = vertex(cg[s], cg[others[2]]);
            emit(p, q, r, dx, dy, dz);
          } else {
            const [a, b] = hiIdx;
            const [c, d] = loIdx;
            const p0 = vertex(cg[a], cg[c]);
            const p1 = vertex(cg[b], cg[c]);
            const p2 = vertex(cg[b], cg[d]);
            const p3 = vertex(cg[a], cg[d]);
            emit(p0, p1, p2, dx, dy, dz);
            emit(p0, p2, p3, dx, dy, dz);
          }
        }
      }
    }
  }
  return { positions: Float64Array.from(pos), indices: Uint32Array.from(idx) };
}
