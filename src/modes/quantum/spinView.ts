/**
 * The spin on its sphere of directions, as one group placed by the sim's region. z points up (x → x, y → −z of the group). Arrows for the fields are
 * drawn with a length that grows with the square root of the field, so 0.1 mT and 5 mT both stay readable; their labels give the numbers.
 */
import * as THREE from 'three/webgpu';
import type { Vec3 } from '../../physics/core/vec3';
import { GAMMA_E } from '../../physics/quantum/units';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { localRay, placeRoot } from '../../render/regionRoot';
import { AXIS_COLOR, DRIVE_COLOR, EDGE_COLOR, FELT_COLOR, FIELD_COLOR, SPIN_COLOR } from './colors';
import { SPIN_DT } from './sim/spinModel';
import type { SpinSim } from './sim/spinSim';

export interface SpinDisplay {
  /** Seen from a frame that turns with the drive field. */
  turning: boolean;
  emphasis: string | null;
}

export type SpinHandle = 'spin' | 'field' | 'axis' | 'axis-back';

/** Length of a field arrow of 1 mT: inside the sphere; the largest field reaches 1.7. */
const PER_ROOT_MT = 0.75;
const AXIS_REACH = 1.28;
/** A handle is grabbed within this distance of its point. */
const GRAB = 0.13;
const UP = new THREE.Vector3(0, 1, 0);

const toView = (v: Vec3): THREE.Vector3 => new THREE.Vector3(v[0], v[2], -v[1]);
const fromView = (v: THREE.Vector3): Vec3 => [v.x, -v.z, v.y];

const arrowTip = (b: Vec3): THREE.Vector3 => {
  const v = toView(b);
  const l = v.length();
  return l > 0 ? v.multiplyScalar((PER_ROOT_MT * Math.sqrt(l)) / l) : v;
};

/** A solid arrow from the middle. */
class Arrow {
  readonly object = new THREE.Group();
  private readonly shaft: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly material: THREE.MeshStandardMaterial;

  constructor(color: string, private readonly radius: number) {
    this.material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45, roughness: 0.5, transparent: true });
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 20).translate(0, 0.5, 0), this.material);
    this.head = new THREE.Mesh(new THREE.ConeGeometry(2.6 * radius, 6 * radius, 24).translate(0, -3 * radius, 0), this.material);
    this.object.add(this.shaft, this.head);
  }

  set(tip: THREE.Vector3, opacity = 1): void {
    const l = tip.length();
    this.object.visible = l > 1e-3 && opacity > 0;
    if (!this.object.visible) return;
    this.object.quaternion.setFromUnitVectors(UP, tip.clone().divideScalar(l));
    const head = Math.min(6 * this.radius, 0.6 * l);
    this.head.scale.setScalar(head / (6 * this.radius));
    this.head.position.set(0, l, 0);
    this.shaft.scale.set(1, l - head, 1);
    this.material.opacity = opacity;
  }

  dispose(): void {
    this.shaft.geometry.dispose();
    this.head.geometry.dispose();
    this.material.dispose();
  }
}

export class SpinView {
  readonly root = new THREE.Group();
  hot: SpinHandle | null = null;
  private readonly labels: LabelLayer;
  private readonly ball: THREE.Mesh;
  private readonly spin = new Arrow(SPIN_COLOR, 0.028);
  private readonly field = new Arrow(FIELD_COLOR, 0.016);
  private readonly turning = new Arrow(DRIVE_COLOR, 0.016);
  private readonly felt = new Arrow(FELT_COLOR, 0.012);
  private readonly ends: THREE.Mesh[] = [];
  private readonly lines = new FatLines({ width: 2, opacity: 0.95 });
  private readonly thin = new FatLines({ width: 1, opacity: 0.4 });
  private readonly path = new FatLines({ width: 2, opacity: 0.9 });
  private readonly points: Record<SpinHandle, THREE.Vector3> = { spin: new THREE.Vector3(), field: new THREE.Vector3(), axis: new THREE.Vector3(), 'axis-back': new THREE.Vector3() };
  private synced = -1;
  private pathKey = '';
  private width = 1;
  private heightPx = 1;

