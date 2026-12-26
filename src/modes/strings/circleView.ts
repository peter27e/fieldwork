/**
 * A string on a hidden circle and on its partner, as one group placed by the sim's region. Two tubes, both to the same scale: round them goes the hidden direction. Upwards the picture shows the mass, not a length:
 * between the tubes lies a rung for every mass there is, and each string floats at the height of its own. In each tube stands a column of light, made of the parts of this mass.
 */
import * as THREE from 'three/webgpu';
import type { Wound } from '../../physics/strings/circle';
import { Dots } from '../../render/dots';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { localRay, placeRoot } from '../../render/regionRoot';
import { Dust, Sky } from '../../render/sky';
import { starTexture } from './ball';
import { MASSLESS_COLOR, PLAIN_COLOR, PUSH_COLOR, STATE_COLOR, WINDING_COLOR } from './colors';
import { neat } from './ladderPanel';
import { TOP } from './sim/circleModel';
import type { CircleSim, Parts, Which } from './sim/circleSim';
import { Thread } from './thread';
import { GlassTube } from './tube';

export interface CircleDisplay {
  rungs: boolean;
  parts: boolean;
  /** The rung under the pointer. */
  hover: number | null;
}

/** Radius of the larger tube, distance of both from the middle, height of one unit of α′·M². */
const WIDE = 1.3;
const APART = 2.45;
const RISE = 0.42;
const LOWEST = -4;
/** The tubes go on beyond the ladder, this much of α′·M² to each side. */
const BEYOND = 2;
/** Swings along the tube are drawn this large, for one √α′. */
const SWING = 0.15;
/** Turns that lie on each other are drawn this far apart. */
const LOOSE = 0.05;
const POINTS = 420;
/** A string that is not wound shows by a trail which way it runs: so many pieces, each of so many steps. */
const TRAIL = 48;
const TRAIL_STEPS = 12;
/** Brightness of the columns: they stay behind the strings. */
const COLUMN = 0.55;
const TAU = 2 * Math.PI;

export const heightOf = (mass2: number): number => RISE * (Math.min(mass2, TOP + 1) - (TOP + LOWEST) / 2);
const middleOf = (side: Which): number => (side === 0 ? -APART : APART);

const [MOMENTUM, WINDING, VIBRATION] = [PUSH_COLOR, WINDING_COLOR, PLAIN_COLOR].map((c) => new THREE.Color(c)) as [THREE.Color, THREE.Color, THREE.Color];

/** Momentum or winding, mixed as their energies are; without either the colour of vibrations. */
function colorOf(p: Pick<Parts, 'momentum' | 'winding'>, out = new THREE.Color()): THREE.Color {
  const both = p.momentum + p.winding;
  return both === 0 ? out.copy(VIBRATION) : out.copy(MOMENTUM).lerp(WINDING, p.winding / both);
}

export class CircleView {
  readonly root = new THREE.Group();
  readonly sky = new Sky(0.5, 0.5);
  readonly dust = new Dust(500, 64);
  private readonly labels: LabelLayer;
  private readonly star = starTexture();
  private readonly tubes: [GlassTube, GlassTube];
  private readonly thread = new Thread(6);
  private readonly trail = new FatLines({ width: 11, deep: true, glow: true });
  private readonly points = new Dots({ size: 2.6, attenuate: true, additive: true, vertexColors: true, map: this.star });
  private readonly ladder = new FatLines({ width: 1.1, additive: true });
  private readonly own = new FatLines({ width: 14, glow: true });
  private readonly core = new FatLines({ width: 1.6 });
  private readonly columns = new FatLines({ width: 4 });
  private readonly shine = new FatLines({ width: 24, glow: true, opacity: 0.6 });
  /** Radii of the tubes in the picture and height of the strings, on their way to where they belong. */
  private now: [number, number, number] | null = null;
  private clock = 0;
  private arrived = false;
  private width = 1;
  private height = 1;

  constructor(overlay: HTMLElement, region: CircleSim['region']) {
    this.labels = new LabelLayer(overlay);
    placeRoot(this.root, region);
    const from = heightOf(LOWEST) - BEYOND * RISE;
    const long = (TOP - LOWEST + 2 * BEYOND) * RISE;
    this.tubes = ([0, 1] as const).map((side) => {
      const t = new GlassTube(this.sky.table, (TOP - LOWEST + 2 * BEYOND) / 2);
      t.object.position.set(middleOf(side), from + long / 2, 0);
      t.object.scale.set(1, long, 1);
      t.object.renderOrder = 1;
      this.root.add(t.object);
      return t;
    }) as [GlassTube, GlassTube];
    const inOrder: [THREE.Object3D, number][] = [[this.ladder.object, 2], [this.shine.object, 3], [this.columns.object, 4], [this.own.object, 5], [this.core.object, 5], [this.trail.object, 5], [this.points.object, 8]];
    for (const [o, order] of inOrder) o.renderOrder = order;
    this.root.add(...inOrder.map(([o]) => o), ...this.thread.objects);
  }

