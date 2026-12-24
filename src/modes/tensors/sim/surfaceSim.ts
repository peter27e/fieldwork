import type { Region } from '../../../physics/core/region';
import { toLocal, toWorld } from '../../../physics/core/region';
import { addScaled, cross, distance, dot, norm, scale, sub, type Vec3 } from '../../../physics/core/vec3';
import { angleFrom, carry, enclosedCurvature, turn, stride, walk, type Walker } from '../../../physics/tensors/geodesic';
import { changeCoords, components, Surface, type Hill, type Jet, type Metric } from '../../../physics/tensors/surface';
import { clamp, entry, isCount, isNumber, isVec, no, OK, unit, type ActionResult } from './common';
import {
  BARE, FLAG_NEAR, frameAt, FROM_POLE, MAX_HEIGHT, MAX_HILLS, MAX_LAUNCHES, MAX_LENGTH, MAX_RADIUS, MAX_ROW, MAX_STEEP, MAX_WALK, MAX_WIDTH, MIN_WIDTH, PATH_EVERY, QUARTER_OFF, SHAPES,
  SURFACE_CHALLENGES, SURFACE_DT, SURFACE_PRESETS, towards, WALK_SPEED, type Launch, type Loop, type SurfaceExperiment,
} from './surfaceModel';

/** Local unit: 1 m of the surface. */
export const SURFACE_REGION: Readonly<Region> = { center: [0, 0, 0], halfSize: 4.5, worldPerUnit: 1.5 };

export interface SurfaceSetup extends SurfaceExperiment {
  v: 1;
  challenge: string | null;
}

export interface Me {
  /** Base point under the feet. */
  b: Vec3;
  /** Where the eyes point along the ground: unit tangent vector in space. */
  look: Vec3;
  /** Radians above the ground. */
  pitch: number;
}

export interface SurfaceRun {
  stepIndex: number;
  /** Step at which each launch and the loop began. */
  born: number[];
  loopBorn: number;
  me: Me | null;
  /** Base points of the way walked, three numbers each. */
  trail: Float64Array;
}

/** Numbers per mark of a ray: base point, velocity, carried arrow, point in space, normal. */
export const MARK = 15;
/** Longest path in steps. */
const LONGEST = Math.round(MAX_LENGTH / SURFACE_DT);
const MAX_RAYS = 45;
const MAX_TRAIL = 4000;
/** Spacing of the points of a loop. */
const LOOP_STEP = 0.05;
const STEP_ON_FOOT = 0.02;
/** Large steps of all paths together for the rough picture while something is dragged: up to about 40 ms with many hills. */
const ROUGH_STEPS = 6000;

/** One straightest path. Its state after k steps is always k steps forwards from the start, so a save needs no points. */
export interface Ray {
  launch: number;
  start: Walker;
  now: Walker;
  steps: number;
  /** It has reached the edge or its full length after `steps`. */
  ended: boolean;
  marks: number[];
}

/** A curved surface that the player sculpts, straightest paths and carried arrows on it, coordinates at one place, and a walker. No view. */
export class SurfaceSim {
  shapeId = 'plane';
  surface: Surface = new Surface(SHAPES.plane!.shape);
  launches: Launch[] = [];
  loop: Loop | null = null;
  place: Vec3 = [0, 0, 0];
  J: [number, number, number, number] = [1, 0, 0, 1];
  challenge: string | null = null;
  readonly passed = new Set<string>();
  stepIndex = 0;
  rays: Ray[] = [];
  me: Me | null = null;
  trail: number[] = [];
  /** Counts every change except the passing of time. */
  revision = 0;
  /** Counts changes of the ground itself. */
  ground = 0;
  private born: number[] = [];
  private loopBorn = 0;
  private route: { points: Vec3[]; arrows: Vec3[]; length: number } | null = null;
  /** The paths were redrawn with large steps while something is dragged; `settle` draws them properly. */
  private rough = false;
  private sums = new Map<string, { of: string; value: number | null }>();

  constructor(readonly region: Region, private readonly events: { passed(id: string): void } = { passed: () => {} }) {
    this.loadPreset('hill');
  }

  get bare(): Surface {
    return BARE[this.shapeId]!;
  }

  get hills(): readonly Hill[] {
    return this.surface.hills;
  }

  // ------------------------------------------------------------------ the ground
  /** Null if these hills fit the shape: no dent through its middle, no hill into its own neighbour. */
  private misfit(hills: readonly Hill[]): string | null {
    if (hills.length > MAX_HILLS) return `${MAX_HILLS} hills are the limit.`;
    const s = new Surface(this.bare.shape, hills);
    const spots = [...hills.map((h) => h.at), ...this.lattice()];
    const { shape } = s;
    for (const b of spots) {
      const f = s.height(b);
      const N = s.normal(b);
      let tight = 1;
      if (shape.kind === 'sphere') tight = 1 + f / shape.R;
      else if (shape.kind === 'torus') {
        const rho = Math.hypot(b[0], b[2]);
        tight = Math.min(1 + f / shape.r, 1 + (f * (N[0] * b[0] + N[2] * b[2])) / (rho * rho));
      }
      if (tight < 0.25) return f < 0 ? 'A dent this deep would break through the shape.' : 'A hill this high would touch the other side of the hole.';
      if (Math.abs(f - this.bare.height(b)) > 1.8) return 'The hills on top of each other are too high.';
    }
    return null;
  }

