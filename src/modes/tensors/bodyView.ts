/**
 * The body of cubes as one group placed by the sim's region (1 unit = 10 cm), y up. The point that stays put is the origin. Arrows for ω and L grow with the cube root of
 * their size, so that slow and fast spins can both be read.
 */
import { float, fwidth, max, min, uv, vec3 } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { fmt } from '../../physics/core/format';
import { norm, type Vec3 } from '../../physics/core/vec3';
import type { Mat3 } from '../../physics/matrices/mat3';
import { SolidArrow } from '../../render/arrow';
import { colouredInstances } from '../../render/buffers';
import { closest, onFacingPlane, onSphere } from '../../render/dragging';
import { makeFloorGrid } from '../../render/floorGrid';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { localRay, placeRoot } from '../../render/regionRoot';
import { AXIS_NAMES, AxesHandle } from './axesHandle';
import { AXIS_COLORS, L_COLOR, MAIN_COLOR, OMEGA_COLOR, PIVOT_COLOR, POKE_COLOR, STUFF_COLOR, TRACE_COLOR } from './colors';
import { MAX_CUBES } from './sim/bodyModel';
import type { BodySim } from './sim/bodySim';
import { axisOf } from './sim/common';

// TSL's node types do not follow arithmetic
type AnyNode = any;

/**
 * Dark lines where cubes meet, as a factor on their colour. Drawn in the material and not as gaps: a gap seen at a flat angle is thinner than a pixel and breaks into dots.
 * The line is averaged over the pixel, so that it fades in the distance instead.
 */
function joints(): AnyNode {
  const across = (x: AnyNode): AnyNode => {
    const pixel = fwidth(x).max(1e-5);
    const edge = min(x, x.oneMinus());
    return float(JOINT).sub(edge).div(pixel).add(0.5).clamp(0, 1).mul(float(2 * JOINT).div(pixel).min(1));
  };
  const at: AnyNode = uv();
  return vec3(max(across(at.x), across(at.y)).mul(0.6).oneMinus());
}
/** Half the width of a joint, in edges of a cube. */
const JOINT = 0.015;

export interface BodyDisplay {
  ellipsoid: boolean;
  main: boolean;
  path: boolean;
  axes: boolean;
  emphasis: string | null;
  /** A cube about to be put on or taken away, and where a push would go. */
  ghost: { at: Vec3; kind: 'add' | 'remove'; stuff: string } | null;
  push: { at: Vec3; dir: Vec3; now: boolean } | null;
}

export type BodyHandle = `axis-${0 | 1 | 2}` | 'omega';

/** A face of a cube of the body. */
export interface Facet {
  cube: Vec3;
  normal: Vec3;
  /** The point that was hit, in grid units of the body. */
  point: Vec3;
}

/** Length of the arrow for 1 rad/s. */
const OMEGA_ONE = 1.75;
/** L is drawn a little shorter than ω for a spin about the middle axis, or it would hide it. */
const L_SHARE = 0.82;
const AXES = 4.6;
const TRACE = 4.2;
const FLOOR = -3.4;

export class BodyView {
  readonly root = new THREE.Group();
  readonly axes = new AxesHandle(AXES);
  hot: BodyHandle | null = null;
  private readonly labels: LabelLayer;
  /** Turns with the body; its children are placed in grid units. */
  private readonly body = new THREE.Group();
  private readonly cubes: THREE.InstancedMesh;
  private readonly ghost: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private readonly blob: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private readonly main = new FatLines({ width: 2.4 });
  private readonly path = new FatLines({ width: 2, opacity: 0.9 });
  private readonly omega = new SolidArrow(OMEGA_COLOR, 0.06);
  private readonly L = new SolidArrow(L_COLOR, 0.075);
  private readonly push = new SolidArrow(POKE_COLOR, 0.07);
  private readonly stand: THREE.Mesh;
  private readonly bead: THREE.Mesh;
  private readonly floor = makeFloorGrid(9);
  private readonly tip = new THREE.Vector3();
  private built = '';
  private synced = -1;
  private width = 1;
  private height = 1;

