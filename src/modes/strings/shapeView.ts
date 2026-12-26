/** The hidden shape as one group placed by the sim's region: one large body, or a small copy at every point of a lattice of ordinary space. */
import * as THREE from 'three/webgpu';
import { quinticNet, type Vec4 } from '../../physics/strings/quintic';
import { Dots } from '../../render/dots';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { localRay, placeRoot } from '../../render/regionRoot';
import { Dust, Sky } from '../../render/sky';
import { starTexture } from './ball';
import { DARKER, ShapeMesh } from './shapeMesh';
import { shapeNet, type ShapeSim } from './sim/shapeSim';

export interface ShapeDisplay {
  lines: boolean;
  axes: boolean;
  /** The point under the pointer. */
  hover: Spot | null;
}

/** A point of the slice: which piece, where on it, and its place in four dimensions. */
export interface Spot {
  piece: number;
  z: Vec4;
}

/** The lattice: so many points each way, this far apart, with copies of this size (local units). */
const NODES = 5;
const APART = 0.62;
const SMALL = 0.085;
/** The lines of the lattice stop this far from its points, where the copies begin. */
const GAP = 0.15;
const LATTICE = new THREE.Color('#6f86d8');

/** The points of the lattice, its middle first. */
function nodes(): Float32Array {
  const half = (NODES - 1) / 2;
  const all: [number, number, number][] = [];
  for (let i = -half; i <= half; i++) for (let j = -half; j <= half; j++) for (let k = -half; k <= half; k++) all.push([i, j, k]);
  all.sort((a, b) => Number(Math.hypot(...a) > 0) - Number(Math.hypot(...b) > 0));
  return new Float32Array(all.flat().map((x) => x * APART));
}

/** The lines between them. */
function edges(): number[] {
  const half = (NODES - 1) / 2;
  const lines: number[] = [];
  for (let i = -half; i <= half; i++) {
    for (let k = -half; k <= half; k++) {
      const [a, b] = [i * APART, k * APART];
      for (let m = -half; m < half; m++) {
        const [p, q] = [m * APART + GAP, (m + 1) * APART - GAP];
        lines.push(p, a, b, q, a, b, a, p, b, a, q, b, a, b, p, a, b, q);
      }
    }
  }
  return lines;
}

export class ShapeView {
  readonly root = new THREE.Group();
  readonly sky = new Sky(0.5, 0.5);
  readonly dust = new Dust(700, 64);
  private readonly labels: LabelLayer;
  private readonly star = starTexture();
  private readonly body = new ShapeMesh(this.sky.table, shapeNet(), new Float32Array(3));
  private readonly copies = new ShapeMesh(this.sky.table, quinticNet(8, 4), nodes());
  private readonly space = new FatLines({ width: 0.7, additive: true, deep: true });
  private readonly axes = new FatLines({ width: 1, opacity: 0.55 });
  private readonly mark = new Dots({ size: 30, additive: true, vertexColors: true, map: this.star });
  private readonly lattice = edges();
  /** The body as it is seen at an angle, for the pointer. */
  private readonly seen = { alpha: NaN, places: new Float64Array((3 * shapeNet().z.length) / 4) };
  /** 0: one body, 1: a copy everywhere; on its way. */
  private spread: number | null = null;
  private to = 0;
  private clock = 0;
  private width = 1;
  private height = 1;

  constructor(overlay: HTMLElement, region: ShapeSim['region']) {
    this.labels = new LabelLayer(overlay);
    placeRoot(this.root, region);
    this.mark.material.depthTest = false;
    this.root.add(this.body.object, this.copies.object, this.space.object, this.axes.object, this.mark.object);
  }

  /** `part` of a step from now: the picture may lie between two steps. */
  sync(sim: ShapeSim, d: ShapeDisplay, part: number, camera: THREE.PerspectiveCamera): void {
    const { pieces, everywhere } = sim.setup;
    this.glide(everywhere ? 1 : 0);
    const s = this.spread!;
    const alpha = (sim.angle(part) * Math.PI) / 180;
    // from one large body to the small one in the middle, while the others appear
    const first = SMALL ** s;
    this.body.object.visible = s === 0;
    this.copies.object.visible = s > 0;
    this.body.sync({ alpha, pieces, first: 1, others: 1, far: 0, front: 0, lines: d.lines });
    const middle = camera.position.distanceTo(this.root.position);
    const front = middle - (Math.sqrt(3) * (NODES - 1) * APART * this.root.scale.x) / 2;
    this.copies.sync({ alpha, pieces, first, others: SMALL * s * s, far: s, front, lines: false });
    this.showSpace(0.9 * s * s, front, middle, camera);

    const keep = new Set<string>();
    this.showAxes(d.axes && s === 0, sim.angle(part), keep);
    const { holes, ends } = sim.count();
    const many = (n: number, one: string, more: string): string => (n === 0 ? `no ${one}` : n === 1 ? `1 ${one}` : `${n} ${more}`);
    if (s === 0) this.label(keep, 'name', [0, 1.66, 0], `<b>${many(pieces, 'piece', 'pieces')}</b>${many(holes, 'hole', 'holes')} · ${many(ends, 'open end', 'open ends')}`, 'particle');
    else if (s === 1) this.label(keep, 'name', [0, 1.66, 0], '<b>Ordinary space</b>the same shape at every point of it', 'particle');
    this.labels.prune(keep);

    const h = s === 0 ? d.hover : null;
    this.mark.set(h && h.piece < pieces ? sim.place(h.z, part) : [], h ? [1, 1, 1] : []);
    this.sky.sync(camera);
    this.dust.sync(camera.position);
  }

