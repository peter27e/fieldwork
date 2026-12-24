/**
 * Field geometry for Vectors mode, computed off the main thread by `fieldWorker.ts`: field lines,
 * equipotential surfaces, and the Gauss flux / Ampère circulation integrals. Pure physics, float64,
 * no worker or DOM globals, so it also runs (and is tested) outside a worker.
 */
import type { ClosedLoop, ClosedSurface, Constants, FieldSources } from '../../../physics/vectors/types';
import type { Vec3 } from '../../../physics/core/vec3';
import { norm } from '../../../physics/core/vec3';
import { electricField, electricPotential, magneticField } from '../../../physics/vectors/fields';
import { traceFieldLine, seedElectricLines, seedMagneticLines, type FieldLine } from '../../../physics/vectors/fieldLines';
import { sampleGrid, extractIsosurface } from '../../../physics/core/isosurface';
import { electricFlux, enclosedCharge } from '../../../physics/vectors/gauss';
import { magneticCirculation, enclosedCurrent } from '../../../physics/vectors/ampere';
import type { LineMode } from './model';

export interface FieldRequest {
  seq: number;
  src: FieldSources;
  k: Constants;
  bounds: number;
  eLines: boolean;
  bLines: boolean;
  lineMode: LineMode;
  lineDensity: number;
  equipotentials: boolean;
  isoResolution: number;
  surfaces: { id: string; s: ClosedSurface }[];
  loops: { id: string; l: ClosedLoop }[];
}

export interface LineBundle {
  /** Segment endpoints, 6 floats per segment. */
  positions: Float32Array;
  /** Field magnitude at each segment endpoint (2 per segment). */
  magnitudes: Float32Array;
  lines: number;
}

export interface FieldResponse {
  seq: number;
  e: LineBundle | null;
  b: LineBundle | null;
  iso: { level: number; positions: Float32Array; indices: Uint32Array }[];
  isoScale: number;
  flux: { id: string; flux: number; error: number; enclosed: number; cut: boolean; evaluations: number }[];
  circulation: { id: string; circulation: number; error: number; enclosed: number; cut: boolean }[];
  ms: number;
}

function bundle(lines: FieldLine[], mag: (p: Vec3) => number): LineBundle {
  let segs = 0;
  for (const l of lines) segs += Math.max(0, l.count - 1);
  const positions = new Float32Array(segs * 6);
  const magnitudes = new Float32Array(segs * 2);
  let o = 0;
  const p: Vec3 = [0, 0, 0];
  for (const l of lines) {
    const pts = l.points;
    let prevMag = NaN;
    for (let i = 0; i < l.count; i++) {
      p[0] = pts[i * 3]!;
      p[1] = pts[i * 3 + 1]!;
      p[2] = pts[i * 3 + 2]!;
      const m = mag(p);
      if (i > 0) {
        positions.set([pts[(i - 1) * 3]!, pts[(i - 1) * 3 + 1]!, pts[(i - 1) * 3 + 2]!, p[0], p[1], p[2]], o * 6);
        magnitudes[o * 2] = prevMag;
        magnitudes[o * 2 + 1] = m;
        o++;
      }
      prevMag = m;
    }
  }
  return { positions, magnitudes, lines: lines.length };
}

function planeSeedsAround(center: Vec3, r: number, n: number, phase = 0): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5 + phase) / n) * Math.PI * 2;
    out.push([center[0] + r * Math.cos(a), center[1], center[2] + r * Math.sin(a)]);
  }
  return out;
}

/**
 * Seeds for the lines of a uniform field without sources, covering ±0.8·bounds. Work plane: one row of
 * 9 in the horizontal plane y = 0, across the field's horizontal part (along x when the field is
 * vertical, so its lines pierce the plane). 3D: a 5 × 5 grid on the plane through the origin ⊥ F.
 */