  private lattice(): Vec3[] {
    const s = this.bare.shape;
    const out: Vec3[] = [];
    if (s.kind === 'plane' || s.kind === 'saddle') return out;
    for (let i = 0; i < 24; i++) for (let k = 0; k < 13; k++) out.push(this.bare.fromCoords((i * Math.PI) / 12, s.kind === 'sphere' ? ((k - 6) * Math.PI) / 13 : (k * 2 * Math.PI) / 13));
    return out;
  }

  private setHills(hills: readonly Hill[], live = false): ActionResult {
    const why = this.misfit(hills);
    if (why) return no(why);
    this.surface = new Surface(this.bare.shape, hills);
    this.ground++;
    this.retrace(live);
    this.reroute();
    if (this.challenge === 'quarter') this.loopBorn = this.stepIndex; // on new ground the arrow has to go round again
    this.stand();
    this.revision++;
    return OK;
  }

  addHill(at: Vec3, height: number, width: number): ActionResult {
    if (this.fixed()) return no('The ground has to stay as it is in this challenge.');
    const h = tidyHill({ at, height, width }, this.bare);
    return h ? this.setHills([...this.hills, h]) : no('A hill has to stand on the surface.');
  }

  /** `live`: while something is dragged, the paths follow with large steps; call `settle` at the end. */
  setHill(i: number, change: Partial<Hill>, live = false): ActionResult {
    const old = this.hills[i];
    if (!old) return no('There is no hill.');
    if (this.fixed()) return no('The ground has to stay as it is in this challenge.');
    const h = tidyHill({ ...old, ...change }, this.bare);
    return h ? this.setHills(this.hills.map((x, k) => (k === i ? h : x)), live) : no('A hill has to stand on the surface.');
  }

  removeHill(i: number): ActionResult {
    if (!this.hills[i]) return no('There is no hill.');
    if (this.fixed()) return no('The ground has to stay as it is in this challenge.');
    return this.setHills(this.hills.filter((_, k) => k !== i));
  }

  private fixed(): boolean {
    return this.challenge === 'flag';
  }

  /** The hill whose top is nearest to a base point, within its width. */
  hillAt(b: Vec3): number | null {
    let best: number | null = null;
    let d = 0.6;
    this.hills.forEach((h, i) => {
      const x = distance(h.at, b) / h.width;
      if (x < d) [best, d] = [i, x];
    });
    return best;
  }

  /** Another base shape: bare, with nothing on it. */
  setShape(id: string): ActionResult {
    if (!entry(SHAPES, id)) return no('This shape does not exist.');
    if (id === this.shapeId) return OK; // chosen once more: what stands on it stays
    if (this.challenge) return no('The shape has to stay as it is in this challenge.');
    const flat = id === 'plane' || id === 'saddle';
    this.setUp({ shape: id, hills: [], launches: [], loop: null, place: BARE[id]!.fromCoords(flat ? 0 : -1.2, flat ? 0 : 0.5), J: [1, 0, 0, 1] });
    return OK;
  }

  // ------------------------------------------------------------------ straightest paths
  private startRays(i: number): Ray[] {
    const l = this.launches[i]!;
    const out: Ray[] = [];
    for (let k = 0; k < l.count; k++) {
      // side by side on the bare base: along the shortest curve across the direction
      const off = (k - (l.count - 1) / 2) * l.gap;
      const { b, dir } = beside(this.bare, l.at, l.dir, off);
      if (!this.surface.inside(b)) continue;
      const j = this.surface.jet(b);
      const v = unit(this.surface.push(j, dir))!;
      const start: Walker = { b, v, a: [...v] };
      const ray: Ray = { launch: i, start, now: { b: [...b], v: [...v], a: [...v] }, steps: 0, ended: false, marks: [] };
      mark(ray, j);
      out.push(ray);
    }
    return out;
  }

  /** One step of a ray, or its end. `dt` larger than a step only for the rough picture while dragging. */
  private advance(r: Ray, dt = SURFACE_DT): void {
    const w: Walker = { b: r.now.b, v: r.now.v, a: r.now.a };
    if (this.rough) walk(this.surface, w, dt);
    else stride(this.surface, w, dt);
    if (!this.surface.inside(w.b)) {
      r.ended = true;
      return;
    }
    r.now = w;
    r.steps++;
    if (r.steps % PATH_EVERY === 0) mark(r, this.surface.jet(w.b));
    if (r.steps >= LONGEST) r.ended = true;
  }

  private age(r: Ray): number {
    return this.stepIndex - this.born[r.launch]!;
  }