  /** `part` of a step from now: the picture may lie between two steps. */
  sync(sim: CircleSim, d: CircleDisplay, part: number, camera: THREE.PerspectiveCamera): void {
    const scale = WIDE / Math.max(sim.radius(0), sim.radius(1));
    this.glide([scale * sim.radius(0), scale * sim.radius(1), heightOf(sim.mass2())]);
    const [a, b, y] = this.now!;
    for (const [t, r] of [[this.tubes[0], a], [this.tubes[1], b]] as const) t.object.scale.x = t.object.scale.z = r;

    this.strings(sim, part, y, camera);
    this.rungs(sim, d, y);
    this.parts(sim, d, y);
    this.names(sim, y);
    this.sky.sync(camera);
    this.dust.sync(camera.position);
  }

  private glide(to: [number, number, number]): void {
    const time = performance.now();
    const f = 1 - Math.exp(-14 * Math.min(0.05, (time - this.clock) / 1000));
    this.clock = time;
    this.now ??= to;
    this.now = this.now.map((x, k) => (Math.abs(to[k]! - x) < 1e-3 ? to[k]! : x + f * (to[k]! - x))) as [number, number, number];
    this.arrived = this.now.every((x, k) => x === to[k]);
  }

  /** Where a spot of a string is drawn. */
  private drawn(side: Which, y: number, loose: number, sigma: number, s: { along: number; angle: number }): [number, number, number] {
    const r = this.now![side] + 0.012;
    return [middleOf(side) + r * Math.sin(s.angle), y + SWING * s.along + loose * Math.cos(sigma), r * Math.cos(s.angle)];
  }

  private strings(sim: CircleSim, part: number, y: number, camera: THREE.PerspectiveCamera): void {
    const [pos, col, dots, tints, way, fading]: number[][] = [[], [], [], [], [], []];
    for (const side of [0, 1] as const) {
      const at = sim.string(side, part);
      const c = colorOf(sim.parts(side)).multiplyScalar(1.25);
      const turns = Math.abs(sim.state(side).w);
      const loose = LOOSE * Math.max(0, turns - 1);
      let before = this.drawn(side, y, loose, 0, at(0));
      for (let i = 1; i <= POINTS; i++) {
        const sigma = (i * TAU) / POINTS;
        const next = this.drawn(side, y, loose, sigma, at(sigma));
        pos.push(...before, ...next);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
        before = next;
      }
      if (turns > 0) continue;
      // it does not go round, so from here it is a point, or a short piece along the tube; where it has just been, it leaves a trail
      const middle = (back: number): [number, number, number] => this.drawn(side, y, 0, 0, { along: 0, angle: sim.string(side, part - back)(0).angle });
      dots.push(...middle(0));
      tints.push(c.r, c.g, c.b);
      if (sim.state(side).n === 0) continue;
      let [last, light] = [middle(0), 0.7];
      for (let i = 1; i <= TRAIL; i++) {
        const [next, less] = [middle(i * TRAIL_STEPS), 0.7 * (1 - i / TRAIL) ** 2];
        way.push(...last, ...next);
        fading.push(c.r * light, c.g * light, c.b * light, c.r * less, c.g * less, c.b * less);
        [last, light] = [next, less];
      }
    }
    const from = camera.position.length();
    this.thread.set(pos, col, from);
    this.trail.set(way, fading);
    this.trail.setDepth(from);
    this.points.set(dots, tints);
  }

  private rungs(sim: CircleSim, d: CircleDisplay, y: number): void {
    const [pos, col]: [number[], number[]] = [[], []];
    const [from, to] = this.walls();
    const own = sim.rung();
    const c = new THREE.Color();
    const R = sim.setup.rho;
    if (d.rungs) {
      sim.rungs().forEach((r, i) => {
        if (i === own && i !== d.hover) return;
        const light = i === d.hover ? 1.6 : 0.5;
        const h = heightOf(r.mass2);
        pos.push(from, h, 0, to, h, 0);
        // of several states with this mass, the mean; for the partner momentum and winding change places
        const sum = r.states.reduce((s, x) => ({ momentum: s.momentum + (x.n / R) ** 2, winding: s.winding + (x.w * R) ** 2 }), { momentum: 0, winding: 0 });
        for (const p of [sum, { momentum: sum.winding, winding: sum.momentum }]) {
          colorOf(p, c).multiplyScalar(light);
          col.push(c.r, c.g, c.b);
        }
      });
      // where a particle has no mass
      const z = new THREE.Color(MASSLESS_COLOR).multiplyScalar(0.8);
      const h = heightOf(0);
      const n = 24;
      for (let i = 0; i < n; i++) {
        const x = (k: number): number => from + ((to - from) * k) / n;
        pos.push(x(i + 0.2), h, 0, x(i + 0.8), h, 0);
        col.push(z.r, z.g, z.b, z.r, z.g, z.b);
      }
    }
    this.ladder.set(pos, col);
    const line = [from, y, 0, to, y, 0];
    const white = new THREE.Color(STATE_COLOR);
    const [p, q] = ([0, 1] as const).map((side) => colorOf(sim.parts(side)).lerp(white, 0.35)) as [THREE.Color, THREE.Color];
    this.core.set(line, [p.r, p.g, p.b, q.r, q.g, q.b]);
    this.own.set(line, [p.r, p.g, p.b, q.r, q.g, q.b].map((x) => 0.6 * x));
  }

