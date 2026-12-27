/**
 * The picture of the film (`journey.ts`). The camera stands still, everything grows around the one place it looks at, and each thing is there only while it has a size one can see. Sizes and distances are real
 * (atoms in the diamond lattice, a nucleus of 12, the reach of the electrons), looks are made up: nothing down there has a colour.
 */
import * as THREE from 'three/webgpu';
import { Fn, cos, float, floor, fract, instanceIndex, log, select, sin, sqrt, uint, uniform, vec3, vec4 } from 'three/tsl';
import { hashU32, rand01 } from '../../../gpu/gpgpu';
import { nextRandom, randomState } from '../../../physics/core/random';
import { addScaled, norm, scale, type Vec3 } from '../../../physics/core/vec3';
import { running, runningSlope, type Vibration } from '../../../physics/strings/swing';
import { Balls } from '../../../render/balls';
import { sampleColormap } from '../../../render/colormapTexture';
import { Dots, softDotMaterial, softDotMesh } from '../../../render/dots';
import { Gem } from '../../../render/gem';
import { FatLines } from '../../../render/lines';
import type { Post } from '../../../render/post';
import { Sky } from '../../../render/sky';
import { starTexture } from '../ball';
import { SPEED_FROM } from '../colors';
import { Thread } from '../thread';
import { CELL, DARK, SIZES } from './journey';

// TSL's node types do not follow arithmetic
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

const FOV = 42;
/** The place everything grows around is this far from the camera; there the picture is so high. */
const FAR = 10;
const HIGH = 2 * FAR * Math.tan((FOV / 2) * (Math.PI / 180));
const TAU = 2 * Math.PI;
const ANGSTROM = 1e-10;
const FERMI = 1e-15;

