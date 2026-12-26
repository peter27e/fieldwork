/**
 * Moving strings as one group placed by the sim's region (1 unit = 1 m), y up: the strings themselves, the surface they have swept, a star at every cusp, and what is about to act on them.
 * The ball of directions is part of the picture and not of the place, so it stays outside the group.
 */
import * as THREE from 'three/webgpu';
import { norm, type Vec3 } from '../../physics/core/vec3';
import { lengthOf, nextAt, periodOf, type Strand } from '../../physics/strings/strand';
import { SolidArrow } from '../../render/arrow';
import { sampleColormap } from '../../render/colormapTexture';
import { Dots } from '../../render/dots';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { placeRoot } from '../../render/regionRoot';
import { Dust, Sky } from '../../render/sky';
import { Ball, starTexture, type BallMarks } from './ball';
import { CUSP_COLOR, PUSH_COLOR, SPEED_FROM } from './colors';
import { DT, type Life } from './sim/film';
import type { MotionSim } from './sim/motionSim';
import { outlineOf } from './sheetTable';
import { Worldsheet } from './worldsheet';

export interface MotionDisplay {
  /** The swept surface, and how long it is, as a share of the time that light takes along the string at rest: in space, and with time pointing up. */
  trail: boolean;
  reach: number;
  tall: number;
  /** Time points up instead of the height. */
  up: boolean;
  arrow: boolean;
  /** Where the ball stands (centre and radius in CSS pixels), or null. */
  ball: { x: number; y: number; r: number } | null;
  /** A spot of a string the pointer is on. */
  hover: { string: number; sigma: number } | null;
  /** A knock about to be given: which spot, over how much of the string to each side, and the way the pointer has been pulled (m). */
  aim: { string: number; sigma: number; width: number; pull: Vec3 } | null;
  stroke: BallMarks['stroke'];
}

/** Points along a string of 20 m. */
const POINTS = 640;
/** Length of the arrow for a string that flies at c, m. */
const FAST = 7;
/** A cusp shines for this long before and after its moment, m of light. */
export const FLASH = 0.32;

/** Brighter than the screen can show: what is over 1 only makes the glow around it stronger. */
export const glowOf = (speed: number): number => 1.1 + 2.4 * Math.min(1, Math.max(0, (speed - 0.8) / 0.2)) ** 3;

export class MotionView {
  readonly root = new THREE.Group();
  readonly sky = new Sky(0.5, 0.5);
  readonly dust = new Dust(700, 64);
  readonly ball: Ball;
  private readonly star = starTexture();
  private readonly labels: LabelLayer;
  private readonly sheet = new Worldsheet();
  /** The string: a thin core in the colour of its speed, and its light. */
  private readonly thread = new FatLines({ width: 1.5, deep: true });
  private readonly shine = new FatLines({ width: 15, deep: true, glow: true, opacity: 0.55 });
  private readonly stretch = new FatLines({ width: 26, deep: true, glow: true });
  private readonly axis = new FatLines({ width: 1, opacity: 0.6 });
  private readonly flashes = new Dots({ size: 5.2, attenuate: true, vertexColors: true, additive: true, map: this.star });
  private readonly spot = new Dots({ size: 9, color: CUSP_COLOR, transparent: true, opacity: 0.95 });
  private readonly momentum = new SolidArrow(PUSH_COLOR, 0.045);
  private readonly push = new SolidArrow(PUSH_COLOR, 0.07);
  /** 0: in space, 1: time points up. */
  private lift = 0;
  private clock = 0;
  private shown: Strand | null = null;
  private synced = -1;
  private width = 1;
  private height = 1;

  constructor(overlay: HTMLElement, region: MotionSim['region']) {
    this.labels = new LabelLayer(overlay);
    this.ball = new Ball(this.sky.table, this.star);
    placeRoot(this.root, region);
    this.sheet.object.renderOrder = 1;
    this.axis.object.renderOrder = 2;
    this.stretch.object.renderOrder = 3;
    this.shine.object.renderOrder = 3;
    this.thread.object.renderOrder = 4;
    this.flashes.object.renderOrder = 6;
    this.spot.object.renderOrder = 7;
    this.root.add(new THREE.HemisphereLight('#ffffff', '#506080', 1.6), this.sheet.object, this.axis.object, this.stretch.object, this.shine.object, this.thread.object, this.flashes.object, this.spot.object, this.momentum.object, this.push.object);
  }

