/**
 * A vibrating string as one group placed by the sim's region, y up. It is made of two pictures that turn into each other: with time pointing up, the string lies in the plane one sees and its past hangs below it;
 * otherwise the height is the hidden direction. Every state is drawn equally large; a bar shows the length of a string.
 */
import * as THREE from 'three/webgpu';
import { SolidArrow } from '../../render/arrow';
import { Dots } from '../../render/dots';
import { LabelLayer } from '../../render/labels';
import { FatLines } from '../../render/lines';
import { placeRoot } from '../../render/regionRoot';
import { Dust, Sky } from '../../render/sky';
import { starTexture } from './ball';
import { HIDDEN_COLORS, PLAIN_COLOR, SPIN_COLOR } from './colors';
import type { VibrationSim } from './sim/vibrationSim';
import { wovenSwing } from './sheetTable';
import { Thread } from './thread';
import { Worldsheet } from './worldsheet';

export interface VibrationDisplay {
  trail: boolean;
  /** Length of the past in the picture, in periods of the lowest overtone. */
  tall: number;
  /** Time points up instead of the hidden direction. */
  up: boolean;
  spin: boolean;
  /** What the state is, in HTML, and whether it is one at all. */
  name: string;
  valid: boolean;
}

const POINTS = 480;
const TAU = 2 * Math.PI;
/** Radius of a rod of one overtone in the picture, local units. */
const SIZE = 2.3;
/** A new state lights up for about so long, s. */
const FLASH = 0.25;

/** What the lengths of a state are measured in, in √α′: with it, a rod of one overtone has the half length 1 and its ends move at the speed of light. */
const sizeOf = (sim: VibrationSim): number => {
  const [N, Nt] = sim.levels();
  return 2 * Math.sqrt(sim.setup.open ? N : (N + Nt) / 2) || 1;
};

export class VibrationView {
  readonly root = new THREE.Group();
  readonly sky = new Sky(0.5, 0.5);
  readonly dust = new Dust(500, 64);
  private readonly stage = new THREE.Group();
  private readonly labels: LabelLayer;
  private readonly star = starTexture();
  private readonly sheet = new Worldsheet();
  private readonly thread = new Thread(3);
  private readonly axis = new FatLines({ width: 1, opacity: 0.6 });
  /** A string without any extension in the picture: a point, and the way it has taken. */
  private readonly point = new Dots({ size: 5, attenuate: true, additive: true, map: this.star });
  private readonly spin = new SolidArrow(SPIN_COLOR, 0.022);
  /** 0: the height is the hidden direction, 1: time. */
  private lift = 1;
  private clock = 0;
  private lit = 0;
  private shown: object | null = null;
  /** The string as it was last drawn, two ends a segment. */
  private line: number[] = [];
  private width = 1;
  private height = 1;

  constructor(overlay: HTMLElement, region: VibrationSim['region']) {
    this.labels = new LabelLayer(overlay);
    placeRoot(this.root, region);
    this.stage.scale.setScalar(SIZE);
    this.sheet.object.renderOrder = 1;
    this.axis.object.renderOrder = 2;
    this.point.object.renderOrder = 6;
    this.stage.add(this.sheet.object, this.axis.object, ...this.thread.objects, this.point.object, this.spin.object);
    this.root.add(new THREE.HemisphereLight('#ffffff', '#506080', 1.6), this.stage);
  }

  /** `part` of a step from now: the picture may lie between two steps. */
  sync(sim: VibrationSim, d: VibrationDisplay, part: number, camera: THREE.PerspectiveCamera): void {
    const { open, vibrations } = sim.setup;
    this.pass(d.up, sim.setup);
    const size = sizeOf(sim);
    const now = sim.angle(part);
    const reach = TAU * d.tall;
    // a past longer than half a period hangs down further: the string itself stays where one looks
    const height = (Math.min(reach, Math.PI) / 2) * this.lift;
    const seen = vibrations.some((v) => v.turn !== 0);
    const moving = vibrations.length > 0;

    const [pos, col]: [number[], number[]] = [[], []];
    const color = new THREE.Color();
    const [plus, minus, plain] = [new THREE.Color(HIDDEN_COLORS[0]), new THREE.Color(HIDDEN_COLORS[1]), new THREE.Color(PLAIN_COLOR)];
    const glow = (1.35 + 2.2 * this.lit) * (sim.matched() ? 1 : 0.55);
    if (moving) {
      const L = sim.length();
      let before: number[] = [];
      let tint: number[] = [];
      for (let i = 0; i <= POINTS; i++) {
        const [x, y, h] = sim.place((i * L) / POINTS, part);
        const at = [x / size, (h / size) * (1 - this.lift) + height, -y / size];
        // a hidden swing of one overtone goes out to √2
        const out = Math.min(1, Math.abs(h) / size / Math.SQRT2) ** 0.7;
        color.copy(plain).lerp(h > 0 ? plus : minus, out).multiplyScalar(glow);
        const own = [color.r, color.g, color.b];
        if (i > 0) {
          pos.push(...before, ...at);
          col.push(...tint, ...own);
        }
        [before, tint] = [at, own];
      }
    }
    const from = this.stage.localToWorld(new THREE.Vector3(0, height, 0)).distanceTo(camera.position);
    this.thread.set(pos, col, from);
    this.line = pos;
    const eye = this.stage.worldToLocal(camera.position.clone());
    this.sheet.sync(d.trail && moving ? [{ string: wovenSwing(sim.setup, vibrations, open, size), now, from: -Infinity, to: Infinity }] : [], reach, this.lift, height, eye);

    // with time pointing up a hidden vibration shows nothing but its colour
    const dot = moving ? (seen ? 0 : this.lift) : 1;
    this.point.set([0, height, 0]);
    this.point.object.visible = dot > 0;
    this.point.material.opacity = dot * (1.1 + this.lit);

    this.marks(sim, d, size, reach, height, moving && !seen);
    this.sky.sync(camera);
    this.dust.sync(camera.position);
  }