/** 0 before a, 1 after b, softly; a and b in the order in which they are passed on the way down. */
const past = (z: number, a: number, b: number): number => {
  const x = Math.min(1, Math.max(0, (z - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
/** Comes while the picture goes from height a to b, goes from c to d. */
const between = (z: number, a: number, b: number, c: number, d: number): number => past(z, a, b) * (1 - past(z, c, d));

const linear = (hex: string): Vec3 => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const turn = ([x, y, z]: Vec3, a: number): Vec3 => [x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a)];

const PROTON = linear('#ff9a5c');
const NEUTRON = linear('#8fa3c8');
const CARBON = linear('#9db4ea');
/** The three quarks of a proton: their "colour" is a name for a charge, so any three do. */
const QUARKS = ['#ff7a7a', '#7dffa8', '#7fb0ff'].map(linear);

/** Marks of the scale in the picture: rings, each a power of ten across. What has been seen, its edge, what has not. */
const RING = linear('#8ea6e8');
const EDGE = linear('#ffd9a0');
const UNSEEN = linear('#8f6dff');

/** The marks 1, 2, 5, 10 … by number, as powers of ten; every third one is a whole power. */
const markAt = (n: number): number => Math.floor(n / 3) + [0, Math.log10(2), Math.log10(5)][((n % 3) + 3) % 3]!;
const EDGE_MARK = 3 * Math.round(Math.log10(DARK.from));

/** Some ways to vibrate, one after the other: from when on (s), and what. */
const swings: [number, Vibration[]][] = [
  [0, [{ side: 'left', n: 2, turn: 1, count: 1 }, { side: 'right', n: 1, turn: 1, count: 2 }]],
  [31.2, [{ side: 'left', n: 3, turn: 1, count: 2 }, { side: 'right', n: 1, turn: 1, count: 2 }, { side: 'left', n: 1, turn: 0, count: 1 }]],
  [33.6, [{ side: 'left', n: 4, turn: 1, count: 1 }, { side: 'right', n: 1, turn: 1, count: 4 }]],
];
/** A change from one to the next takes so long, s; and one swing of the lowest overtone. */
const CHANGE = 0.6;
const PERIOD = 3.4;
const POINTS = 360;

export class IntroView {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 400);
  private readonly star = starTexture();
  private readonly sky = new Sky(0.5, 0.5);
  private readonly gem = new Gem();
  private readonly glitter = new Glitter();
  private readonly atoms = new Balls({ glass: true });
  private readonly bonds = new FatLines({ width: 5, glow: true, deep: true });
  private readonly lattice = new THREE.Group();
  private readonly cloud = new Cloud();
  private readonly nucleons = new Balls();
  private readonly shell = new Balls({ glass: true });
  private readonly threads = new FatLines({ width: 9, glow: true });
  private readonly points = new Dots({ size: 46, vertexColors: true, additive: true, map: this.star });
  private readonly rings: FatLines[] = Array.from({ length: 7 }, () => new FatLines({ width: 3.6, glow: true }));
  /** Which mark of the scale each ring is at the moment. */
  private readonly ringMark: number[] = this.rings.map(() => NaN);
  private readonly string = new Thread(20);
  /** Directions of the 12 parts of the nucleus from its middle, and which are protons; the first one is entered. */
  private readonly parts = twelve();
  private readonly disposables: { dispose(): void }[];
  private drawn = 0;

  constructor(private readonly post: Post) {
    this.camera.position.set(0, 0, FAR);
    this.camera.updateMatrixWorld();
    this.makeLattice();
    this.lattice.add(this.atoms.object, this.bonds.object);
    this.lattice.rotation.set(0.17, 0, 0.05);
    const order: [THREE.Object3D, number][] = [
      [this.gem.object, 1], [this.glitter.object, 2], [this.lattice, 3], [this.cloud.object, 4], [this.nucleons.object, 5], [this.shell.object, 6], [this.threads.object, 7],
      ...this.rings.map((r): [THREE.Object3D, number] => [r.object, 8]), [this.points.object, 30],
    ];
    for (const [o, n] of order) o.renderOrder = n;
    for (const x of [this.shell, this.threads, this.points, ...this.rings]) x.material.depthTest = false;
    this.scene.add(this.sky.object, ...order.map(([o]) => o), ...this.string.objects);
    this.disposables = [this.star, this.sky, this.gem, this.glitter, this.atoms, this.bonds, this.cloud, this.nucleons, this.shell, this.threads, this.points, ...this.rings, this.string];
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  /** All of it within a ball around one atom, in Å. */
  private makeLattice(): void {
    const a = CELL / ANGSTROM;
    const reach = 26;
    const n = Math.ceil(reach / a) + 1;
    const base: Vec3[] = [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]];
    /** From an atom of the first kind to its four neighbours. */
    const ties = ([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]] as Vec3[]).map((t) => scale(t, a / 4));
    const at: number[] = [];
    const ends: number[] = [];
    const light: number[] = [];
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (let k = -n; k <= n; k++) for (const b of base) {
      const p: Vec3 = [(i + b[0]) * a, (j + b[1]) * a, (k + b[2]) * a];
      if (norm(p) < reach) at.push(...p, 0.3);
      const q = addScaled(p, ties[0]!, 1);
      if (norm(q) < reach) at.push(...q, 0.3);
      if (norm(p) > 16) continue;
      for (const t of ties) {
        const e = addScaled(p, t, 1);
        ends.push(...p, ...e);
        for (const x of [p, e]) light.push(...scale(CARBON, 0.5 * Math.exp(-((norm(x) / 9) ** 2))));
      }
    }
    this.atoms.set(at, Array.from({ length: at.length / 4 }, () => CARBON).flat());
    this.atoms.reach.value = 10;
    this.bonds.set(ends, light);
  }

  /** The moment t (s), with a picture 10^z m high; `light` for all of it. `trail`: powers of ten passed while a shutter is open. */
  draw(t: number, z: number, light: number, trail: number): void {
    // so many units of the picture for one metre, given how many metres a unit of the thing has
    const size = (unit: number): number => unit * 10 ** -z * HIGH;
    // everything is drawn once at the beginning, too small to see: the shaders are made then, and not in the middle of a dive
    const warm = this.drawn < 2;
    const show = (o: THREE.Object3D, on: number, k: number): boolean => {
      o.visible = warm || on > 0;
      if (o.visible) o.scale.setScalar(on > 0 ? k : 1e-5);
      return o.visible;
    };

    this.sky.light.value = light * (1 - past(z, -2, -2.5) + past(t, 28.8, 31));
    this.sky.object.visible = warm || this.sky.light.value > 0;
    this.sky.sync(this.camera);

    const stone = 1 - past(z, -2, -2.32);
    if (show(this.gem.object, stone, size(SIZES.stone))) {
      this.gem.object.rotation.set(0.42, 0.3 * t, 0.1);
      this.gem.object.position.set(0, 0.07 * size(SIZES.stone), 0);
      this.gem.light.value = light * stone;
      this.gem.sync(this.camera, 1 - 0.7 * past(z, -1.75, -2.05));
    }
    const glitter = between(z, -1.95, -2.7, -7.4, -8.4);
    this.glitter.object.visible = warm || glitter > 0;
    if (this.glitter.object.visible) this.glitter.sync(z, trail, light * glitter);

    const crystal = between(z, -7.8, -8.5, -9.02, -9.42);
    if (show(this.lattice, crystal, size(ANGSTROM))) {
      // so that none of its four neighbours stands before or behind the atom that is entered
      this.lattice.rotation.y = 0.12 + 0.05 * (t - 8.6);
      this.atoms.light.value = 1.7 * light * crystal;
      this.bonds.material.opacity = light * crystal;
      this.bonds.setDepth(FAR);
    }
    const cloud = between(z, -8.95, -9.42, -11.2, -12.4);
    if (show(this.cloud.object, cloud, size(ANGSTROM))) {
      this.cloud.object.rotation.copy(this.lattice.rotation);
      this.cloud.sync(t, light * cloud);
    }

    this.inside(t, z, light, size(FERMI), show);
    this.scale(z, light);

    const string = past(z, -33.1, -33.9);
    for (const o of this.string.objects) o.visible = warm || string > 0;
    if (string > 0 || warm) this.vibrate(t, string * light, string > 0 ? size(SIZES.string) : 1e-5);

    this.drawn++;
    this.post.render(this.scene, this.camera);
  }

  /** The nucleus, the proton that is entered, its quarks and the one that stays: k units of the picture for 1 fm. */
  private inside(t: number, z: number, light: number, k: number, show: (o: THREE.Object3D, on: number, k: number) => boolean): void {
    const { parts } = this;
    const nucleus = between(z, -12.5, -13.2, -14.36, -14.66);
    const open = past(z, -14.18, -14.45);
    // it turns, with the proton that is entered in front at the right moment
    const angle = 0.22 * (t - 15.6);
    const P = turn(scale(parts[0]!.dir, 1.6), angle);
    const quark = (j: number): Vec3 => {
      const a = 1.5 * t + (j * TAU) / 3;
      return [0.42 * Math.cos(a + 0.4 * Math.sin(0.9 * t)), 0.36 * Math.sin(a), 0.22 * Math.sin(1.7 * a + j)];
    };
    const [toProton, toQuark] = [past(z, -14.05, -14.42), past(z, -14.62, -15.3)];
    const eye = addScaled(scale(P, toProton), quark(0), toQuark);
    const seen = (p: Vec3): Vec3 => scale(addScaled(p, eye, -1), k);

    const alone = 1 - past(z, -15.2, -15.8);
    if (show(this.nucleons.object, nucleus, 1)) {
      const at: number[] = [];
      const color: number[] = [];
      parts.forEach((p, i) => {
        at.push(...seen(turn(scale(p.dir, 1.6 + 0.05 * Math.sin(2.1 * t + 1.7 * i)), angle)), 0.84 * k);
        color.push(...scale(p.proton ? PROTON : NEUTRON, i === 0 ? 1 - open : 1));
      });
      this.nucleons.light.value = light * nucleus;
      this.nucleons.set(at, color);
    }
    if (show(this.shell.object, open * alone, 1)) {
      this.shell.light.value = light * open * alone;
      this.shell.set([...seen(P), 0.84 * k], PROTON);
    }

    // points stay points, however near one comes: the nucleus as long as it is one, then the quarks
    const spots: number[] = [];
    const colors: number[] = [];
    const spot = (p: Vec3, c: Vec3, on: number): void => {
      if (on <= 0) return;
      spots.push(...p);
      colors.push(...scale(c, on * light));
    };
    spot([0, 0, 0], [1, 0.86, 0.72], between(z, -8.9, -9.45, -12.6, -13.3));
    const quarks = past(z, -14.2, -14.5);
    const places = [0, 1, 2].map((j) => seen(addScaled(P, quark(j), 1)));
    for (const j of [1, 2]) spot(places[j]!, QUARKS[j]!, quarks * alone);
    // on its way down the last one loses its colour: what it is made of is not known
    const plain = past(z, -16, -19);
    const c = QUARKS[0]!.map((x) => x + (0.9 - x) * plain) as Vec3;
    spot(places[0]!, c, quarks * (1 - past(z, -33.7, -34.3)));
    this.points.set(spots.length > 0 ? spots : [0, 0, 0], colors.length > 0 ? colors : [0, 0, 0]);

    if (show(this.threads.object, quarks * alone, 1)) this.bind(t, places, k, light * quarks * alone);
  }

  /** What holds the quarks together: threads that meet in the middle, where the three colours add up to white. */
  private bind(t: number, at: Vec3[], k: number, light: number): void {
    const pos: number[] = [];
    const col: number[] = [];
    const n = 16;
    const middle = scale(at.reduce((a, b) => addScaled(a, b, 1)), 1 / 3);
    at.forEach((from, j) => {
      const point = (i: number): Vec3 => {
        const s = i / n;
        const shake = 0.03 * k * Math.sin(Math.PI * s);
        return from.map((x, a) => x + (middle[a]! - x) * s + shake * Math.sin(5 * s + (6 + a) * t + 2 * j + 1.3 * a)) as Vec3;
      };
      for (let i = 0; i < n; i++) {
        pos.push(...point(i), ...point(i + 1));
        for (const s of [i / n, (i + 1) / n]) for (const c of QUARKS[j]!) col.push(0.42 * light * (c + (0.8 - c) * s ** 2));
      }
    });
    this.threads.set(pos, col);
  }

  /** Rings of 1, 2, 5, 10 … across, the powers of ten brighter. */
  private scale(z: number, light: number): void {
    let top = 3 * Math.floor(z + 0.36) + 2;
    while (markAt(top) > z + 0.36) top--;
    this.rings.forEach((ring, s) => {
      const mark = top - s;
      const share = markAt(mark) - z;
      const [main, dark] = [mark % 3 === 0, mark < EDGE_MARK];
      // the smallest one is as wide as a string: nothing is known to be smaller
      const on = markAt(mark) < Math.log10(DARK.to) ? 0 : past(share, -1.2, -0.6) * (1 - past(share, -0.02, 0.32));
      ring.object.visible = on > 0 || this.drawn < 2;
      if (this.ringMark[s] !== mark) {
        this.ringMark[s] = mark;
        const color = mark === EDGE_MARK ? EDGE : dark ? UNSEEN : RING;
        const n = 180;
        const pos: number[] = [];
        for (let i = 0; i < n; i++) {
          if (dark && i % 3 === 2) continue;
          for (const a of [(TAU * i) / n, (TAU * (i + 1)) / n]) pos.push(0.5 * Math.cos(a), 0.5 * Math.sin(a), 0);
        }
        ring.set(pos, Array.from({ length: pos.length / 3 }, () => color).flat());
      }
      ring.object.scale.setScalar(10 ** share * HIGH);
      ring.material.opacity = light * on * (mark === EDGE_MARK ? 1 : (dark ? 0.85 : 0.42) * (main ? 1 : 0.3));
    });
  }

  /** The powers of ten in the picture, radius as a share of its height, and how visible each is. */
  marks(z: number): { power: number; radius: number; light: number }[] {
    return this.rings
      .map((ring, s) => ({ power: this.ringMark[s]! / 3, radius: 10 ** (markAt(this.ringMark[s]!) - z) / 2, light: ring.object.visible ? Math.min(1, 2 * ring.material.opacity) : 0 }))
      .filter((m) => Number.isInteger(m.power));
  }

  private vibrate(t: number, light: number, k: number): void {
    const now = (TAU * t) / PERIOD;
    const place = new Float64Array(3 * (POINTS + 1));
    const speed = new Float64Array(3 * (POINTS + 1));
    let widest = 0;
    swings.forEach(([from, v], i) => {
      const weight = (i === 0 ? 1 : past(t, from - CHANGE / 2, from + CHANGE / 2)) * (i + 1 < swings.length ? 1 - past(t, swings[i + 1]![0] - CHANGE / 2, swings[i + 1]![0] + CHANGE / 2) : 1);
      if (weight === 0) return;
      // as wide as all its swings together
      const f = (weight * k) / (2 * v.reduce((s, x) => s + Math.sqrt(x.count / x.n), 0));
      widest += weight;
      const [a, b, da, db]: Vec3[] = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (let j = 0; j <= POINTS; j++) {
        const s = (TAU * j) / POINTS;
        running(v, false, 'left', s + now, a);
        running(v, false, 'right', s - now, b);
        runningSlope(v, false, 'left', s + now, da);
        runningSlope(v, false, 'right', s - now, db);
        [0, 1, 2].forEach((x) => {
          place[3 * j + x]! += f * (a![x]! + b![x]!);
          speed[3 * j + x]! += (f / k) * (da![x]! - db![x]!);
        });
      }
    });
    const tilt = 0.5 + 0.12 * Math.sin(0.5 * t);
    const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
    const at = (j: number): Vec3 => {
      const [x, y, h] = [place[3 * j]!, place[3 * j + 1]!, place[3 * j + 2]!];
      return [x, y * c - h * s, y * s + h * c];
    };
    const pos: number[] = [];
    const col: number[] = [];
    const shade = new THREE.Color();
    const tint = (j: number): void => {
      const v = Math.min(1, Math.hypot(speed[3 * j]!, speed[3 * j + 1]!, speed[3 * j + 2]!) / (1.1 * widest));
      sampleColormap('sequential', SPEED_FROM + (1 - SPEED_FROM) * v, shade);
      const g = light * (1.1 + 1.6 * v ** 3);
      col.push(g * shade.r, g * shade.g, g * shade.b);
    };
    for (let j = 0; j < POINTS; j++) {
      pos.push(...at(j), ...at(j + 1));
      tint(j);
      tint(j + 1);
    }
    this.string.set(pos, col, FAR);
  }
}

/** Twelve balls around a middle, each touching five others: the corners of an icosahedron. The first one points to the camera. */
function twelve(): { dir: Vec3; proton: boolean }[] {
  const g = (1 + Math.sqrt(5)) / 2;
  const all: Vec3[] = [];
  for (const a of [-1, 1]) for (const b of [-g, g]) all.push([0, a, b], [a, b, 0], [b, 0, a]);
  const front: Vec3 = [0, 1, g];
  const first = all.findIndex((v) => v.every((x, i) => x === front[i]));
  // about x, until the first one lies straight ahead, and a little up
  const a = Math.atan2(1, g) - 0.12;
  const dirs = [all[first]!, ...all.filter((_, i) => i !== first)].map(([x, y, z]): Vec3 => scale([x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)], 1 / Math.hypot(1, g)));
  return dirs.map((dir, i) => ({ dir, proton: [0, 2, 5, 6, 9, 11].includes(i) }));
}