  constructor(host: { overlay: HTMLElement }, region: SpinSim['region']) {
    this.labels = new LabelLayer(host.overlay);
    placeRoot(this.root, region);
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(1, 64, 40),
      new THREE.MeshStandardMaterial({ color: '#7d8cff', roughness: 0.9, transparent: true, opacity: 0.04, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }),
    );
    this.ball.renderOrder = 1;
    for (let i = 0; i < 2; i++) {
      this.ends.push(new THREE.Mesh(new THREE.SphereGeometry(0.035, 20, 14), new THREE.MeshStandardMaterial({ color: '#aab4c0', emissive: AXIS_COLOR, emissiveIntensity: 0.08 })));
    }
    const sun = new THREE.DirectionalLight('#ffffff', 2);
    sun.position.set(2, 4, 3);
    this.root.add(new THREE.HemisphereLight('#dfe6ff', '#20222c', 1.2), sun, this.ball, this.spin.object, this.field.object, this.turning.object, this.felt.object);
    this.root.add(...this.ends, this.thin.object, this.path.object, this.lines.object);
    this.path.object.renderOrder = 2;
    this.lines.object.renderOrder = 2;
    this.drawSphere();
  }

  private drawSphere(): void {
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color(EDGE_COLOR);
    const circle = (point: (a: number) => [number, number, number], f: number): void => {
      for (let i = 0; i < 96; i++) {
        pos.push(...point((i * Math.PI) / 48), ...point(((i + 1) * Math.PI) / 48));
        for (let k = 0; k < 2; k++) col.push(c.r * f, c.g * f, c.b * f);
      }
    };
    circle((a) => [Math.cos(a), 0, Math.sin(a)], 1.6);
    circle((a) => [Math.cos(a), Math.sin(a), 0], 0.8);
    circle((a) => [0, Math.sin(a), Math.cos(a)], 0.8);
    for (const h of [0.5, -0.5]) circle((a) => [Math.sqrt(0.75) * Math.cos(a), h, Math.sqrt(0.75) * Math.sin(a)], 0.4);
    for (const [x, y, z] of [[1.12, 0, 0], [0, 1.12, 0], [0, 0, 1.12]] as const) {
      pos.push(-x, -y, -z, x, y, z);
      for (let k = 0; k < 2; k++) col.push(c.r * 0.8, c.g * 0.8, c.b * 0.8);
    }
    this.thin.set(pos, col);
  }

  // ------------------------------------------------------------------ what follows the sim
  sync(sim: SpinSim, d: SpinDisplay): void {
    // seen from the turning frame everything is turned back about z by the angle of the drive field
    const w = (2 * Math.PI * sim.drive.mhz) / 1000;
    const angle = (step: number): number => (d.turning ? w * step * SPIN_DT : 0);
    const back = (v: Vec3, a: number): Vec3 => [v[0] * Math.cos(a) + v[1] * Math.sin(a), v[1] * Math.cos(a) - v[0] * Math.sin(a), v[2]];
    const now = angle(sim.stepIndex);
    const s = toView(back(sim.direction(), now));
    const f = sim.fields();
    const lit = (term: string): number => (d.emphasis === null || d.emphasis === term ? 1 : 0.35);
    this.spin.set(s, lit('spin'));
    const b0 = arrowTip(back(f.b0, now));
    this.field.set(b0, (d.turning ? 0.35 : 1) * lit('field'));
    const b1 = arrowTip(back(f.b1, now));
    this.turning.set(b1, f.on ? lit('drive') : 0);
    // in the turning frame a part w/γ of the field along z is used up by the turning
    const all: Vec3 = [f.b0[0] + (f.on ? f.b1[0] : 0), f.b0[1] + (f.on ? f.b1[1] : 0), f.b0[2] - w / GAMMA_E];
    const felt = arrowTip(back(all, now));
    this.felt.set(felt, d.turning ? 1 : 0);

    const axis = toView(back(sim.axis, now));
    this.points.spin.copy(s);
    this.points.field.copy(b0);
    this.points.axis.copy(axis).multiplyScalar(AXIS_REACH);
    this.points['axis-back'].copy(axis).multiplyScalar(-AXIS_REACH);
    this.ends[0]!.position.copy(this.points.axis);
    this.ends[1]!.position.copy(this.points['axis-back']);
    this.ends.forEach((e, i) => e.scale.setScalar((i === 0 ? 1.25 : 0.8) * (this.hot === 'axis' || this.hot === 'axis-back' ? 1.4 : 1)));
    const c = new THREE.Color(AXIS_COLOR).multiplyScalar(0.7);
    this.lines.set([...this.points['axis-back'].toArray(), ...this.points.axis.toArray()], [c.r, c.g, c.b, c.r, c.g, c.b]);
    this.syncPath(sim, d, back, angle, s);
    this.syncLabels(sim, d, { s, b0, b1, felt, on: f.on, fieldSize: Math.hypot(...f.b0), feltSize: Math.hypot(...all) });
    this.synced = sim.revision;
  }

  private syncPath(sim: SpinSim, d: SpinDisplay, back: (v: Vec3, a: number) => Vec3, angle: (step: number) => number, tip: THREE.Vector3): void {
    const n = sim.trail.length / 4;
    const key = `${sim.stepIndex} ${sim.revision} ${d.turning}`;
    if (key === this.pathKey) return;
    this.pathKey = key;
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color(SPIN_COLOR);
    const at = (i: number): THREE.Vector3 =>
      i === n ? tip : toView(back([sim.trail[4 * i]!, sim.trail[4 * i + 1]!, sim.trail[4 * i + 2]!], angle(sim.trail[4 * i + 3]!)));
    let a = n > 0 ? at(0) : tip;
    for (let i = 1; i <= n; i++) {
      const b = at(i);
      const f = 0.12 + 0.88 * (i / n) ** 2;
      // a measurement jumps: no line through the sphere
      if (a.distanceTo(b) < 0.5) {
        pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
        for (let k = 0; k < 2; k++) col.push(c.r * f, c.g * f, c.b * f);
      }
      a = b;
    }
    this.path.set(pos, col);
  }

  private syncLabels(sim: SpinSim, d: SpinDisplay, p: { s: THREE.Vector3; b0: THREE.Vector3; b1: THREE.Vector3; felt: THREE.Vector3; on: boolean; fieldSize: number; feltSize: number }): void {
    const keep = new Set<string>();
    const label = (id: string, at: THREE.Vector3, html: string, offsetY = -14): void => {
      this.labels.set(id, this.root.localToWorld(at.clone()), html, { offsetY });
      keep.add(id);
    };
    const tint = (color: string, text: string): string => `<span style="color:${color}">${text}</span>`;
    label('up', new THREE.Vector3(0, 1.12, 0), '<span class="dim">↑ z</span>', -10);
    label('down', new THREE.Vector3(0, -1.12, 0), '<span class="dim">↓</span>', 12);
    label('x', new THREE.Vector3(1.12, 0, 0), `<span class="dim">x${d.turning ? '′' : ''}</span>`, 0);
    label('y', new THREE.Vector3(0, 0, -1.12), `<span class="dim">y${d.turning ? '′' : ''}</span>`, 0);
    if (p.fieldSize > 0) label('field', p.b0, tint(FIELD_COLOR, `B₀ ${p.fieldSize.toFixed(2)} mT`), p.b0.y >= 0 ? -16 : 16);
    if (p.on) label('drive', p.b1, tint(DRIVE_COLOR, `B₁ ${sim.drive.b1.toFixed(2)} mT`), 16);
    if (d.turning && p.feltSize > 0.005) label('felt', p.felt, tint(FELT_COLOR, `felt here: ${p.feltSize.toFixed(2)} mT`), 16);
    const up = sim.chance();
    const total = sim.tallyFits() ? sim.tally.up + sim.tally.down : 0;
    const end = (share: number, count: number, sign: string): string =>
      `${sign} ${(100 * share).toFixed(0)} %${total > 0 ? ` <span class="dim">· found ${count.toLocaleString('en')}</span>` : ''}`;
    label('with', this.points.axis, end(up, sim.tally.up, '+'), -18);
    label('against', this.points['axis-back'], end(1 - up, sim.tally.down, '−'), 18);
    this.labels.prune(keep);
  }

  syncedWith(sim: SpinSim): boolean {
    return sim.revision === this.synced;
  }

  // ------------------------------------------------------------------ pointer
  /** The handle under a ray: the one whose point is closest to it. */
  pick(ray: THREE.Ray): SpinHandle | null {
    const r = localRay(this.root, ray);
    let best: SpinHandle | null = null;
    let d = GRAB;
    for (const id of ['spin', 'axis', 'axis-back', 'field'] as const) {
      if (id === 'field' && !this.field.object.visible) continue; // no field, no arrow, nothing to take hold of
      const q = Math.sqrt(r.distanceSqToPoint(this.points[id]));
      if (q < d) [best, d] = [id, q];
    }
    return best;
  }

  /** Where a dragged direction goes: the point of the sphere of radius `radius` under the ray, on the side where it already is. */
  onSphere(ray: THREE.Ray, handle: SpinHandle): Vec3 {
    const r = localRay(this.root, ray);
    const radius = this.points[handle].length();
    const near = -r.origin.dot(r.direction);
    const foot = r.at(near, new THREE.Vector3());
    const h2 = radius * radius - foot.lengthSq();
    if (h2 <= 0) return fromView(foot.normalize());
    const [a, b] = [near - Math.sqrt(h2), near + Math.sqrt(h2)].map((t) => r.at(t, new THREE.Vector3()));
    const p = a!.distanceTo(this.points[handle]) <= b!.distanceTo(this.points[handle]) ? a! : b!;
    return fromView(p.normalize());
  }

  /** Where the tip of the field arrow goes: in the plane through it that faces the camera. The arrow's length gives the size of the field. */
  fieldAt(ray: THREE.Ray, facing: THREE.Vector3): Vec3 | null {
    const r = localRay(this.root, ray);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(facing.clone().normalize(), this.points.field);
    const p = r.intersectPlane(plane, new THREE.Vector3());
    if (!p) return null;
    const l = p.length();
    return l < 1e-6 ? [0, 0, 0] : fromView(p.multiplyScalar((l / PER_ROOT_MT) ** 2 / l));
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.heightPx = height;
  }

  updateLabels(camera: THREE.Camera): void {
    this.labels.update(camera, this.width, this.heightPx);
  }

  dispose(): void {
    this.labels.dispose();
    for (const a of [this.spin, this.field, this.turning, this.felt]) a.dispose();
    for (const m of [this.ball, ...this.ends]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.lines.dispose();
    this.thin.dispose();
    this.path.dispose();
  }
}