  private pass(up: boolean, state: object): void {
    const time = performance.now();
    const dt = Math.min(0.05, (time - this.clock) / 1000);
    this.clock = time;
    const to = up ? 1 : 0;
    this.lift += (to - this.lift) * (1 - Math.exp(-9 * dt));
    if (Math.abs(this.lift - to) < 1e-3) this.lift = to;
    if (state !== this.shown) this.lit = this.shown === null ? 0 : 1;
    this.shown = state;
    this.lit *= Math.exp(-dt / FLASH);
    if (this.lit < 0.01) this.lit = 0;
  }

  /** The axis, which is time or the hidden direction, the bar as long as a string, the spin, and the name. */
  private marks(sim: VibrationSim, d: VibrationDisplay, size: number, reach: number, top: number, hidden: boolean): void {
    const keep = new Set<string>();
    const [pos, col]: [number[], number[]] = [[], []];
    const line = (a: number[], b: number[], light = 1): void => {
      pos.push(...a, ...b);
      for (let k = 0; k < 2; k++) col.push(0.5 * light, 0.6 * light, 0.8 * light);
    };
    const label = (id: string, x: number, y: number, z: number, html: string, opts: { className?: string; offsetY?: number } = {}): void => {
      this.labels.set(id, this.stage.localToWorld(new THREE.Vector3(x, y, z)), html, opts);
      keep.add(id);
    };
    const up = this.lift > 0.5;
    if (up) {
      line([0, top - reach, 0], [0, top, 0]);
      for (let k = 1; k * 0.25 <= d.tall + 1e-9; k++) {
        const y = top - k * 0.25 * TAU;
        line([-0.05, y, 0], [0.05, y, 0]);
        label(`t${k}`, 0.24, y, 0, `−${k / 4} T₁`);
      }
    } else {
      line([0, -1.5, 0], [0, 1.5, 0], hidden || d.trail ? 0.7 : 1);
      label('hidden', 0, -1.62, 0, 'hidden direction ↕');
    }
    // the bar lies beside the string, in its plane
    const bar = 1 / size;
    const [x, y] = [-1.42, up ? top : 0];
    line([x, y, -bar / 2], [x, y, bar / 2]);
    for (const z of [-bar / 2, bar / 2]) line([x - 0.04, y, z], [x + 0.04, y, z]);
    label('bar', x, y, bar / 2 + 0.16, 'string length √α′');
    this.axis.set(pos, col);

    const J = sim.spin();
    const tip = top + Math.sign(J) * 0.2 * Math.sqrt(Math.abs(J));
    this.spin.between(new THREE.Vector3(0, top, 0), new THREE.Vector3(0, tip, 0), d.spin && J !== 0 ? 1 : 0);
    label('name', 0, up ? top + Math.max(0.8, tip - top + 0.08) : 1.6, 0, d.name, { className: d.valid ? 'particle' : 'particle off', offsetY: -22 });
    this.labels.prune(keep);
  }

  /** True once nothing in the picture is on its way any more. */
  settled(sim: VibrationSim, d: VibrationDisplay): boolean {
    return this.shown === sim.setup && this.lit === 0 && this.lift === (d.up ? 1 : 0);
  }

  /** The spot of the string within `reach` CSS pixels of a place in the picture, as a share of its length. */
  under(camera: THREE.Camera, x: number, y: number, reach: number): number | null {
    const v = new THREE.Vector3();
    let best: number | null = null;
    let near = reach;
    for (let i = 0; 6 * i < this.line.length; i++) {
      this.stage.localToWorld(v.fromArray(this.line, 6 * i)).project(camera);
      const off = Math.hypot(((v.x + 1) / 2) * this.width - x, ((1 - v.y) / 2) * this.height - y);
      if (off < near) [best, near] = [i / POINTS, off];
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
    for (const x of [this.sky, this.dust, this.sheet, this.thread, this.axis, this.point, this.spin]) x.dispose();
    this.star.dispose();
  }
}
