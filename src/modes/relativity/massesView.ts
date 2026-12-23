/**
 * Everything that is drawn into the picture of the many masses: paths, light rays, speeds, clocks, the plane. These things are drawn where they are, not
 * where the bent light would show them. One group, placed by the region of the sim.
 */
import * as THREE from 'three/webgpu';
import { Fn, Loop, float, int, length, max, min, positionLocal, select, smoothstep, sqrt, texture, uniform, uniformArray, varying, vec2, vec4 } from 'three/tsl';
import type { Region } from '../../physics/core/region';
import { addScaled, cross, norm, normalize, sub, type Vec3 } from '../../physics/core/vec3';
import { blackbodyColor } from '../../physics/core/blackbody';
import { colormapTexture } from '../../render/colormapTexture';
import { makeFloorGrid } from '../../render/floorGrid';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { placeRoot } from '../../render/regionRoot';
import { BODY_COLOR, CLOCK_COLOR, LIGHT_COLOR, PICK_COLOR } from './colors';
import { FIELD, GM_ONE, KMS, MAX_BODIES, type BodySpec } from './sim/massesModel';
import { PATH_EVERY, PATH_POINTS, type MassesSim, type Star } from './sim/massesSim';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export interface MarksDisplay {
  paths: boolean;
  rays: boolean;
  clocks: boolean;
  plane: boolean;
  rates: boolean;
  selected: number | null;
  hot: number | null;
  /** Something about to be put there. */
  ghost: BodySpec | null;
}

/** Length of the arrow, AU per km/s. */
export const ARROW = 1 / 12;
/** Slowest clock on the colour scale of the plane: 1 − rate. */
export const RATES_MAX = 0.08;
const RAYS = 12;
const RAY_STEPS = 60;
const RAY_FROM = -0.95 * FIELD;
const RAY_LENGTH = 1.9 * FIELD;

const linear = (hex: string): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** Colour of the path of a body. */
const pathColor = (b: Star): readonly number[] => (b.kelvin > 0 ? blackbodyColor(b.kelvin) : linear(b.mass.m > 0 ? BODY_COLOR : CLOCK_COLOR));

export class MassesView {
  readonly root = new THREE.Group();
  private readonly labels: LabelLayer;
  private readonly paths = new FatLines({ width: 1.8, opacity: 0.8 });
  private readonly rays = new FatLines({ width: 1.6, opacity: 0.85 });
  private readonly arrows = new FatLines({ width: 2.4 });
  private readonly plane = makeFloorGrid(FIELD);
  private readonly map = colormapTexture('sequential');
  private readonly rates: THREE.Mesh;
  /** Bodies hide what is behind them; their picture comes from `MassesSky`. */
  private readonly solid: THREE.Mesh[];
  private readonly ball = new THREE.SphereGeometry(1, 32, 20);
  private readonly unseen = new THREE.MeshBasicMaterial({ colorWrite: false });
  private readonly place = Array.from({ length: MAX_BODIES }, () => new THREE.Vector4());
  private readonly radius = Array.from({ length: MAX_BODIES }, () => new THREE.Vector4());
  private readonly count = uniform(0, 'int');
  private drawn = '';
  private shone = '';
  private width = 1;
  private height = 1;

  constructor(overlay: HTMLElement, region: Region) {
    placeRoot(this.root, region);
    this.labels = new LabelLayer(overlay);
    this.solid = Array.from({ length: MAX_BODIES }, () => {
      const m = new THREE.Mesh(this.ball, this.unseen);
      m.renderOrder = -9;
      return m;
    });
    this.rates = this.buildRates();
    this.root.add(...this.solid, this.rates, this.plane, this.paths.object, this.rays.object, this.arrows.object);
  }