/** Light inside the stone: specks at all distances at once, so that they fly past at the same pace however deep one is. Each one is as long as its way while a shutter is open. */
class Glitter extends FatLines {
  /** Powers of ten between the nearest and the farthest. */
  private static readonly DECADES = 2.6;
  private readonly specks: { dir: Vec3; from: number; color: Vec3 }[] = [];

  constructor() {
    super({ width: 5, glow: true });
    const state = randomState(31);
    const roll = (): number => nextRandom(state);
    const tint = new THREE.Color();
    for (let i = 0; i < 700; i++) {
      const up = 2 * roll() - 1;
      const a = TAU * roll();
      const flat = Math.sqrt(1 - up * up);
      // some of them in the colours into which the stone splits the light
      tint.setHSL(roll() < 0.3 ? roll() : 0.61, 0.9, 0.72);
      this.specks.push({ dir: [flat * Math.cos(a), up, flat * Math.sin(a)], from: roll(), color: scale([tint.r, tint.g, tint.b], 0.25 + 1.6 * roll() ** 3) });
    }
  }

  /** The picture is 10^z m high. */
  sync(z: number, trail: number, light: number): void {
    const pos: number[] = [];
    const col: number[] = [];
    const D = Glitter.DECADES;
    const tail = 10 ** -Math.max(trail, 0.004);
    for (const { dir, from, color } of this.specks) {
      const step = (((from - z / D) % 1) + 1) % 1;
      const r = 12 * 10 ** ((step - 1) * D);
      const on = light * past(step, 0, 0.35) * (1 - past(step, 0.8, 1));
      pos.push(...scale(dir, r * tail), ...scale(dir, r));
      col.push(...scale(color, 0.4 * on), ...scale(color, on));
    }
    this.set(pos, col);
  }
}