  // ------------------------------------------------------------------ what follows the sim
  /** `part` of a step from now: the picture may lie between two steps. */
  sync(sim: MotionSim, d: MotionDisplay, part: number, camera: THREE.PerspectiveCamera): void {
    const now = sim.stepIndex + part;
    const lives = sim.film.alive(now);
    this.turnUp(d.up);
    const reach = (d.reach + (d.tall - d.reach) * this.lift) * sim.setup.length;
    const height = (reach / 2) * this.lift;
    /** A place of the string in the picture: with time pointing up, all of the present lies in one plane. */
    const drawn = (p: Vec3, age = 0): Vec3 => [p[0], p[1] * (1 - this.lift) + height - age * this.lift, p[2]];

    const pos: number[] = [];
    const col: number[] = [];
    const moving: number[] = [];
    const stars: BallMarks['stars'] = [];
    const flash: { at: Vec3; light: number }[] = [];
    for (const life of lives) {
      this.outline(sim, life, part, drawn, pos, col, moving);
      this.cusps(sim, life, part, d.trail ? reach : 0, drawn, flash, stars);
    }
    const from = this.root.localToWorld(new THREE.Vector3(...drawn(sim.centre(part)))).distanceTo(camera.position);
    this.thread.set(pos, col);
    this.shine.set(pos, col);
    for (const x of [this.thread, this.shine, this.stretch]) x.setDepth(from);
    this.flashes.set(flash.flatMap((f) => f.at), flash.flatMap((f) => [f.light, f.light, f.light]));

    const eye = this.root.worldToLocal(camera.position.clone());
    const window = sim.film.between(Math.floor(now - reach / DT), Math.ceil(now)).map((l) => {
      const at = sim.film.own(l, sim.stepIndex, part);
      return { strand: l.strand, now: at, from: at + (l.from - now) * DT, to: at + (l.to - now) * DT };
    });
    this.sheet.sync(d.trail ? window : [], reach, this.lift, height, eye);

    this.syncMomentum(sim, d, part, drawn);
    this.syncAim(sim, d, part, drawn);
    this.syncBall(sim, d, part, lives, stars, { at: new Float32Array(moving), color: new Float32Array(col) }, camera);
    this.syncAxis(sim, reach, height);
    this.sky.sync(camera);
    this.synced = sim.revision;
  }

  private turnUp(up: boolean): void {
    const time = performance.now();
    const dt = Math.min(0.05, (time - this.clock) / 1000);
    this.clock = time;
    const to = up ? 1 : 0;
    // half a second, soft at both ends
    this.lift += (to - this.lift) * (1 - Math.exp(-9 * dt));
    if (Math.abs(this.lift - to) < 1e-3) this.lift = to;
  }

  /** The string as line segments, coloured by speed. At a corner of the string the speed jumps, so both ends of a segment are asked a little inside of it. */
  private outline(sim: MotionSim, life: Life, part: number, drawn: (p: Vec3) => Vec3, pos: number[], col: number[], moving: number[]): void {
    const { strand } = life;
    const at = outlineOf(strand, sim.film.own(life, sim.stepIndex, part), POINTS);
    const c = new THREE.Color();
    let from = drawn(sim.place(life, 0, part));
    for (let i = 1; i < at.length; i++) {
      const [a, b] = [at[i - 1]!, at[i]!];
      const to = drawn(sim.place(life, b, part));
      pos.push(...from, ...to);
      for (const x of [a + 0.01 * (b - a), b - 0.01 * (b - a)]) {
        const v = sim.velocityOf(life, x, part);
        const speed = norm(v);
        const g = glowOf(speed);
        sampleColormap('sequential', SPEED_FROM + (1 - SPEED_FROM) * speed, c);
        moving.push(...v);
        col.push(g * c.r, g * c.g, g * c.b);
      }
      from = to;
    }
  }

  /** A cusp flashes up around its moment. With time pointing up, those of the past stay in the picture, as points of the surface. */
  private cusps(sim: MotionSim, life: Life, part: number, reach: number, drawn: (p: Vec3, age?: number) => Vec3, flash: { at: Vec3; light: number }[], stars: BallMarks['stars']): void {
    const { strand } = life;
    const t = sim.film.own(life, sim.stepIndex, part);
    for (const c of sim.cuspsOf(life).flashes) {
      const near = nextAt(strand, c, t - periodOf(strand) / 2);
      const light = Math.exp(-(((near.t - t) / FLASH) ** 2));
      stars.push({ dir: near.dir, light: 0.55 + 2 * light });
      if (light > 0.01) flash.push({ at: drawn(near.at), light: 2.2 * light });
      if (this.lift === 0) continue;
      const began = Math.max(t - reach, sim.film.own(life, life.from));
      for (let e = nextAt(strand, c, began); e.t < t; e = nextAt(strand, c, e.t + 0.5 * periodOf(strand))) flash.push({ at: drawn(e.at, t - e.t), light: 1.3 * this.lift * (1 - (t - e.t) / reach) });
    }
  }

  private syncMomentum(sim: MotionSim, d: MotionDisplay, part: number, drawn: (p: Vec3) => Vec3): void {
    const { momentum, energy } = this.moving(sim);
    const v = momentum.map((x) => (FAST * x) / energy) as Vec3;
    const c = sim.centre(part);
    const [a, b] = [drawn(c), drawn([c[0] + v[0], c[1] + v[1], c[2] + v[2]])];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    this.momentum.between(new THREE.Vector3(...a), new THREE.Vector3(...b), d.arrow && long > 0.04 ? 1 : 0);
  }