  /** The plane coloured by how slowly a clock held there runs: Φ/c² of all bodies. */
  private buildRates(): THREE.Mesh {
    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.depthWrite = false;
    mat.side = THREE.DoubleSide;
    mat.forceSinglePass = true;
    mat.fog = false;
    mat.lights = false;
    const at: AnyNode = uniformArray(this.place, 'vec4');
    const size: AnyNode = uniformArray(this.radius, 'vec4');
    const p: AnyNode = varying(positionLocal);
    const color = (): AnyNode => {
      const phi = float(0).toVar();
      (Loop as AnyNode)({ start: int(0), end: this.count, type: 'int', condition: '<' }, ({ i }: AnyNode) => {
        const q = at.element(i).toVar();
        const R = size.element(i).x.toVar();
        const d = length(p.sub(q.xyz)).toVar();
        phi.addAssign(q.w.mul(select(d.greaterThan(R), float(1).div(max(d, 1e-6)), R.mul(R).mul(3).sub(d.mul(d)).mul(0.5).div(R.mul(R).mul(R)))));
      });
      const slow = float(1).sub(sqrt(max(float(1).sub(phi.mul(2)), 0)));
      const c: AnyNode = texture(this.map, vec2(min(slow.div(RATES_MAX), 1), 0.5));
      return vec4(c.rgb, smoothstep(FIELD, FIELD * 0.8, length(p)).mul(0.6));
    };
    mat.fragmentNode = Fn(color)() as AnyNode;
    const m = new THREE.Mesh(new THREE.CircleGeometry(FIELD, 96).rotateX(-Math.PI / 2), mat);
    m.renderOrder = -2;
    return m;
  }

  sync(sim: MassesSim, d: MarksDisplay): void {
    const c2 = sim.speedOfLight() ** 2;
    this.solid.forEach((m, i) => {
      const b = sim.bodies[i];
      m.visible = !!b;
      if (!b) return;
      m.position.set(...b.mass.x);
      m.scale.setScalar(b.mass.radius);
      this.place[i]!.set(...b.mass.x, b.mass.m / c2);
      this.radius[i]!.set(b.mass.radius, 0, 0, 0);
    });
    this.count.value = sim.bodies.length;
    this.rates.visible = d.rates;
    this.plane.visible = d.plane;
    this.paths.object.visible = d.paths;
    this.rays.object.visible = d.rays;
    const state = JSON.stringify([sim.stepIndex, sim.revision, d]);
    if (state === this.drawn) return;
    this.drawn = state;
    if (d.paths) this.drawPaths(sim);
    if (d.rays) this.drawRays(sim);
    this.drawMarks(sim, d);
  }

  private drawPaths(sim: MassesSim): void {
    const at: number[] = [];
    const color: number[] = [];
    for (const b of sim.bodies) {
      const c = pathColor(b);
      const { path } = b;
      const n = path.length / 3;
      const shade = (k: number): number => 0.75 * Math.max(0.06, 1 - (n - k) / PATH_POINTS);
      for (let k = 1; k <= n; k++) {
        const to: readonly number[] = k < n ? path.slice(3 * k, 3 * k + 3) : b.mass.x;
        at.push(path[3 * k - 3]!, path[3 * k - 2]!, path[3 * k - 1]!, to[0]!, to[1]!, to[2]!);
        const [s, t] = [shade(k - 1), shade(k)];
        color.push(c[0]! * s, c[1]! * s, c[2]! * s, c[0]! * t, c[1]! * t, c[2]! * t);
      }
    }
    this.paths.set(at, color);
  }

  /** Light from the left, in the plane y = 0, until it meets a body. */
  private drawRays(sim: MassesSim): void {
    const state = `${Math.floor(sim.stepIndex / PATH_EVERY)} ${sim.revision}`;
    if (state === this.shone) return;
    this.shone = state;
    const at: number[] = [];
    const color: number[] = [];
    const c = linear(LIGHT_COLOR);
    for (let k = 0; k < RAYS; k++) {
      const z = (k - (RAYS - 1) / 2) * 0.62;
      const way = sim.ray([RAY_FROM, 0, z], [1, 0, 0], RAY_LENGTH, RAY_STEPS);
      for (let i = 1; i < way.length; i++) {
        const [a, b] = [way[i - 1]!, way[i]!];
        at.push(...a, ...b);
        color.push(...c, ...c);
        if (sim.bodies.some(({ mass }) => mass.m > 0 && segmentDistance(mass.x, a, b) < mass.radius)) break;
      }
    }
    this.rays.set(at, color);
  }