  constructor(overlay: HTMLElement, region: BodySim['region']) {
    this.labels = new LabelLayer(overlay);
    placeRoot(this.root, region);
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0.15 });
    mat.colorNode = joints();
    this.cubes = colouredInstances(new THREE.BoxGeometry(1, 1, 1), mat, MAX_CUBES);
    this.cubes.frustumCulled = false;
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1.01, 1.01, 1.01), new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.45, depthWrite: false }));
    this.blob = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.MeshStandardMaterial({ color: MAIN_COLOR, transparent: true, opacity: 0.22, roughness: 0.6, depthWrite: false }));
    this.blob.renderOrder = 2;
    this.stand = new THREE.Mesh(new THREE.ConeGeometry(0.75, -FLOOR, 40, 1).translate(0, FLOOR / 2, 0), new THREE.MeshStandardMaterial({ color: '#39424e', roughness: 0.8, transparent: true, opacity: 0.75 }));
    this.bead = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), new THREE.MeshStandardMaterial({ color: PIVOT_COLOR, emissive: PIVOT_COLOR, emissiveIntensity: 0.4 }));
    this.floor.position.y = FLOOR;
    this.main.object.renderOrder = 3;
    this.main.material.depthTest = false;
    const sun = new THREE.DirectionalLight('#ffffff', 2.4);
    sun.position.set(3, 6, 5);
    this.body.add(this.cubes, this.ghost, this.blob, this.main.object, this.push.object);
    this.root.add(new THREE.HemisphereLight('#e6ecff', '#23252f', 1.4), sun, this.body, this.path.object, this.omega.object, this.L.object, this.stand, this.bead, this.floor, this.axes.object);
  }

  // ------------------------------------------------------------------ what follows the sim
  sync(sim: BodySim, d: BodyDisplay): void {
    const { q } = sim.state;
    const held = sim.held();
    const lit = (term: string): number => (d.emphasis === null || d.emphasis === term ? 1 : 0.25);
    this.body.quaternion.set(q[1], q[2], q[3], q[0]);
    this.body.position.set(...sim.place([0, 0, 0]));
    this.build(sim);
    const w = sim.omega();
    const L = sim.L();
    const rooted = (v: Vec3, k: number): THREE.Vector3 => {
      const l = norm(v);
      return new THREE.Vector3(...v).multiplyScalar(l > 0 ? k * l ** (-2 / 3) : 0);
    };
    this.tip.copy(rooted(w, OMEGA_ONE));
    this.omega.set(this.tip, lit('omega'));
    const Ltip = rooted(L, (L_SHARE * OMEGA_ONE) / Math.cbrt(sim.top.principal.values[1]));
    this.L.set(Ltip, lit('L'));
    this.omega.object.scale.set(this.hot === 'omega' ? 1.6 : 1, 1, this.hot === 'omega' ? 1.6 : 1);
    this.axes.object.visible = d.axes;
    this.axes.hot = this.hot?.startsWith('axis') ? Number(this.hot.slice(5)) : null;
    const mine = sim.myAxes();
    const R = sim.axesOn === 'space' ? mine : ([0, 1, 2].flatMap((i) => this.turned(q, axisOf(mine, i))) as Mat3);
    this.axes.set(R);
    this.stand.visible = this.bead.visible = this.floor.visible = sim.pivot !== null;
    // the ellipsoid that has the same mass and inertia: a² = 5/(2m)·(I₂ + I₃ − I₁)
    this.blob.visible = d.ellipsoid;
    const com = sim.props.com.map((x) => 10 * x) as Vec3;
    if (d.ellipsoid) this.drawBlob(sim, com);
    this.drawMain(sim, d.main, held);
    this.ghost.visible = d.ghost !== null;
    if (d.ghost) {
      this.ghost.position.set(...d.ghost.at);
      this.ghost.material.color.set(d.ghost.kind === 'add' ? STUFF_COLOR[d.ghost.stuff]! : '#ff5a4d');
      this.ghost.material.emissive.set(d.ghost.kind === 'add' ? '#000000' : '#5a1410');
    }
    this.push.object.visible = d.push !== null;
    if (d.push) {
      const to = new THREE.Vector3(...d.push.at);
      this.push.between(to.clone().addScaledVector(new THREE.Vector3(...d.push.dir), -1.7), to, d.push.now ? 1 : 0.6);
    }
    this.syncPath(sim, d.path);
    this.syncLabels(sim, d, { w: norm(w), L: norm(L), Ltip });
    this.synced = sim.revision;
  }

  private turned(q: readonly number[], v: Vec3): Vec3 {
    return new THREE.Vector3(...v).applyQuaternion(new THREE.Quaternion(q[1], q[2], q[3], q[0])).toArray();
  }

  private build(sim: BodySim): void {
    const key = JSON.stringify(sim.bricks);
    if (key === this.built) return;
    this.built = key;
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    sim.bricks.forEach((b, i) => {
      this.cubes.setMatrixAt(i, m.makeTranslation(...b.at));
      this.cubes.setColorAt(i, c.set(STUFF_COLOR[b.stuff]!));
    });
    this.cubes.count = sim.bricks.length;
    this.cubes.instanceMatrix.needsUpdate = true;
    this.cubes.instanceColor!.needsUpdate = true;
  }

  private drawBlob(sim: BodySim, com: Vec3): void {
    // about the centre of mass, also for a body that is held
    const { values, axes } = sim.floating();
    const [a, b, c] = values;
    const half = (x: number): number => 10 * Math.sqrt(Math.max(0, (2.5 / sim.props.mass) * x));
    this.blob.scale.set(half(b + c - a), half(a + c - b), half(a + b - c));
    this.blob.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(...([0, 1, 2].map((i) => new THREE.Vector3(...axisOf(axes, i))) as [THREE.Vector3, THREE.Vector3, THREE.Vector3])));
    this.blob.position.set(...com);
  }

  private readonly mainTips = [0, 1, 2].map(() => new THREE.Vector3());

  private drawMain(sim: BodySim, on: boolean, held: Vec3): void {
    this.main.object.visible = on;
    if (!on) return;
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color(MAIN_COLOR);
    for (let i = 0; i < 3; i++) {
      const e = new THREE.Vector3(...axisOf(sim.top.principal.axes, i)).multiplyScalar(3.9);
      const o = new THREE.Vector3(...held);
      this.mainTips[i]!.copy(o).add(e);
      pos.push(...o.clone().sub(e).toArray(), ...this.mainTips[i]!.toArray());
      for (let k = 0; k < 2; k++) col.push(0.8 * c.r, 0.8 * c.g, 0.8 * c.b);
    }
    this.main.set(pos, col);
  }

  private syncPath(sim: BodySim, on: boolean): void {
    this.path.object.visible = on;
    if (!on) return;
    const n = sim.trail.length / 6;
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color(TRACE_COLOR);
    const now = this.turned(sim.state.q, sim.axis());
    const at = (i: number): Vec3 => (i === n ? now : [sim.trail[6 * i]!, sim.trail[6 * i + 1]!, sim.trail[6 * i + 2]!]);
    for (let i = 1; i <= n; i++) {
      const [a, b] = [at(i - 1), at(i)];
      const f = 0.1 + 0.9 * (i / n) ** 2;
      // a fast spin leaves its points far apart: a smooth curve through them and their neighbours (Catmull–Rom), on the sphere
      const gap = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const parts = gap > 0.12 ? Math.min(8, Math.ceil(gap / 0.08)) : 1;
      const [before, after] = parts > 1 ? [at(Math.max(0, i - 2)), at(Math.min(n, i + 1))] : [a, b];
      let from = a;
      for (let k = 1; k <= parts; k++) {
        let to = b;
        if (k < parts) {
          const t = k / parts;
          const [p, q, r, s] = [-0.5 * t + t * t - 0.5 * t ** 3, 1 - 2.5 * t * t + 1.5 * t ** 3, 0.5 * t + 2 * t * t - 1.5 * t ** 3, -0.5 * t * t + 0.5 * t ** 3];
          const m = [0, 1, 2].map((j) => p * before[j]! + q * a[j]! + r * b[j]! + s * after[j]!) as Vec3;
          const l = norm(m);
          to = [m[0] / l, m[1] / l, m[2] / l];
        }
        pos.push(TRACE * from[0], TRACE * from[1], TRACE * from[2], TRACE * to[0], TRACE * to[1], TRACE * to[2]);
        for (let j = 0; j < 2; j++) col.push(c.r * f, c.g * f, c.b * f);
        from = to;
      }
    }
    // the axis itself
    pos.push(0, 0, 0, TRACE * now[0], TRACE * now[1], TRACE * now[2]);
    for (let k = 0; k < 2; k++) col.push(0.45 * c.r, 0.45 * c.g, 0.45 * c.b);
    this.path.set(pos, col);
  }

  private syncLabels(sim: BodySim, d: BodyDisplay, p: { w: number; L: number; Ltip: THREE.Vector3 }): void {
    const keep = new Set<string>();
    const label = (id: string, at: THREE.Vector3, html: string, offsetY = -16): void => {
      this.labels.set(id, this.root.localToWorld(at.clone()), html, { offsetY });
      keep.add(id);
    };
    const tint = (color: string, text: string): string => `<span style="color:${color}">${text}</span>`;
    if (d.axes) this.axes.tips.forEach((at, i) => label(`axis-${i}`, at, tint(AXIS_COLORS[i]!, AXIS_NAMES[i]!)));
    if (p.w > 0.01) {
      // side by side when the arrows are close
      const close = this.tip.distanceTo(p.Ltip) < 0.9;
      label('omega', this.tip, tint(OMEGA_COLOR, `ω ${fmt(p.w, 3)} rad/s`), this.tip.y >= p.Ltip.y || !close ? -18 : 18);
      label('L', p.Ltip, tint(L_COLOR, `L ${fmt(p.L, 3)}`), this.tip.y >= p.Ltip.y && close ? 18 : -18);
    }
    if (d.main) this.mainTips.forEach((t, i) => {
      const at = this.root.worldToLocal(this.body.localToWorld(t.clone()));
      label(`main-${i}`, at, tint(MAIN_COLOR, `I${'₁₂₃'[i]} ${fmt(sim.top.principal.values[i]!, 3)}`), 14);
    });
    this.labels.prune(keep);
  }

  syncedWith(sim: BodySim): boolean {
    return sim.revision === this.synced;
  }

  // ------------------------------------------------------------------ pointer
  pick(ray: THREE.Ray, d: BodyDisplay): BodyHandle | null {
    const r = localRay(this.root, ray);
    return closest<BodyHandle>(r, [
      ...(d.axes ? this.axes.handles().map((h) => ({ ...h, id: `axis-${h.id}` as BodyHandle })) : []),
      ...(this.omega.object.visible ? [{ id: 'omega' as BodyHandle, at: this.tip, reach: 0.45 }] : []),
    ]);
  }

  /** New direction of a dragged axis tip, in space. */
  direction(ray: THREE.Ray, i: number): Vec3 {
    const now = this.axes.tips[i]!;
    return onSphere(localRay(this.root, ray), AXES, now).normalize().toArray();
  }

  /** The angular velocity that puts the tip of the arrow under the pointer, rad/s, in space. */
  spinAt(ray: THREE.Ray, facing: THREE.Vector3): Vec3 | null {
    const p = onFacingPlane(localRay(this.root, ray), facing, this.tip);
    if (!p) return null;
    return p.multiplyScalar(p.length() ** 2 / OMEGA_ONE ** 3).toArray();
  }

  /** The face of the body under a ray. */
  facet(ray: THREE.Ray, sim: BodySim): Facet | null {
    const r = localRay(this.root, ray);
    const o = sim.bodyPoint(r.origin.toArray());
    const e = sim.bodyPoint(r.origin.clone().add(r.direction).toArray());
    const dir: Vec3 = [e[0] - o[0], e[1] - o[1], e[2] - o[2]];
    let best: Facet | null = null;
    let near = Infinity;
    for (const { at } of sim.bricks) {
      let [t0, t1, axis] = [-Infinity, Infinity, 0];
      for (let k = 0; k < 3; k++) {
        const [a, b] = [(at[k]! - 0.5 - o[k]!) / dir[k]!, (at[k]! + 0.5 - o[k]!) / dir[k]!].sort((x, y) => x - y) as [number, number];
        if (a > t0) [t0, axis] = [a, k];
        t1 = Math.min(t1, b);
      }
      if (t0 > t1 || t0 < 0 || t0 >= near) continue;
      near = t0;
      const normal: Vec3 = [0, 0, 0];
      normal[axis] = -Math.sign(dir[axis]!);
      best = { cube: at, normal, point: [o[0] + t0 * dir[0], o[1] + t0 * dir[1], o[2] + t0 * dir[2]] };
    }
    return best;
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
    for (const a of [this.omega, this.L, this.push]) a.dispose();
    this.main.dispose();
    this.path.dispose();
    this.cubes.dispose();
    for (const m of [this.cubes, this.ghost, this.blob, this.stand, this.bead, this.floor]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