  private moving(sim: MotionSim): { momentum: Vec3; energy: number } {
    let energy = 0;
    const momentum: Vec3 = [0, 0, 0];
    for (const l of sim.strings()) {
      const E = lengthOf(l.strand);
      energy += E;
      l.strand.left.mean.forEach((x, k) => (momentum[k] = momentum[k]! + E * x));
    }
    return { momentum, energy };
  }

  /** The knock being aimed: the stretch of string it will hit, and an arrow from the spot to the pointer. */
  private syncAim(sim: MotionSim, d: MotionDisplay, part: number, drawn: (p: Vec3) => Vec3): void {
    const find = (id: number): Life | undefined => sim.film.alive(sim.stepIndex + part).find((l) => l.id === id);
    const hover = d.aim ?? d.hover;
    const life = hover ? find(hover.string) : undefined;
    this.spot.object.visible = life !== undefined;
    this.push.object.visible = this.stretch.object.visible = false;
    if (!life || !hover) return;
    const at = drawn(sim.place(life, hover.sigma, part));
    this.spot.set(at);
    this.spot.object.visible = true;
    if (!d.aim) return;
    const { sigma, width, pull } = d.aim;
    this.push.between(new THREE.Vector3(...at), new THREE.Vector3(at[0] + pull[0], at[1] + pull[1], at[2] + pull[2]));
    const L = lengthOf(life.strand);
    const [p, k]: [number[], number[]] = [[], []];
    const c = new THREE.Color(PUSH_COLOR);
    const steps = 48;
    for (let i = 0; i < steps; i++) {
      const [x, y] = [-1 + (2 * i) / steps, -1 + (2 * (i + 1)) / steps];
      const [a, b] = [sigma + x * width, sigma + y * width];
      if (life.strand.open && (a < 0 || b > L)) continue;
      p.push(...drawn(sim.place(life, a, part)), ...drawn(sim.place(life, b, part)));
      for (const z of [x, y]) {
        const f = (1 - z * z) ** 3;
        k.push(f * c.r, f * c.g, f * c.b);
      }
    }
    this.stretch.set(p, k);
  }

  private syncBall(sim: MotionSim, d: MotionDisplay, part: number, lives: readonly Life[], stars: BallMarks['stars'], inside: NonNullable<BallMarks['inside']>, camera: THREE.PerspectiveCamera): void {
    const { ball } = this;
    ball.object.visible = d.ball !== null;
    if (!d.ball) return;
    // of several strings the one the pointer is on, else the first
    const of = d.aim ?? d.hover;
    const life = lives.find((l) => l.id === of?.string) ?? lives[0]!;
    if (life.strand !== this.shown) {
      this.shown = life.strand;
      ball.setWaves(life.strand.left, life.strand.open ? null : life.strand.right);
    }
    const t = sim.film.own(life, sim.stepIndex, part);
    ball.place(camera, d.ball.x, d.ball.y, d.ball.r, this.width, this.height, window.devicePixelRatio || 1);
    ball.draw({
      stars, inside, stroke: d.stroke,
      pair: of && !d.stroke ? [life.strand.left.value(of.sigma + t), life.strand.right.value(of.sigma - t)] : null,
    }, d.stroke ? (d.stroke.left ? 'left' : 'right') : null);
  }

  /** The axis of time beside the surface, a mark every 5 ns. */
  private syncAxis(sim: MotionSim, reach: number, top: number): void {
    const keep = new Set<string>();
    const on = this.lift > 0.5;
    this.axis.object.visible = on;
    if (on) {
      const step = reach > 6 ? 10 : 5;
      const [pos, col]: [number[], number[]] = [[], []];
      const c = sim.centre();
      const line = (a: Vec3, b: Vec3): void => {
        pos.push(...a, ...b);
        for (let k = 0; k < 2; k++) col.push(0.5, 0.6, 0.8);
      };
      const at = (y: number, dx = 0): Vec3 => [c[0] + dx, y, c[2]];
      line(at(top - reach), at(top));
      for (let ns = 0; ns * 0.299792458 <= reach + 1e-9; ns += step) {
        const y = top - ns * 0.299792458;
        line(at(y, -0.12), at(y, 0.12));
        const id = `t${ns}`;
        this.labels.set(id, this.root.localToWorld(new THREE.Vector3(...(ns === 0 ? at(y + 0.5) : at(y, 0.6)))), ns === 0 ? 'now' : `−${ns} ns`);
        keep.add(id);
      }
      this.axis.set(pos, col);
    }
    this.labels.prune(keep);
  }

  /** True once nothing in the picture is on its way any more. */
  settled(sim: MotionSim, d: MotionDisplay): boolean {
    return this.synced === sim.revision && this.lift === (d.up ? 1 : 0);
  }

  get raised(): boolean {
    return this.lift > 0;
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
    this.sky.dispose();
    this.dust.dispose();
    this.ball.dispose();
    this.sheet.dispose();
    this.star.dispose();
    for (const x of [this.thread, this.shine, this.stretch, this.axis, this.flashes, this.spot, this.momentum, this.push]) x.dispose();
  }
}
