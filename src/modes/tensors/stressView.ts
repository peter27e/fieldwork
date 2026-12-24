/**
 * A block under stress, one group placed by the sim's region (1 unit = 1 cm). It is drawn cut open: the half behind the cut is solid, the other one an outline. Every
 * face has the colour of the pull or push on it. The deformation is exaggerated by a factor that the scene names.
 */
import * as THREE from 'three/webgpu';
import { fmt } from '../../physics/core/format';
import { addScaled, dot, type Vec3 } from '../../physics/core/vec3';
import { apply, principal } from '../../physics/tensors/symmetric';
import { traction } from '../../physics/tensors/stress';
import { SolidArrow } from '../../render/arrow';
import { writeAttribute, sphereOf } from '../../render/buffers';
import { sampleColormap } from '../../render/colormapTexture';
import { closest, onFacingPlane, onSphere } from '../../render/dragging';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { localRay, placeRoot } from '../../render/regionRoot';
import { AXIS_NAMES, AxesHandle } from './axesHandle';
import { AXIS_COLORS, EDGE_COLOR, MAIN_COLOR, OBJECT_COLOR, PULL_COLOR, PUSH_COLOR, SHEAR_COLOR, YIELD_COLOR } from './colors';
import { axisOf } from './sim/common';
import { HALF } from './sim/stressModel';
import type { StressSim } from './sim/stressSim';

export interface StressDisplay {
  /** Factor by which the deformation is drawn larger than it is. */
  zoom: number;
  main: boolean;
  parts: boolean;
  emphasis: string | null;
}

/** An axis tip, the end of the cut's normal, or the arrow on a face. */
export type StressHandle = `axis-${0 | 1 | 2}` | 'cut' | `face-${0 | 1 | 2}`;

/** Length of an arrow at the strength of the material, cm. */
const AT_LIMIT = 5;
const NORMAL = 8.2;
const AXES = 9.6;

type P = [number, number, number];

/** Corners of the six faces, each anticlockwise seen from outside. */
const FACES: { k: number; sign: 1 | -1; corners: P[] }[] = [0, 1, 2].flatMap((k) =>
  ([1, -1] as const).map((sign) => {
    const [a, b] = [(k + 1) % 3, (k + 2) % 3];
    const at = (x: number, y: number): P => {
      const p: P = [0, 0, 0];
      p[k] = sign;
      p[a] = x;
      p[b] = y;
      return p;
    };
    const ring = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
    return { k, sign, corners: sign === 1 ? ring : ring.reverse() };
  }),
);

/** The part of a polygon with n·x ≤ 0 (side = 1) or ≥ 0 (side = −1). */
function clip(poly: readonly P[], n: Vec3, side: 1 | -1): P[] {
  const out: P[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    const [a, b] = [side * dot(n, p), side * dot(n, q)];
    if (a <= 0) out.push(p);
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
      const t = a / (a - b);
      out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), p[2] + t * (q[2] - p[2])]);
    }
  });
  return out;
}