  private drawMarks(sim: MassesSim, d: MarksDisplay): void {
    const at: number[] = [];
    const color: number[] = [];
    const keep = new Set<string>();
    const label = (id: string, x: Vec3, html: string, offsetY: number): void => {
      this.labels.set(id, new THREE.Vector3(...x).applyMatrix4(this.root.matrixWorld), html, { offsetY });
      keep.add(id);
    };
    const arrow = (x: Vec3, v: Vec3, c: readonly number[]): Vec3 => {
      const l = norm(v) * KMS * ARROW;
      const tip = addScaled(x, normalize(v), l);
      if (l < 0.02) return x;
      const way = normalize(v);
      const flat = cross(way, [0, 1, 0]);
      const side = norm(flat) > 1e-3 ? normalize(flat) : ([1, 0, 0] as Vec3);
      const h = Math.min(0.3, 0.4 * l);
      for (const [a, b] of [[x, tip], [tip, addScaled(addScaled(tip, way, -h), side, 0.5 * h)], [tip, addScaled(addScaled(tip, way, -h), side, -0.5 * h)]] as const) {
        at.push(...a, ...b);
        color.push(...c, ...c);
      }
      return tip;
    };
    sim.bodies.forEach((b, i) => {
      const picked = b.id === d.selected || b.id === d.hot;
      if (b.id === d.selected) arrow(b.mass.x, b.mass.v, linear(PICK_COLOR));
      if (picked || (d.clocks && b.mass.m < 0.01 * GM_ONE)) label(`body-${b.id}`, b.mass.x, `<b>${b.id}</b> ${b.tau.toFixed(3)} years · ${(100 * sim.rateOf(i)).toFixed(1)} %`, 24);
    });
    if (d.ghost) {
      const { x, v, radius } = d.ghost;
      const c = linear(PICK_COLOR);
      // a ring that shows the size, in the plane of the screen it does not need to face the eye
      for (let k = 0; k < 32; k++) {
        const p = [k, k + 1].map((i): Vec3 => [x[0] + radius * Math.cos((i * Math.PI) / 16), x[1], x[2] + radius * Math.sin((i * Math.PI) / 16)]);
        at.push(...p[0]!, ...p[1]!);
        color.push(...c, ...c);
      }
      label('ghost', arrow(x, v, c), norm(v) > 0 ? `${(norm(v) * KMS).toFixed(1)} km/s` : 'at rest', -16);
    }
    this.arrows.set(at, color);
    this.labels.prune(keep);
  }

  /** The body under a point of the screen (pixels): inside its disc, or close to it. */
  pick(sim: MassesSim, camera: THREE.PerspectiveCamera, x: number, y: number): Star | null {
    let best: Star | null = null;
    let near = Infinity;
    const v = new THREE.Vector3();
    const perRadian = this.height / 2 / Math.tan((camera.fov * Math.PI) / 360);
    for (const b of sim.bodies) {
      v.set(...b.mass.x).applyMatrix4(this.root.matrixWorld).project(camera);
      if (v.z >= 1) continue;
      const d = Math.hypot(((v.x + 1) / 2) * this.width - x, ((1 - v.y) / 2) * this.height - y);
      const reach = Math.max(14, (perRadian * b.mass.radius) / Math.max(1e-6, norm(sub(b.mass.x, sim.eye))));
      if (d < reach && d < near) [best, near] = [b, d];
    }
    return best;
  }

  updateLabels(camera: THREE.Camera): void {
    this.labels.update(camera, this.width, this.height);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  dispose(): void {
    this.labels.dispose();
    for (const l of [this.paths, this.rays, this.arrows]) l.dispose();
    for (const m of [this.plane, this.rates]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.ball.dispose();
    this.unseen.dispose();
    this.map.dispose();
  }
}

function segmentDistance(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a);
  const ap = sub(p, a);
  const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const t = l2 > 0 ? Math.min(1, Math.max(0, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2)) : 0;
  return norm(addScaled(ap, ab, -t));
}