  /** All paths again from their starts, as far as they are now. */
  private retrace(live: boolean): void {
    this.rough = live;
    this.rays = this.launches.flatMap((_, i) => this.startRays(i));
    const most = ROUGH_STEPS / Math.max(1, this.rays.length);
    for (const r of this.rays) {
      const age = Math.min(LONGEST, this.age(r));
      if (!live) while (!r.ended && r.steps < age) this.advance(r);
      else for (let k = 0; k < Math.min(most, age / PATH_EVERY) && !r.ended; k++) {
        r.steps += PATH_EVERY - 1; // one large step stands for the steps up to the next mark
        this.advance(r, PATH_EVERY * SURFACE_DT);
      }
    }
  }

  /** While something is dragged: the paths are drawn with large steps, and very long ones only in part. */
  get sculpting(): boolean {
    return this.rough;
  }

  /** The end of a drag: paths with the proper step. */
  settle(): void {
    if (!this.rough) return;
    this.retrace(false);
    this.revision++;
  }

  /** k steps from the start: from the last mark before it. */
  private back(r: Ray, k: number): void {
    const m = Math.floor(k / PATH_EVERY);
    r.marks.length = MARK * (m + 1);
    const at = (o: number): Vec3 => [r.marks[MARK * m + o]!, r.marks[MARK * m + o + 1]!, r.marks[MARK * m + o + 2]!];
    r.now = { b: at(0), v: at(3), a: at(6) };
    r.steps = m * PATH_EVERY;
    r.ended = false;
    while (r.steps < k) this.advance(r);
  }

  /** Something new sets out: alone on the ground, it starts the clock at 0. */
  private begin(alone: boolean): number {
    if (alone) this.stepIndex = 0;
    return this.stepIndex;
  }

  addLaunch(at: Vec3, dir: Vec3, count = 1, gap = 0.12): ActionResult {
    const full = this.launches.length >= MAX_LAUNCHES || this.launches.reduce((s, l) => s + l.count, count) > MAX_RAYS;
    if (this.challenge === 'flag') return this.setLaunch(0, { dir });
    if (full) return no('No more paths fit in. Remove some first.');
    const l = tidyLaunch({ at, dir, count, gap }, this.bare);
    if (!l) return no('A path needs a start on the surface and a direction.');
    this.launches.push(l);
    this.born.push(this.begin(this.launches.length === 1 && !this.loop));
    this.rays.push(...this.startRays(this.launches.length - 1));
    this.revision++;
    return OK;
  }

  /** Change a launch; its paths begin anew. */
  setLaunch(i: number, change: Partial<Launch>): ActionResult {
    const old = this.launches[i];
    if (!old) return no('There is no path.');
    const l = tidyLaunch(this.challenge === 'flag' ? { ...old, dir: change.dir ?? old.dir } : { ...old, ...change }, this.bare);
    if (!l) return no('A path needs a start on the surface and a direction.');
    if (this.launches.reduce((s, x, k) => s + (k === i ? l.count : x.count), 0) > MAX_RAYS) return no('No more paths fit in. Remove some first.');
    this.launches[i] = l;
    this.born[i] = this.begin(this.launches.length === 1 && !this.loop);
    this.rays = [...this.rays.filter((r) => r.launch !== i), ...this.startRays(i)];
    this.revision++;
    return OK;
  }

  removeLaunch(i: number): ActionResult {
    if (!this.launches[i]) return no('There is no path.');
    if (this.challenge === 'flag') return no('This path belongs to the challenge.');
    this.launches.splice(i, 1);
    this.born.splice(i, 1);
    this.rays = this.rays.filter((r) => r.launch !== i);
    for (const r of this.rays) if (r.launch > i) r.launch--;
    this.revision++;
    return OK;
  }

  /** Angle of a direction at a place from the u direction towards the v direction, degrees. */
  angleOf(l: Launch): number {
    const [e, f] = frameAt(this.bare, l.at);
    return (Math.atan2(dot(l.dir, f), dot(l.dir, e)) * 180) / Math.PI;
  }

  directionAt(at: Vec3, degrees: number): Vec3 {
    return towards(this.bare, at, degrees);
  }

  // ------------------------------------------------------------------ carrying an arrow round a loop
  setLoop(l: Loop | null): ActionResult {
    if (!l) this.loop = null;
    else {
      const tidy = tidyLoop(l, this.bare);
      if (!tidy) return no('A loop has to stay on the surface.');
      this.loop = tidy;
    }
    this.loopBorn = this.begin(this.loop !== null && this.launches.length === 0);
    this.reroute();
    this.revision++;
    return OK;
  }

  private reroute(): void {
    this.route = null;
    if (!this.loop) return;
    const points = loopPoints(this.loop, this.bare);
    const j = this.surface.jet(points[0]!);
    // it starts out along the loop
    const along = unit(this.surface.push(j, this.surface.between(points[0]!, points[1]!, 0).db))!;
    const arrows = carry(this.surface, points, along);
    let length = 0;
    for (let i = 0; i + 1 < points.length; i++) length += distance(this.surface.point(points[i]!), this.surface.point(points[i + 1]!));
    this.route = { points, arrows, length };
  }