const BOHR = 0.529;
/** The six electrons of carbon as a cloud, in Å: dots that light up where one could find an electron, a third of them near the nucleus. Slater's rules: these two shells feel charges of 5.70 and 3.25. */
class Cloud {
  readonly object: THREE.Mesh;
  private readonly material: THREE.NodeMaterial;
  private readonly light = uniform(0);
  private readonly time = uniform(0);

  constructor() {
    const count = 40000;
    const dot: AnyNode = Fn(() => {
      const i: AnyNode = instanceIndex;
      const life: AnyNode = this.time.div(1.1).add(float(hashU32(i.add(uint(5))).bitAnd(uint(1023))).div(1024)).toVar();
      const state: AnyNode = uint(hashU32(i.add(uint(floor(life)).mul(uint(count))))).toVar();
      const roll = (): AnyNode => rand01(state);
      const wait = (): AnyNode => log(roll().max(1e-7)).negate();
      // density times r²: ∝ r²·e^(−2Zr/a) for 1s, ∝ r⁴·e^(−Zr/a) for 2s and 2p. The sum of three, or of five, waiting times is spread like that
      const three: AnyNode = wait().add(wait()).add(wait()).toVar();
      const five: AnyNode = three.add(wait()).add(wait()).toVar();
      const r = select(i.mod(uint(3)).equal(uint(0)), three.mul(BOHR / (2 * 5.7)), five.mul(BOHR / 3.25));
      // any direction, all equally likely
      const up: AnyNode = roll().mul(2).sub(1).toVar();
      const a: AnyNode = roll().sub(0.5).mul(TAU).toVar();
      const flat = sqrt(up.mul(up).oneMinus().max(0));
      // every second dot belongs to one of the four neighbours, whose clouds make up the bonds
      const which: AnyNode = i.div(uint(3)).mod(uint(8)).toVar();
      const other: AnyNode = which.lessThan(uint(4));
      const side = (bit: AnyNode): AnyNode => select(bit, CELL / ANGSTROM / 4, -CELL / ANGSTROM / 4);
      const [p, q] = [which.bitAnd(uint(1)).equal(uint(1)), which.bitAnd(uint(2)).equal(uint(2))];
      const from = select(other, vec3(side(p), side(q), side(p.equal(q))), vec3(0));
      const glow = sin(fract(life).mul(Math.PI)).toVar();
      return vec4(vec3(cos(a).mul(flat), up, sin(a).mul(flat)).mul(r).add(from), glow.mul(glow).mul(select(other, 0.2, 0.5)));
    })();
    this.material = softDotMaterial({ position: dot.xyz, visible: this.light.greaterThan(0), color: vec3(0.3, 0.56, 1).mul(dot.w), size: float(2.3), intensity: this.light });
    this.object = softDotMesh(count, this.material);
  }

  sync(t: number, light: number): void {
    this.time.value = t;
    this.light.value = light;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.material.dispose();
  }
}