export function uniformSeeds(F: Vec3, bounds: number, planeOnly: boolean): Vec3[] {
  const f = norm(F);
  if (f === 0) return [];
  const n: Vec3 = [F[0] / f, F[1] / f, F[2] / f];
  const span = 0.8 * bounds;
  const at = (i: number, m: number): number => -span + (2 * span * i) / (m - 1);
  const out: Vec3[] = [];
  if (planeOnly) {
    const h = Math.hypot(n[0], n[2]);
    const row: Vec3 = Math.abs(n[1]) > 0.99 ? [1, 0, 0] : [-n[2] / h, 0, n[0] / h];
    for (let i = 0; i < 9; i++) out.push([row[0] * at(i, 9), 0, row[2] * at(i, 9)]);
    return out;
  }
  const helper: Vec3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const e1: Vec3 = [n[1] * helper[2] - n[2] * helper[1], n[2] * helper[0] - n[0] * helper[2], n[0] * helper[1] - n[1] * helper[0]];
  const l1 = norm(e1);
  e1[0] /= l1;
  e1[1] /= l1;
  e1[2] /= l1;
  const e2: Vec3 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
      const a = at(i, 5);
      const b = at(j, 5);
      out.push([e1[0] * a + e2[0] * b, e1[1] * a + e2[1] * b, e1[2] * a + e2[2] * b]);
    }
  }
  return out;
}

function computeELines(req: FieldRequest): LineBundle | null {
  const { src, k, bounds } = req;
  const lines: FieldLine[] = [];
  const opts = (direction: 1 | -1) => ({ field: 'E' as const, direction, maxLength: bounds * 6, tol: 1e-6, bounds, maxPoints: 1500 });
  const starts: { start: Vec3; direction: 1 | -1 }[] = [];
  if (req.lineMode === '3d') {
    starts.push(...seedElectricLines(src, req.lineDensity));
  } else {
    for (const c of src.charges) {
      const n = Math.max(2, Math.round(Math.abs(c.q) * req.lineDensity * 0.75));
      for (const s of planeSeedsAround(c.pos, c.radius * 1.02, n)) starts.push({ start: s, direction: c.q > 0 ? 1 : -1 });
    }
  }
  for (const { start, direction } of starts) {
    const line = traceFieldLine(src, k, start, opts(direction));
    // A line traced backwards from a negative charge that ends on a positive one is
    // already drawn from the positive end.
    if (direction < 0 && line.end === 'source') continue;
    lines.push(line);
  }
  if (src.charges.every((c) => c.q === 0)) {
    for (const s of uniformSeeds(src.uniformE, bounds, req.lineMode === 'plane')) {
      lines.push(traceFieldLine(src, k, s, opts(1)), traceFieldLine(src, k, s, opts(-1)));
    }
  }
  const E: Vec3 = [0, 0, 0];
  return lines.length ? bundle(lines, (p) => norm(electricField(src, k, p, E))) : null;
}

function computeBLines(req: FieldRequest): LineBundle | null {
  const { src, k, bounds } = req;
  const lines: FieldLine[] = [];
  const opts = (direction: 1 | -1) => ({ field: 'B' as const, direction, maxLength: bounds * 8, tol: 1e-6, bounds, maxPoints: 1500 });
  const per = Math.max(2, Math.round(req.lineDensity * 0.75));
  if (req.lineMode === '3d') {
    for (const s of seedMagneticLines(src, per)) lines.push(traceFieldLine(src, k, s, opts(1)));
  } else {
    for (const w of src.wires) {
      // Seeds in the horizontal plane through the wire's crossing point (for a wire that is nearly level: beside its own
      // point, across it, since it meets the work plane far away or nowhere), geometrically spaced r₀·qⁱ:
      // the flux per unit height between neighbours, ∫ μ₀I/(2πρ) dρ = μ₀I/(2π)·ln q, is then the same
      // for every pair. Fixing that flux per line (set by the density slider) gives ln q ∝ 1/(|I|·density):
      // a stronger wire gets denser circles. Calibrated so 1 unit (≈ 30 A) at density 8 gives q ≈ 1.9,
      // about seven circles out to the box; q is clamped to [1.15, 4] to keep the count sane.
      const dy = w.dir[1];
      const level = Math.abs(dy) < 0.2;
      const t = level ? 0 : -w.point[1] / dy;
      const c: Vec3 = [w.point[0] + w.dir[0] * t, level ? w.point[1] : 0, w.point[2] + w.dir[2] * t];
      const flat = Math.hypot(w.dir[0], w.dir[2]);
      const [ex, ez] = level ? [-w.dir[2] / flat, w.dir[0] / flat] : [1, 0];
      const lnQ = Math.min(Math.log(4), Math.max(Math.log(1.15), (0.65 * 8) / (Math.max(1e-9, Math.abs(w.current)) * req.lineDensity)));
      const rMax = 0.8 * bounds;
      for (let i = 0; i < 32; i++) {
        const r = w.radius * 1.5 * Math.exp(lnQ * i);
        if (r > rMax) break;
        lines.push(traceFieldLine(src, k, [c[0] + r * ex, c[1], c[2] + r * ez], opts(1)));
      }
    }
  }
  if (src.wires.every((w) => w.current === 0)) {
    for (const s of uniformSeeds(src.uniformB, bounds, req.lineMode === 'plane')) {
      lines.push(traceFieldLine(src, k, s, opts(1)), traceFieldLine(src, k, s, opts(-1)));
    }
  }
  const B: Vec3 = [0, 0, 0];
  return lines.length ? bundle(lines, (p) => norm(magneticField(src, k, p, B))) : null;
}