  /** Base points of the loop (the last is the first again) and the arrow at each of them. */
  carried(): { points: readonly Vec3[]; arrows: readonly Vec3[] } | null {
    return this.route;
  }

  /** How far the arrow has come round, 0 … 1. */
  progress(): number {
    if (!this.route) return 0;
    return clamp(((this.stepIndex - this.loopBorn) * SURFACE_DT) / this.route.length, 0, 1);
  }

  /** The angle by which the arrow comes back turned, in (−π, π]. */
  turned(): number | null {
    const r = this.route;
    return r && angleFrom(this.surface.jet(r.points[0]!), r.arrows[0]!, r.arrows.at(-1)!);
  }

  /** ∬K dA inside the loop; null without a loop or if it goes round a hole. */
  enclosed(): number | null {
    return this.sum('loop', `${this.ground} ${JSON.stringify(this.loop)}`, () => (this.route ? enclosedCurvature(this.surface, this.route.points.slice(0, -1)) : null));
  }

  /** ∬K dA over all of a closed shape; null for one with an edge. */
  total(): number | null {
    return this.surface.shape.kind === 'plane' || this.surface.shape.kind === 'saddle' ? null : this.sum('all', `${this.ground} ${this.shapeId}`, () => this.surface.totalCurvature());
  }

  /** These sums take up to 200 ms with many narrow hills, so they are kept until something changes. */
  private sum(id: string, of: string, f: () => number | null): number | null {
    const old = this.sums.get(id);
    if (old?.of === of) return old.value;
    const value = f();
    this.sums.set(id, { of, value });
    return value;
  }

  // ------------------------------------------------------------------ time
  time(): number {
    return this.stepIndex * SURFACE_DT;
  }

  /** Whether a step forwards would change anything: a path is still on its way, or the arrow round its loop. */
  private moving(): boolean {
    return this.rays.some((r) => !r.ended) || (this.route !== null && this.progress() < 1);
  }

  /** The clock runs from 0 until nothing moves any more, so that after a long wait a step back is seen at once. */
  step(direction: 1 | -1): void {
    if (direction === 1 ? !this.moving() : this.stepIndex <= 0) return;
    this.stepIndex += direction;
    if (direction === -1) {
      // what was sent later than now waits at its start, and goes with the next step forwards
      this.born = this.born.map((b) => Math.min(b, this.stepIndex));
      this.loopBorn = Math.min(this.loopBorn, this.stepIndex);
    }
    if (this.rough) return; // the next drag or `settle` draws the paths up to now
    for (const r of this.rays) {
      const age = this.age(r);
      if (direction === 1) {
        if (!r.ended && r.steps < age) this.advance(r);
      } else {
        if (r.steps > age && r.steps > 0) this.back(r, Math.max(0, age));
        if (r.steps >= age && r.steps < LONGEST) r.ended = false; // it only finds the edge with the next step
      }
    }
    this.judge();
  }

  /** All paths and the arrow start again. */
  reset(): void {
    this.stepIndex = 0;
    this.born = this.launches.map(() => 0);
    this.loopBorn = 0;
    this.retrace(false);
    this.revision++;
  }

  /** Largest error of the paths: |v| is 1 and the carried arrow points along the path, both in theory. */
  pathError(): number {
    let worst = 0;
    for (const r of this.rays) {
      const { v, a } = r.now;
      worst = Math.max(worst, Math.abs(norm(v) - 1), norm(sub(a!, v)));
    }
    return worst;
  }

  /** Longest distance run so far. */
  pathLength(): number {
    return SURFACE_DT * Math.max(0, ...this.rays.map((r) => r.steps));
  }

  // ------------------------------------------------------------------ coordinates at one place
  setPlace(b: Vec3): ActionResult {
    const on = isVec(b) ? tidyPlace(b, this.bare) : null;
    if (!on) return no('That is beyond the edge.');
    this.place = on;
    this.revision++;
    return OK;
  }

  jet(): Jet {
    return this.surface.jet(this.place);
  }

  /** Metric, Christoffel symbols and curvature at the place, in the player's coordinates. */
  metric(): Metric {
    return changeCoords(this.surface.metric(...this.bare.coords(this.place)), this.J);
  }

  /** ∂X/∂u and ∂X/∂v at the place, in space. */
  private natural(j: Jet): [Vec3, Vec3] {
    const [u, v] = this.bare.tangents(...this.bare.coords(this.place));
    return [this.surface.push(j, u), this.surface.push(j, v)];
  }

  /** One step of the player's coordinates u′ and v′, as vectors on the surface. */
  myAxes(): [Vec3, Vec3] {
    const [U, V] = this.natural(this.jet());
    const [a, b, c, d] = this.J;
    return [addScaled(scale(U, a), V, c), addScaled(scale(U, b), V, d)];
  }