  /** The rungs reach from wall to wall. */
  private walls(): [number, number] {
    return [-APART + this.now![0], APART - this.now![1]];
  }

  private parts(sim: CircleSim, d: CircleDisplay, y: number): void {
    const [pos, col]: [number[], number[]] = [[], []];
    if (d.parts) {
      const low = heightOf(LOWEST);
      for (const side of [0, 1] as const) {
        const p = sim.parts(side);
        const all = p.momentum + p.winding + p.vibration;
        const x = middleOf(side);
        let from = low;
        for (const [share, c] of [[p.vibration, VIBRATION], [p.momentum, MOMENTUM], [p.winding, WINDING]] as const) {
          if (share === 0) continue;
          const to = from + ((y - low) * share) / all;
          pos.push(x, from, 0, x, to, 0);
          for (let end = 0; end < 2; end++) col.push(COLUMN * c.r, COLUMN * c.g, COLUMN * c.b);
          from = to;
        }
      }
    }
    this.columns.set(pos, col);
    this.shine.set(pos, col);
  }

  private names(sim: CircleSim, y: number): void {
    const keep = new Set<string>();
    const label = (id: string, x: number, h: number, html: string, opts: { className?: string; offsetY?: number } = {}): void => {
      this.labels.set(id, this.root.localToWorld(new THREE.Vector3(x, h, 0)), html, opts);
      keep.add(id);
    };
    const count = (s: Wound): string => `momentum ${neat(s.n)} · winding ${neat(s.w)}`;
    const top = heightOf(TOP) + BEYOND * RISE;
    for (const side of [0, 1] as const) label(`side${side}`, middleOf(side), top, `<b>${side === 0 ? 'Circle' : 'Partner'}: R = ${neat(sim.radius(side))} √α′</b>${count(sim.state(side))}`, { className: 'particle side', offsetY: -6 });
    const mass2 = sim.mass2();
    label('own', 0, y, `α′M² = ${neat(mass2)}${mass2 > TOP ? ' ↑' : ''}`, { offsetY: -14, className: 'own' });
    for (let m = LOWEST; m <= TOP; m += 4) if (Math.abs(heightOf(m) - y) > 0.45) label(`m${m}`, 0, heightOf(m), m === 0 ? 'no mass' : neat(m), { className: 'faint' });
    this.labels.prune(keep);
  }

  /** The rung within `reach` CSS pixels of a ray (world). */
  rungAt(sim: CircleSim, camera: THREE.Camera, ray: THREE.Ray, reach: number): number | null {
    if (!this.now) return null;
    const px = (v: THREE.Vector3): [number, number] => {
      v.project(camera);
      return [((v.x + 1) / 2) * this.width, ((1 - v.y) / 2) * this.height];
    };
    const [x, y] = px(ray.at(1, new THREE.Vector3()));
    const [from, to] = this.walls();
    let best: number | null = null;
    let near = reach;
    sim.rungs().forEach((r, i) => {
      const h = heightOf(r.mass2);
      const [a, b] = [from, to].map((k) => px(this.root.localToWorld(new THREE.Vector3(k, h, 0)))) as [[number, number], [number, number]];
      const f = (x - a[0]) / (b[0] - a[0]);
      const off = Math.abs(y - (a[1] + f * (b[1] - a[1])));
      if (f >= 0 && f <= 1 && off < near) [best, near] = [i, off];
    });
    return best;
  }

  /** The tube a ray (world) hits first; a thin one is easier to hit than it looks. */
  tubeAt(ray: THREE.Ray): Which | null {
    if (!this.now) return null;
    const { origin: o, direction: d } = localRay(this.root, ray);
    let best: Which | null = null;
    let near = Infinity;
    for (const side of [0, 1] as const) {
      const r = Math.max(this.now[side], 0.16);
      const x = o.x - middleOf(side);
      const [a, b, c] = [d.x * d.x + d.z * d.z, x * d.x + o.z * d.z, x * x + o.z * o.z - r * r];
      const root = b * b - a * c;
      if (root < 0) continue;
      const t = (-b - Math.sqrt(root)) / a;
      if (t > 0 && t < near && Math.abs(o.y + t * d.y) < heightOf(TOP) + BEYOND * RISE) [best, near] = [side, t];
    }
    return best;
  }

  /** True once nothing in the picture is on its way any more. */
  get settled(): boolean {
    return this.arrived;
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
    for (const x of [this.sky, this.dust, ...this.tubes, this.thread, this.trail, this.points, this.ladder, this.own, this.core, this.columns, this.shine]) x.dispose();
    this.star.dispose();
  }
}