function computeIso(req: FieldRequest): { iso: FieldResponse['iso']; scale: number } {
  const { src, k, bounds } = req;
  if (!req.equipotentials || (src.charges.length === 0 && norm(src.uniformE) === 0)) return { iso: [], scale: 0 };
  const n = req.isoResolution;
  const spacing = (2 * bounds) / (n - 1);
  const grid = sampleGrid((p) => electricPotential(src, k, p), [-bounds, -bounds, -bounds], spacing, [n, n, n]);
  // Reference potential: a typical charge seen from 3 cm, or the uniform field across 3 cm.
  let qs = 0;
  for (const c of src.charges) qs = Math.max(qs, Math.abs(c.q));
  const scale = Math.max(qs / (4 * Math.PI * k.eps0 * 3), norm(src.uniformE) * 3);
  const iso: FieldResponse['iso'] = [];
  for (const f of [-4, -2, -1, -0.5, -0.25, 0.25, 0.5, 1, 2, 4]) {
    const level = f * scale;
    const mesh = extractIsosurface(grid, level);
    if (mesh.indices.length === 0) continue;
    iso.push({ level, positions: Float32Array.from(mesh.positions), indices: mesh.indices });
  }
  return { iso, scale };
}

/** Everything the scene needs from one request. */
export function computeField(req: FieldRequest): FieldResponse {
  const t0 = performance.now();
  const e1 = req.eLines ? computeELines(req) : null;
  const b1 = req.bLines ? computeBLines(req) : null;
  const { iso, scale } = computeIso(req);
  const flux = req.surfaces.map(({ id, s }) => {
    const qScale = req.src.charges.reduce((a, c) => a + Math.abs(c.q), 0) / req.k.eps0;
    const r = electricFlux(s, req.src, req.k, Math.max(1e-12, 1e-9 * qScale));
    const enc = enclosedCharge(s, req.src);
    return { id, flux: r.flux, error: r.errorEstimate, enclosed: enc.charge, cut: enc.cut, evaluations: r.evaluations };
  });
  const circulation = req.loops.map(({ id, l }) => {
    const iScale = req.src.wires.reduce((a, w) => a + Math.abs(w.current), 0) / (req.k.eps0 * req.k.c * req.k.c);
    const r = magneticCirculation(l, req.src, req.k, Math.max(1e-12, 1e-9 * iScale));
    const enc = enclosedCurrent(l, req.src);
    return { id, circulation: r.circulation, error: r.errorEstimate, enclosed: enc.current, cut: enc.cut };
  });
  return { seq: req.seq, e: e1, b: b1, iso, isoScale: scale, flux, circulation, ms: performance.now() - t0 };
}

/** The response's typed-array buffers, moved (not copied) back to the main thread. */
export function transferables(res: FieldResponse): Transferable[] {
  const out: Transferable[] = [];
  for (const bnd of [res.e, res.b]) if (bnd) out.push(bnd.positions.buffer, bnd.magnitudes.buffer);
  for (const s of res.iso) out.push(s.positions.buffer, s.indices.buffer);
  return out;
}