  /** Make coordinate i (0 or 1) step along the tangent vector w. */
  setAxis(i: number, w: Vec3): ActionResult {
    const next = this.myAxes();
    next[i] = w;
    return this.fromAxes(next);
  }

  private fromAxes([p, q]: [Vec3, Vec3]): ActionResult {
    const [U, V] = this.natural(this.jet());
    const col = (w: Vec3): [number, number] => {
      // w = x·U + y·V in the tangent plane
      const [E, F, G] = [dot(U, U), dot(U, V), dot(V, V)];
      const [m, n] = [dot(w, U), dot(w, V)];
      const det = E * G - F * F;
      return [(G * m - F * n) / det, (E * n - F * m) / det];
    };
    const [a, c] = col(p);
    const [b, d] = col(q);
    const area = norm(cross(p, q));
    if (![a, b, c, d].every(Number.isFinite) || Math.min(norm(p), norm(q)) < 0.05 || area < 0.1 * norm(p) * norm(q)) return no('The two axes need a length and different directions.');
    this.J = [a, b, c, d];
    this.revision++;
    return OK;
  }

  setJ(J: [number, number, number, number]): void {
    if (!goodJ(J)) return;
    this.J = [...J];
    this.revision++;
  }

  /** Axes of length 1 at right angles along the directions of strongest and weakest bending: there g is 1 at the place. */
  mainAxes(): void {
    const j = this.jet();
    const e = unit(j.X1)!;
    const f = cross(j.n, e);
    const bendOf = (p: Vec3, q: Vec3): number => {
      const [p1, p2] = components(j, p);
      const [q1, q2] = components(j, q);
      return j.h[0] * p1 * q1 + j.h[1] * (p1 * q2 + p2 * q1) + j.h[2] * p2 * q2;
    };
    const angle = 0.5 * Math.atan2(2 * bendOf(e, f), bendOf(e, e) - bendOf(f, f));
    this.fromAxes([turn(j, e, angle), turn(j, f, angle)]);
  }

  /** An arrow at the place that does not care about coordinates: in space, and its components in the player's. */
  arrow(): { w: Vec3; components: [number, number]; length: number } {
    const j = this.jet();
    const w = scale(turn(j, unit(j.X1)!, 0.6), 0.6);
    const [p, q] = this.myAxes();
    const g = this.metric().g;
    const det = g[0] * g[2] - g[1] * g[1];
    const [m, n] = [dot(w, p), dot(w, q)];
    const c: [number, number] = [(g[2] * m - g[1] * n) / det, (g[0] * n - g[1] * m) / det];
    // its length once more, from components and metric alone
    return { w, components: c, length: Math.sqrt(g[0] * c[0] ** 2 + 2 * g[1] * c[0] * c[1] + g[2] * c[1] ** 2) };
  }

  // ------------------------------------------------------------------ on foot
  /** Stand at a base point (without one: at the place of the coordinates), looking along u. */
  enter(b: Vec3 = this.place, look?: Vec3): ActionResult {
    const at = isVec(b) ? this.bare.onBase(b) : null;
    if (!at || !this.bare.inside(at)) return no('That is beyond the edge.');
    const j = this.surface.jet(at);
    const round = this.bare.shape.kind === 'sphere' || this.bare.shape.kind === 'torus';
    this.me = { b: at, look: (look && isVec(look) && unit(this.surface.push(j, this.surface.pull(j, look)))) || unit(j.X1)!, pitch: round ? -0.3 : -0.12 }; // on a round one the ground falls away
    this.trail = [...at];
    this.revision++;
    return OK;
  }

  leave(): void {
    this.me = null;
    this.revision++;
  }

  lookBy(yaw: number, pitch: number): void {
    if (!this.me || !isNumber(yaw) || !isNumber(pitch)) return;
    const j = this.surface.jet(this.me.b);
    this.me = { b: this.me.b, look: unit(turn(j, this.me.look, yaw))!, pitch: clamp(this.me.pitch + pitch, -1.45, 1.45) };
    this.revision++;
  }

  /** Walk for some seconds: straight ahead and sideways are straightest paths, and the look is carried along. False at the edge. */
  go(ahead: number, side: number, seconds: number): boolean {
    const { me } = this;
    const l = Math.hypot(ahead, side);
    if (!me || !(l > 0) || !Number.isFinite(l) || !(seconds > 0)) return true;
    seconds = Math.min(seconds, MAX_WALK);
    const j = this.surface.jet(me.b);
    const right = cross(me.look, j.n);
    const v = scale(addScaled(scale(me.look, ahead), right, side), WALK_SPEED / l);
    const n = Math.ceil((seconds * WALK_SPEED) / STEP_ON_FOOT);
    const w: Walker = { b: me.b, v, a: me.look };
    let free = true;
    for (let i = 0; i < n && free; i++) {
      const before = { ...w };
      stride(this.surface, w, seconds / n);
      free = this.surface.inside(w.b);
      if (!free) Object.assign(w, before);
    }
    this.stand(w.b, w.a!);
    const last = this.trail.slice(-3) as Vec3;
    if (last.length < 3 || distance(last, w.b) > 0.03) this.trail.push(...w.b);
    if (this.trail.length > 3 * MAX_TRAIL) this.trail.splice(0, this.trail.length - 3 * MAX_TRAIL);
    this.revision++;
    return free;
  }