  private glide(to: number): void {
    const time = performance.now();
    const dt = Math.min(0.05, (time - this.clock) / 1000);
    this.clock = time;
    this.to = to;
    this.spread ??= to;
    const step = dt / 0.9;
    this.spread = Math.abs(to - this.spread) <= step ? to : this.spread + Math.sign(to - this.spread) * step;
  }

  /** The lines of the lattice, fainter behind like the copies. */
  private showSpace(bright: number, front: number, middle: number, camera: THREE.Camera): void {
    const { lattice, space } = this;
    if (bright === 0) return space.set([], []);
    const eye = this.root.worldToLocal(camera.position.clone());
    const colors = new Float32Array(lattice.length);
    for (let i = 0; i < lattice.length; i += 3) {
      const far = Math.hypot(lattice[i]! - eye.x, lattice[i + 1]! - eye.y, lattice[i + 2]! - eye.z) * this.root.scale.x;
      const f = bright * Math.exp(-DARKER * Math.max(0, far - front));
      colors.set([LATTICE.r * f, LATTICE.g * f, LATTICE.b * f], i);
    }
    space.set(lattice, colors);
    space.setDepth(middle);
  }

  private label(keep: Set<string>, id: string, at: [number, number, number], html: string, className = ''): void {
    this.labels.set(id, this.root.localToWorld(new THREE.Vector3(...at)), html, { className });
    keep.add(id);
  }

  private showAxes(on: boolean, degrees: number, keep: Set<string>): void {
    const l = 1.36;
    const c = 0.62;
    this.axes.set(on ? [-l, 0, 0, l, 0, 0, 0, -l, 0, 0, l, 0, 0, 0, -l, 0, 0, l] : [], new Array<number>(18).fill(c));
    if (!on) return;
    this.label(keep, 'x', [l + 0.12, 0, 0], 'Re z₁', 'faint');
    this.label(keep, 'y', [0, l + 0.07, 0], 'Re z₂', 'faint');
    const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    const f = (x: number): string => Math.abs(x).toFixed(2);
    this.label(keep, 'z', [0, 0, l + 0.1], `${cos < 0 ? '−' : ''}${f(cos)}·Im z₁ ${sin < 0 ? '−' : '+'} ${f(sin)}·Im z₂`, 'faint');
  }

  /** The point of the large body that a ray (world) meets first, `part` of a step from now. */
  at(sim: ShapeSim, ray: THREE.Ray, part = 0): Spot | null {
    if (this.spread !== 0) return null;
    const { origin: o, direction: r } = localRay(this.root, ray);
    const { z, index, points, indices } = shapeNet();
    const { places: p } = this.seen;
    const alpha = (sim.angle(part) * Math.PI) / 180;
    if (alpha !== this.seen.alpha) {
      this.seen.alpha = alpha;
      const [cos, sin] = [Math.cos(alpha), Math.sin(alpha)];
      for (let i = 0; i < z.length / 4; i++) {
        p[3 * i] = z[4 * i]!;
        p[3 * i + 1] = z[4 * i + 2]!;
        p[3 * i + 2] = cos * z[4 * i + 1]! + sin * z[4 * i + 3]!;
      }
    }
    let near = Infinity;
    let best: Spot | null = null;
    // tens of thousands of triangles for every picture: no arrays in here
    for (let t = 0; t < sim.setup.pieces * indices; t += 3) {
      const i = 3 * index[t]!;
      const j = 3 * index[t + 1]!;
      const k = 3 * index[t + 2]!;
      const ux = p[j]! - p[i]!;
      const uy = p[j + 1]! - p[i + 1]!;
      const uz = p[j + 2]! - p[i + 2]!;
      const vx = p[k]! - p[i]!;
      const vy = p[k + 1]! - p[i + 1]!;
      const vz = p[k + 2]! - p[i + 2]!;
      // Möller–Trumbore
      const hx = r.y * vz - r.z * vy;
      const hy = r.z * vx - r.x * vz;
      const hz = r.x * vy - r.y * vx;
      const det = ux * hx + uy * hy + uz * hz;
      if (Math.abs(det) < 1e-14) continue;
      const sx = o.x - p[i]!;
      const sy = o.y - p[i + 1]!;
      const sz = o.z - p[i + 2]!;
      const f = (sx * hx + sy * hy + sz * hz) / det;
      if (f < 0 || f > 1) continue;
      const qx = sy * uz - sz * uy;
      const qy = sz * ux - sx * uz;
      const qz = sx * uy - sy * ux;
      const g = (r.x * qx + r.y * qy + r.z * qz) / det;
      if (g < 0 || f + g > 1) continue;
      const d = (vx * qx + vy * qy + vz * qz) / det;
      if (d <= 0 || d >= near) continue;
      near = d;
      const mix = (m: number): number => (1 - f - g) * z[(4 * i) / 3 + m]! + f * z[(4 * j) / 3 + m]! + g * z[(4 * k) / 3 + m]!;
      best = { piece: Math.floor(i / 3 / points), z: [mix(0), mix(1), mix(2), mix(3)] };
    }
    return best;
  }

  /** True once nothing in the picture is on its way any more. */
  get settled(): boolean {
    return this.spread === this.to;
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  updateLabels(camera: THREE.Camera): void {
    this.labels.update(camera, this.width, this.height);
  }

  dispose(): void {
    this.labels.dispose();
    for (const x of [this.sky, this.dust, this.body, this.copies, this.space, this.axes, this.mark]) x.dispose();
    this.star.dispose();
  }
}