export class StressView {
  readonly root = new THREE.Group();
  readonly axes = new AxesHandle(AXES);
  hot: StressHandle | null = null;
  /** While a face arrow is dragged it keeps its way round: starting on the face, or ending there. */
  private hold: { k: number; pushes: boolean } | null = null;
  private readonly labels: LabelLayer;
  private readonly body = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide, transparent: true, opacity: 0.92 }));
  private readonly edges = new FatLines({ width: 1.6, opacity: 0.9 });
  private readonly ghost = new FatLines({ width: 1, opacity: 0.45 });
  private readonly normal = new FatLines({ width: 2 });
  private readonly main = new FatLines({ width: 2.6 });
  private readonly knob: THREE.Mesh;
  private readonly faceArrows = [0, 1, 2].map(() => new SolidArrow(OBJECT_COLOR, 0.16));
  private readonly backArrows = [0, 1, 2].map(() => new SolidArrow(OBJECT_COLOR, 0.1));
  private readonly grips: THREE.Mesh[];
  private readonly force = new SolidArrow(OBJECT_COLOR, 0.17);
  private readonly pull = new SolidArrow(OBJECT_COLOR, 0.11);
  private readonly shear = new SolidArrow(SHEAR_COLOR, 0.11);
  /** Where each face arrow is taken hold of, and the middle of its face. */
  private readonly grip = [0, 1, 2].map(() => new THREE.Vector3());
  private readonly middle = [0, 1, 2].map(() => new THREE.Vector3());
  private readonly tip = new THREE.Vector3();
  private synced = -1;
  private width = 1;
  private height = 1;

  constructor(overlay: HTMLElement, region: StressSim['region']) {
    this.labels = new LabelLayer(overlay);
    placeRoot(this.root, region);
    const ball = new THREE.SphereGeometry(0.34, 20, 14);
    const pale = new THREE.MeshStandardMaterial({ color: '#aab4c0', emissive: OBJECT_COLOR, emissiveIntensity: 0.1 });
    this.knob = new THREE.Mesh(ball, pale);
    this.grips = [0, 1, 2].map(() => new THREE.Mesh(ball, pale));
    const sun = new THREE.DirectionalLight('#ffffff', 1.7);
    sun.position.set(2, 5, 4);
    this.root.add(new THREE.HemisphereLight('#e6ecff', '#2a2c36', 1.9), sun, this.body, this.edges.object, this.ghost.object, this.normal.object, this.main.object);
    this.root.add(this.knob, ...this.grips, this.axes.object, ...[...this.faceArrows, ...this.backArrows, this.force, this.pull, this.shear].map((a) => a.object));
    for (const a of [...this.faceArrows, ...this.backArrows, this.force]) a.pale();
    this.main.object.renderOrder = 3;
    this.main.material.depthTest = false;
  }

  // ------------------------------------------------------------------ what follows the sim
  sync(sim: StressSim, d: StressDisplay): void {
    const n = sim.cut();
    const limit = sim.material.limit;
    const s = AT_LIMIT / limit;
    const e = sim.strain();
    const bent = (p: P): P => {
      const u = apply(e, p);
      return [HALF * (p[0] + d.zoom * u[0]), HALF * (p[1] + d.zoom * u[1]), HALF * (p[2] + d.zoom * u[2])];
    };
    const lit = (term: string): number => (d.emphasis === null || d.emphasis === term ? 1 : 0.25);
    this.drawBlock(sim, n, bent, limit);
    // the force on the faces: it pulls away from the face or pushes onto it
    for (let k = 0; k < 3; k++) {
      const out = axisOf([1, 0, 0, 0, 1, 0, 0, 0, 1], k);
      const t = apply(sim.sigma, out);
      const pushes = this.hold?.k === k ? this.hold.pushes : t[k]! < 0;
      const middle = this.middle[k]!.set(...bent(out as P));
      const arm = new THREE.Vector3(...t).multiplyScalar(pushes ? -s : s);
      this.grip[k]!.copy(middle).add(arm);
      const hot = this.hot === `face-${k}`;
      this.grips[k]!.position.copy(this.grip[k]!);
      this.grips[k]!.scale.setScalar(hot ? 1.5 : 1);
      const back = middle.clone().negate();
      const end = back.clone().sub(arm);
      if (pushes) {
        this.faceArrows[k]!.between(this.grip[k]!, middle, lit('load'));
        this.backArrows[k]!.between(end, back, 0.55 * lit('load'));
      } else {
        this.faceArrows[k]!.between(middle, this.grip[k]!, lit('load'));
        this.backArrows[k]!.between(back, end, 0.55 * lit('load'));
      }
    }
    // the force on the cut
    const t = sim.traction(n);
    const on = (a: SolidArrow, v: Vec3, inwards: boolean, opacity: number): THREE.Vector3 => {
      const arm = new THREE.Vector3(...v).multiplyScalar(s);
      const zero = new THREE.Vector3();
      if (inwards) a.between(arm.clone().negate(), zero, opacity);
      else a.between(zero, arm, opacity);
      return inwards ? arm.negate() : arm;
    };
    const pushes = t.normal < 0;
    const end = on(this.force, t.t, pushes, lit('force'));
    this.pull.color(new THREE.Color(pushes ? PUSH_COLOR : PULL_COLOR));
    on(this.pull, [t.normal * n[0], t.normal * n[1], t.normal * n[2]], pushes, d.parts ? lit('normal') : 0);
    on(this.shear, t.shear, pushes, d.parts ? lit('shear') : 0);
    this.tip.set(...n).multiplyScalar(NORMAL);
    this.knob.position.copy(this.tip);
    this.knob.scale.setScalar(this.hot === 'cut' ? 1.7 : 1.15);
    const c = new THREE.Color(OBJECT_COLOR).multiplyScalar(0.6 * lit('cut'));
    this.normal.set([0, 0, 0, ...this.tip.toArray()], [c.r, c.g, c.b, c.r, c.g, c.b]);
    this.axes.hot = this.hot?.startsWith('axis') ? Number(this.hot.slice(5)) : null;
    this.axes.set(sim.axes());
    const main = this.drawMain(sim, d.main && sim.challenge !== 'noshear');
    this.syncLabels(sim, { end, t, main, zoom: d.zoom });
    this.synced = sim.revision;
  }

  private drawBlock(sim: StressSim, n: Vec3, bent: (p: P) => P, limit: number): void {
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const edge: number[] = [];
    const rim: P[] = [];
    const color = (stress: number): THREE.Color => sampleColormap('diverging', 0.5 + 0.5 * Math.max(-1, Math.min(1, stress / limit)));
    const face = (poly: readonly P[], normal: Vec3, c: THREE.Color): void => {
      for (let i = 1; i + 1 < poly.length; i++) {
        for (const p of [poly[0]!, poly[i]!, poly[i + 1]!]) {
          pos.push(...p);
          nor.push(...normal);
          col.push(c.r, c.g, c.b);
        }
      }
    };
    const outline: number[] = [];
    for (const f of FACES) {
      const poly = f.corners.map(bent);
      const out: Vec3 = [0, 0, 0];
      out[f.k] = f.sign;
      const kept = clip(poly, n, 1);
      if (kept.length > 2) face(kept, planeNormal(kept), color(traction(sim.sigma, out).normal));
      kept.forEach((p, i) => {
        const q = kept[(i + 1) % kept.length]!;
        edge.push(...p, ...q);
        const cut = (x: P): boolean => Math.abs(dot(n, x)) < 1e-6;
        if (cut(p) && cut(q)) rim.push(p, q);
      });
      const gone = clip(poly, n, -1);
      gone.forEach((p, i) => outline.push(...p, ...gone[(i + 1) % gone.length]!));
    }
    // the cut face: its corners in order around the normal
    if (rim.length >= 6) {
      const u = new THREE.Vector3(...rim[0]!).normalize();
      const v = new THREE.Vector3(...n).cross(u);
      const angle = (p: P): number => Math.atan2(p[0] * v.x + p[1] * v.y + p[2] * v.z, p[0] * u.x + p[1] * u.y + p[2] * u.z);
      face([...rim].sort((a, b) => angle(a) - angle(b)), n, color(traction(sim.sigma, n).normal));
    }
    const g = this.body.geometry;
    writeAttribute(g, 'position', pos, 3);
    writeAttribute(g, 'normal', nor, 3);
    writeAttribute(g, 'color', col, 3);
    g.setDrawRange(0, pos.length / 3);
    g.boundingSphere = sphereOf(pos);
    const gives = sim.share() >= 1;
    const line = new THREE.Color(gives ? YIELD_COLOR : '#b9c6d4').multiplyScalar(gives ? 0.95 : 0.6);
    const pale = new THREE.Color(gives ? YIELD_COLOR : EDGE_COLOR);
    this.edges.set(edge, edge.map((_, i) => [line.r, line.g, line.b][i % 3]!));
    this.ghost.set(outline, outline.map((_, i) => [pale.r, pale.g, pale.b][i % 3]!));
  }

  private drawMain(sim: StressSim, on: boolean): { at: THREE.Vector3; value: number }[] {
    if (!on) {
      this.main.set([], []);
      return [];
    }
    const { values, axes } = sim.principal();
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color(MAIN_COLOR).multiplyScalar(0.85);
    const ends = values.map((value, i) => {
      const at = new THREE.Vector3(...axisOf(axes, i)).multiplyScalar(9.4);
      if (at.y < -1e-9 || (Math.abs(at.y) < 1e-9 && at.x < 0)) at.negate();
      pos.push(-at.x, -at.y, -at.z, at.x, at.y, at.z);
      for (let k = 0; k < 2; k++) col.push(c.r, c.g, c.b);
      return { at, value };
    });
    this.main.set(pos, col);
    return ends;
  }

  private syncLabels(sim: StressSim, p: { end: THREE.Vector3; t: ReturnType<StressSim['traction']>; main: { at: THREE.Vector3; value: number }[]; zoom: number }): void {
    const keep = new Set<string>();
    const label = (id: string, at: THREE.Vector3, html: string, offsetY = -16): void => {
      this.labels.set(id, this.root.localToWorld(at.clone()), html, { offsetY });
      keep.add(id);
    };
    const tint = (color: string, text: string): string => `<span style="color:${color}">${text}</span>`;
    this.axes.tips.forEach((at, i) => label(`axis-${i}`, at, tint(AXIS_COLORS[i]!, AXIS_NAMES[i]!)));
    label('n', this.tip, 'n <span class="dim">· turn the cut</span>');
    if (p.t.normal !== 0 || p.t.tau !== 0) label('t', p.end, `${fmt(Math.hypot(p.t.normal, p.t.tau), 3)} MPa`, 18);
    p.main.forEach(({ at, value }, i) => label(`main-${i}`, at, tint(MAIN_COLOR, `σ${'₁₂₃'[i]} ${fmt(value, 3)}`), 16));
    if (sim.share() >= 1) label('gives', new THREE.Vector3(0, -1.55 * HALF, 0), `${tint(YIELD_COLOR, sim.material.word === 'yield' ? 'it yields' : 'too much for Hooke’s law')} <span class="dim">· ${sim.material.word === 'yield' ? 'a real block would stay bent' : 'the picture is no longer right'}</span>`, 14);
    label('zoom', new THREE.Vector3(0, -1.55 * HALF, 0), `<span class="dim">deformation drawn × ${fmt(p.zoom, 3)}</span>`, sim.share() >= 1 ? 30 : 14);
    this.labels.prune(keep);
  }

  syncedWith(sim: StressSim): boolean {
    return sim.revision === this.synced;
  }

  // ------------------------------------------------------------------ pointer
  pick(ray: THREE.Ray): StressHandle | null {
    const r = localRay(this.root, ray);
    return closest<StressHandle>(r, [
      ...this.axes.handles().map((h) => ({ ...h, id: `axis-${h.id}` as StressHandle })),
      { id: 'cut', at: this.tip, reach: 0.9 },
      ...this.grip.map((at, k) => ({ id: `face-${k}` as StressHandle, at, reach: 0.8 })),
    ]);
  }

  /** What a ray meets first of the half that is left: the normal of a face of the block, or of the cut. */
  surfaceAt(ray: THREE.Ray, sim: StressSim, zoom: number): Vec3 | null {
    const r = localRay(this.root, ray);
    // back to the block before it was deformed: x = (1 + zoom·ε)·p
    const { values, axes } = principal(sim.strain());
    const back = (v: Vec3): Vec3 => {
      const out: Vec3 = [0, 0, 0];
      for (let i = 0; i < 3; i++) {
        const e = axisOf(axes, i);
        addScaled(out, e, dot(e, v) / (1 + zoom * values[i]!), out);
      }
      return out;
    };
    if (values.some((e) => 1 + zoom * e <= 0)) return null;
    const [o, d] = [back(r.origin.toArray()), back(r.direction.toArray())];
    let [near, far] = [0, Infinity];
    let hit: Vec3 | null = null;
    // the block and the half behind the cut: seven half-spaces m·p ≤ h
    const walls: [Vec3, number][] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap((m) => [[m as Vec3, HALF], [m.map((x) => -x) as Vec3, HALF]] as [Vec3, number][]);
    for (const [m, h] of [...walls, [sim.cut(), 0] as [Vec3, number]]) {
      const [slope, gap] = [dot(m, d), h - dot(m, o)];
      if (slope === 0) {
        if (gap < 0) return null;
      } else if (slope < 0 && gap / slope > near) [near, hit] = [gap / slope, m];
      else if (slope > 0) far = Math.min(far, gap / slope);
    }
    return near < far ? hit : null;
  }

  /** New direction of a dragged axis tip or of the normal. */
  direction(ray: THREE.Ray, handle: StressHandle): Vec3 {
    const r = localRay(this.root, ray);
    const now = handle === 'cut' ? this.tip : this.axes.tips[Number(handle.slice(5))]!;
    return onSphere(r, now.length(), now).normalize().toArray();
  }

  take(k: number, sim: StressSim): void {
    this.hold = { k, pushes: apply(sim.sigma, [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0])[k]! < 0 };
  }

  release(): void {
    this.hold = null;
  }

  /** The force per area that puts the dragged end of a face arrow under the pointer, MPa. */
  load(ray: THREE.Ray, k: number, facing: THREE.Vector3, limit: number): Vec3 | null {
    const p = onFacingPlane(localRay(this.root, ray), facing, this.grip[k]!);
    if (!p) return null;
    return p.sub(this.middle[k]!).multiplyScalar(((this.hold?.pushes ? -1 : 1) * limit) / AT_LIMIT).toArray();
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
    this.axes.dispose();
    for (const a of [...this.faceArrows, ...this.backArrows, this.force, this.pull, this.shear]) a.dispose();
    for (const l of [this.edges, this.ghost, this.normal, this.main]) l.dispose();
    this.knob.geometry.dispose();
    (this.knob.material as THREE.Material).dispose();
    this.body.geometry.dispose();
    this.body.material.dispose();
  }
}

/** From the area as a vector, so that corners close to each other do no harm. */
function planeNormal(poly: readonly P[]): Vec3 {
  const area = new THREE.Vector3();
  poly.forEach((p, i) => area.add(new THREE.Vector3(...p).cross(new THREE.Vector3(...poly[(i + 1) % poly.length]!))));
  return area.normalize().toArray();
}