  /** Keep the look on the ground, also after the ground has changed. */
  private stand(b?: Vec3, look?: Vec3): void {
    if (!this.me) return;
    const at = b ?? this.me.b;
    const j = this.surface.jet(at);
    this.me = { b: at, look: unit(this.surface.push(j, this.surface.pull(j, look ?? this.me.look))) ?? unit(j.X1)!, pitch: this.me.pitch };
  }

  // ------------------------------------------------------------------ queries for a host
  /** The ground closest to a point of the world: place, normal and curvature there, in world units. */
  groundAtWorld(p: Vec3): { point: Vec3; normal: Vec3; K: number } | null {
    const b = this.surface.onBase(toLocal(this.region, p));
    if (!this.surface.inside(b)) return null;
    const j = this.surface.jet(b);
    return { point: toWorld(this.region, j.X), normal: j.n, K: j.K / this.region.worldPerUnit ** 2 };
  }

  // ------------------------------------------------------------------ setups and challenges
  loadPreset(id: string): boolean {
    const p = entry(SURFACE_PRESETS, id);
    if (!p) return false;
    this.challenge = null;
    this.setUp(p);
    return true;
  }

  private setUp(p: SurfaceExperiment): void {
    this.shapeId = p.shape;
    this.surface = new Surface(SHAPES[p.shape]!.shape, p.hills);
    this.ground++;
    this.launches = structuredClone(p.launches);
    this.loop = structuredClone(p.loop);
    this.place = [...p.place];
    this.J = [...p.J];
    this.me = null;
    this.trail = [];
    this.reset();
    this.reroute();
  }

  startChallenge(id: string | null): boolean {
    if (id === null) {
      this.challenge = null;
      this.revision++;
      return true;
    }
    const c = entry(SURFACE_CHALLENGES, id);
    if (!c) return false;
    this.setUp(c);
    this.challenge = id;
    return true;
  }

  /** Base point of the flag. */
  flag(): Vec3 | null {
    return (this.challenge && SURFACE_CHALLENGES[this.challenge]?.flag) || null;
  }

  /** Shortest distance between the path, as far as it is, and the flag. */
  private missedBy(): number {
    const f = this.flag();
    if (!f) return Infinity;
    const X = this.surface.point(f);
    let d = Infinity;
    for (const r of this.rays) {
      for (let i = 9; i < r.marks.length; i += MARK) d = Math.min(d, Math.hypot(r.marks[i]! - X[0], r.marks[i + 1]! - X[1], r.marks[i + 2]! - X[2]));
    }
    return d;
  }

  status(): { met: boolean; text: string } {
    if (this.challenge === 'quarter') {
      const a = this.turned();
      if (a === null) return { met: false, text: 'Draw a loop' };
      const deg = Math.abs((a * 180) / Math.PI);
      const text = `The arrow comes back turned by ${deg.toFixed(1)}°`;
      if (Math.abs(deg - 90) > QUARTER_OFF) return { met: false, text: this.progress() < 1 ? 'The arrow is on its way' : text };
      return { met: this.progress() >= 1, text: this.progress() < 1 ? 'The arrow is on its way' : text };
    }
    if (this.challenge === 'flag') {
      const d = this.missedBy();
      const met = d <= FLAG_NEAR;
      // rounded up while it is too much, so that it never reads as enough
      const cm = met ? Math.round(100 * d) : Math.ceil(100 * d);
      return { met, text: `This path passes the flag at ${(cm / 100).toFixed(2)} m, at most ${FLAG_NEAR} m are needed` };
    }
    return { met: false, text: '' };
  }

  private judge(): void {
    const id = this.challenge;
    if (!id || this.passed.has(id) || !this.status().met) return;
    this.passed.add(id);
    this.events.passed(id);
  }

  // ------------------------------------------------------------------ persistence
  serialize(): SurfaceSetup {
    const { shapeId, hills, launches, loop, place, J, challenge } = this;
    return structuredClone({ v: 1 as const, shape: shapeId, hills: hills.map((h) => ({ at: h.at, height: h.height, width: h.width })), launches, loop, place, J, challenge });
  }

  /** Load a setup; what has not changed goes on as it is. Refuses anything that is not one and changes nothing then. */
  deserialize(state: unknown): ActionResult {
    const s = state as Partial<SurfaceSetup> | null;
    const bad = no('This save is not a curved surface.');
    if (!s || typeof s !== 'object' || s.v !== 1 || typeof s.shape !== 'string' || !entry(SHAPES, s.shape) || !Array.isArray(s.hills) || !Array.isArray(s.launches)) return bad;
    const bare = BARE[s.shape]!;
    const hills = s.hills.map((h) => tidyHill(h, bare));
    const launches = s.launches.map((l) => tidyLaunch(l, bare));
    const loop = s.loop ? tidyLoop(s.loop, bare) : null;
    if (hills.includes(null) || launches.includes(null) || (s.loop && !loop) || launches.length > MAX_LAUNCHES || launches.reduce((n, l) => n + l!.count, 0) > MAX_RAYS) return bad;
    const place = isVec(s.place) ? tidyPlace(s.place, bare) : null;
    if (!place || !goodJ(s.J)) return bad;
    const before = this.shapeId;
    this.shapeId = s.shape;
    if (this.misfit(hills as Hill[])) {
      this.shapeId = before;
      return bad;
    }
    const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
    const next: SurfaceExperiment = { shape: s.shape, hills: hills as Hill[], launches: launches as Launch[], loop, place, J: [...s.J] };
    const challenge = belongs(next, s.challenge) ? s.challenge! : null;
    if (s.shape !== before || challenge !== this.challenge) this.setUp(next);
    else {
      const now = this.serialize();
      const moved = !same(next.hills, now.hills);
      if (moved) {
        this.surface = new Surface(bare.shape, next.hills);
        this.ground++;
      }
      // a launch that is the same keeps its age
      this.born = next.launches.map((l) => {
        const i = now.launches.findIndex((x) => same(x, l));
        return i < 0 ? this.stepIndex : this.born[i]!;
      });
      if (moved || !same(next.launches, now.launches)) {
        this.launches = next.launches;
        this.retrace(false);
      }
      if (!same(next.loop, now.loop)) {
        this.loop = next.loop;
        this.loopBorn = this.stepIndex;
      }
      this.place = next.place;
      this.J = next.J;
      this.reroute();
      this.stand();
    }
    this.challenge = challenge;
    this.revision++;
    return OK;
  }

  running(): SurfaceRun {
    this.settle();
    const { stepIndex, born, loopBorn, me, trail } = this;
    return { ...structuredClone({ stepIndex, born, loopBorn, me }), trail: Float64Array.from(trail) };
  }

  resume(run: unknown): boolean {
    const r = run as Partial<SurfaceRun> | null;
    if (!r || typeof r !== 'object' || !Number.isSafeInteger(r.stepIndex) || r.stepIndex! < 0 || !Number.isSafeInteger(r.loopBorn)) return false;
    if (!Array.isArray(r.born) || r.born.length !== this.launches.length || !r.born.every(Number.isSafeInteger)) return false;
    if (!(r.trail instanceof Float64Array) || r.trail.length % 3 !== 0 || r.trail.length > 3 * MAX_TRAIL || !r.trail.every(Number.isFinite)) return false;
    const me = r.me ?? null;
    if (me && (!isVec(me.b) || !isVec(me.look) || !isNumber(me.pitch) || Math.abs(norm(me.look) - 1) > 1e-6 || distance(this.bare.onBase(me.b), me.b) > 1e-6 || !this.bare.inside(me.b))) return false;
    this.stepIndex = r.stepIndex!;
    this.born = [...r.born];
    this.loopBorn = r.loopBorn!;
    this.me = structuredClone(me);
    this.trail = [...r.trail];
    this.retrace(false);
    this.revision++;
    return true;
  }
}

function mark(r: Ray, j: Jet): void {
  const { b, v, a } = r.now;
  r.marks.push(...b, ...v, ...a!, ...j.X, ...j.n);
}

/** The point at a distance to the left of a direction on the bare base, and the direction there (parallel on the base). */
function beside(s: Surface, at: Vec3, dir: Vec3, off: number): { b: Vec3; dir: Vec3 } {
  if (off === 0) return { b: [...at], dir: [...dir] };
  const left = cross(s.normal(at), dir);
  const w: Walker = { b: at, v: left, a: dir };
  const flat = s.shape.kind === 'saddle' ? BARE.plane! : s;
  const n = Math.ceil(Math.abs(off) / 0.05);
  for (let i = 0; i < n; i++) walk(flat, w, off / n);
  return { b: w.b, dir: unit(w.a!)! };
}

/** Base points of a loop, evenly spaced, the first once more at the end. */
function loopPoints(l: Loop, s: Surface): Vec3[] {
  if (l.kind === 'drawn') {
    const out: Vec3[] = [];
    l.points.forEach((p, i) => {
      const q = l.points[(i + 1) % l.points.length]!;
      const n = Math.max(1, Math.ceil(norm(s.between(p, q, 0).db) / LOOP_STEP));
      for (let k = 0; k < n; k++) out.push(s.between(p, q, k / n).b);
    });
    return [...out, out[0]!];
  }
  const n = clamp(Math.ceil((2 * Math.PI * l.radius) / LOOP_STEP), 48, 400);
  const [u, v] = s.coords(l.at);
  const { shape } = s;
  const N = s.normal(l.at);
  const e = shape.kind === 'sphere' ? unit(cross([0, 1, 0.001], N))! : null;
  const out = Array.from({ length: n }, (_, i): Vec3 => {
    const [c, d] = [l.radius * Math.cos((2 * Math.PI * i) / n), l.radius * Math.sin((2 * Math.PI * i) / n)];
    if (shape.kind === 'sphere') {
      const f = cross(N, e!);
      const x = l.radius / shape.R;
      const side = addScaled(scale(e!, c / l.radius), f, d / l.radius);
      return scale(addScaled(scale(N, Math.cos(x)), side, Math.sin(x)), shape.R);
    }
    if (shape.kind === 'torus') return s.fromCoords(u + c / (shape.R + shape.r * Math.cos(v)), v + d / shape.r);
    return s.fromCoords(u + c, v + d);
  });
  return [...out, out[0]!];
}

const near = (s: Surface, p: unknown): p is Vec3 => isVec(p) && s.inside(p) && distance(s.onBase(p), p) < 1e-6;

function tidyHill(h: Partial<Hill> | null, s: Surface): Hill | null {
  if (!h || !isVec(h.at) || !isNumber(h.height) || !isNumber(h.width)) return null;
  const at = s.onBase(h.at);
  if (!s.inside(at)) return null;
  const width = clamp(h.width, MIN_WIDTH, MAX_WIDTH);
  const most = Math.min(MAX_HEIGHT, MAX_STEEP * width);
  return { at: distance(at, h.at) < 1e-12 ? [...h.at] : at, height: clamp(h.height, -most, most), width };
}

function tidyLaunch(l: Partial<Launch> | null, s: Surface): Launch | null {
  if (!l || !isVec(l.at) || !isVec(l.dir) || !isCount(l.count) || !isNumber(l.gap)) return null;
  const at = near(s, l.at) ? l.at : s.onBase(l.at);
  if (!s.inside(at)) return null;
  const N = s.normal(at);
  const off = dot(l.dir, N);
  const dir = unit(Math.abs(off) < 1e-12 ? l.dir : addScaled(l.dir, N, -off));
  return dir && { at: [...at], dir, count: clamp(l.count, 1, MAX_ROW), gap: clamp(l.gap, 0.02, 0.4) };
}

/** Where the coordinates are read: on the base, inside, and not at a pole. */
function tidyPlace(p: Vec3, s: Surface): Vec3 | null {
  const at = s.onBase(p);
  if (!s.inside(at)) return null;
  if (s.shape.kind === 'sphere') {
    const [u, v] = s.coords(at);
    const most = Math.PI / 2 - FROM_POLE;
    if (Math.abs(v) > most + 1e-9) return s.fromCoords(u, Math.sign(v) * most);
  }
  return distance(at, p) < 1e-12 ? [...p] : at;
}

const goodJ = (J: unknown): J is [number, number, number, number] => Array.isArray(J) && J.length === 4 && J.every(isNumber) && Math.abs(J[0] * J[3] - J[1] * J[2]) > 1e-6;

/** The setup still is that of the challenge in everything that is not the player's to change. */
function belongs(s: SurfaceExperiment, id: unknown): boolean {
  const c = entry(SURFACE_CHALLENGES, id);
  if (!c || c.shape !== s.shape) return false;
  if (!c.flag) return true;
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const fixed = (l: Launch): unknown => [l.at, l.count, l.gap];
  return same(s.hills, c.hills) && s.launches.length === 1 && same(fixed(s.launches[0]!), fixed(c.launches[0]!));
}

function tidyLoop(l: Loop, s: Surface): Loop | null {
  if (l.kind === 'drawn') {
    if (!Array.isArray(l.points) || l.points.length > 600 || !l.points.every((p) => near(s, p))) return null;
    // the arrow needs a way to go between any two points
    const points = l.points.filter((p, i) => distance(p, l.points[(i + l.points.length - 1) % l.points.length]!) > 1e-6);
    return points.length < 3 ? null : { kind: 'drawn', points: points.map((p) => [...p]) };
  }
  if (l.kind !== 'circle' || !isVec(l.at) || !isNumber(l.radius)) return null;
  const at = near(s, l.at) ? l.at : s.onBase(l.at);
  if (!s.inside(at)) return null;
  const { shape } = s;
  // room up to the edge, or up to where the circle would meet itself
  const room = shape.kind === 'sphere' ? 0.95 * Math.PI * shape.R : shape.kind === 'torus' ? 0.95 * Math.PI * shape.r : shape.half - Math.max(Math.abs(at[0]), Math.abs(at[2]));
  const radius = Math.min(clamp(l.radius, 0.1, shape.kind === 'sphere' ? 0.95 * Math.PI * shape.R : MAX_RADIUS), room);
  return radius >= 0.05 ? { kind: 'circle', at: [...at], radius } : null;
}

