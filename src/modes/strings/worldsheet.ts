/**
 * The surface that strings have swept, as a veil of light: a long exposure, for which every metre of string gives off the same light. X = at + ½·[L(u) − R(v)] with u = σ + t and v = σ − t.
 * The grid runs along u and v, so its points lie on the surface exactly, and so do its folds: only the two edges in time cut through it, and they are drawn pixel by pixel.
 */
import {
  Fn, abs, cameraProjectionMatrix, cross, dot, float, floor, fract, fwidth, instanceIndex, int, min, mix, modelViewMatrix, normalize, positionGeometry, smoothstep, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { Vec4Buffer } from '../../gpu/gpgpu';
import { readOnly } from '../../gpu/waveSolver';
import { addScaled, type Vec3 } from '../../physics/core/vec3';
import { setDotCount } from '../../render/dots';
import { LEFT_COLOR, RIGHT_COLOR, VEIL_COLOR } from './colors';
import { SHEET, type Woven } from './sheetTable';

// TSL's node types do not follow arithmetic
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** So many strings can be in the picture of the trail; of more, the newest. */
const SLOTS = 12;
/** The veil goes back so many periods of a string's waves at most, and has faded out by then. */
const BACK = 1.5;
/** Cells back in time: each holds half a cell's time, and there are two more at each end for the edges and for nodes that have moved. */
const DEEP = 2 * BACK * SHEET + 5;
/** Lines drawn per period and direction. */
const THREADS = 32;
/** Brightness. */
const GAIN = 0.13;

/** A string in the trail: its own time now, and from when to when it was there on its own clock (±Infinity: always). */
export interface Swept {
  string: Woven;
  now: number;
  from: number;
  to: number;
}

/** Which strings are in the picture, and where the points of their surfaces lie: the same formulas for the picture and for the check against `position` (`tests/gpu/veil.spec.ts`). */
export class Weave {
  /** Strings in the picture, and cells back in time that it needs. */
  shown = 0;
  deep = 1;
  readonly u = { eye: uniform(new THREE.Vector3()), up: uniform(0), lift: uniform(0) };
  private readonly tables = new Vec4Buffer(SLOTS * 4 * SHEET);
  /** Per string: place and time now; from, to, first cell, table; drift and period; weight, the age at which it has faded out, and the share of it that is shown. */
  private readonly state = new Vec4Buffer(SLOTS * 4);
  private readonly tableNode = readOnly(this.tables.node, 'vec4');
  private readonly stateNode = readOnly(this.state.node, 'vec4');
  private readonly rows = new Float32Array(SLOTS * 16);
  private slots: (object | null)[] = new Array<object | null>(SLOTS).fill(null);

  /** The corner of a cell, inside a `Fn`: string `id` / SHEET, place `id` % SHEET along it; cell `i`, counted from the oldest on; `k` 0 or 1 for this place or the next. */
  point(id: AnyNode, i: AnyNode, k: AnyNode): { at: AnyNode; age: AnyNode; share: AnyNode; shown: AnyNode; since: AnyNode; left: AnyNode; u: AnyNode; v: AnyNode; period: AnyNode; facing: AnyNode; weight: AnyNode } {
    const { u } = this;
    const s = id.div(SHEET).toVar();
    const n = id.sub(s.mul(SHEET)).toVar();
    const row = (j: number): AnyNode => this.stateNode.element(s.mul(4).add(j)).toVar();
    const [here, span, move, more] = [row(0), row(1), row(2), row(3)];
    const base = int(span.w).mul(4 * SHEET).toVar();
    /** Entry j of a list, whole periods aside: [place on the wave and integral up to there, direction]. */
    const read = (side: 0 | 1, j: AnyNode): [AnyNode, AnyNode] => {
      const whole = floor(float(j).div(SHEET)).toVar();
      const e = j.sub(int(whole).mul(SHEET)).add(base).add(2 * side * SHEET).toVar();
      const sum = this.tableNode.element(e).toVar();
      return [sum.add(vec4(move.xyz, 1).mul(whole.mul(move.w))).toVar(), this.tableNode.element(e.add(SHEET)).xyz.toVar()];
    };
    const [L, l] = read(0, n.add(int(span.z)).add(i));
    const [R, r] = read(1, n.add(k));
    const time = L.w.sub(R.w).mul(0.5).toVar();
    const age = here.w.sub(time).toVar();
    const at: AnyNode = here.xyz.add(L.xyz.sub(R.xyz).mul(0.5)).toVar();
    // with time pointing up, height gives way to time; so do the directions in which the two waves run
    at.y.assign(mix(at.y, u.lift.sub(age), u.up));
    l.y.assign(mix(l.y, 1, u.up));
    r.y.assign(mix(r.y, 1, u.up));
    const facing = dot(cross(l, r), normalize((u.eye as AnyNode).sub(at)));
    return { at, age, share: age.div(more.y), shown: more.z, since: time.sub(span.x), left: span.y.sub(time), u: L.w, v: R.w, period: move.w, facing, weight: more.x };
  }

  /** As `Worldsheet.sync`. */
  sync(swept: readonly Swept[], reach: number, up: number, lift: number, eye: THREE.Vector3): void {
    const { u, rows } = this;
    const shown = swept.filter((s) => s.to > s.now - reach && s.from <= s.now).slice(-SLOTS);
    this.shown = reach > 0 ? shown.length : 0;
    if (this.shown === 0) return;
    u.eye.value.copy(eye);
    u.up.value = up;
    u.lift.value = lift;
    for (let i = 0; i < SLOTS; i++) if (this.slots[i] && !shown.some((s) => s.string.key === this.slots[i])) this.slots[i] = null;
    this.deep = 1;
    shown.forEach((s, i) => {
      const { key, open, period: P, mean, at: start } = s.string;
      let slot = this.slots.indexOf(key);
      if (slot < 0) {
        slot = this.slots.indexOf(null);
        this.slots[slot] = key;
        this.tables.upload(s.string.table(), slot * 4 * SHEET);
      }
      // float32 knows places only near the start of a clock: whole periods of the waves are taken out here
      const whole = Math.floor(s.now / P) * P;
      const at = addScaled(start, mean, whole) as Vec3;
      const now = s.now - whole;
      const h = P / SHEET;
      const long = Math.min(reach, BACK * P);
      // seen in space a string is back after half a period: a longer veil would lie on itself. It unrolls as time turns up
      const back = up * long + (1 - up) * Math.min(long, P / 2);
      const first = Math.floor((2 * (now - back)) / h) - 2;
      this.deep = Math.max(this.deep, Math.min(DEEP, Math.ceil((2 * back) / h) + 5));
      const held = (x: number): number => Math.min(1e6, Math.max(-1e6, x));
      rows.set([...at, now, held(s.from - whole), held(s.to - whole), first, slot, ...mean, P, open ? 0.5 : 1, long, back / long, 0], 16 * i);
    });
    this.state.upload(rows);
  }

  dispose(): void {
    this.tables.dispose();
    this.state.dispose();
  }
}

export class Worldsheet {
  readonly object: THREE.Mesh;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material = new THREE.NodeMaterial();
  private readonly weave = new Weave();

  constructor() {
    const place = new Float32Array((DEEP + 1) * 2 * 3);
    const index: number[] = [];
    for (let i = 0; i <= DEEP; i++) {
      for (let k = 0; k < 2; k++) place.set([i, k, 0], 3 * (2 * i + k));
      if (i < DEEP) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(place, 3));
    this.geometry.setIndex(index);
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3);
    this.build();
    this.object = new THREE.Mesh(this.geometry, this.material);
    this.object.frustumCulled = false;
    this.object.raycast = () => {};
  }

  private build(): void {
    const { material: mat, weave } = this;
    mat.transparent = true;
    mat.depthWrite = false;
    mat.side = THREE.DoubleSide;
    mat.forceSinglePass = true;
    mat.blending = THREE.AdditiveBlending;
    mat.fog = false;
    mat.lights = false;
    /** Age as a share of what is shown, time since it began, time until it ended, and l × r seen from the eye. */
    const about: AnyNode = varying(vec4(0), 'vAbout');
    const lattice: AnyNode = varying(vec2(0), 'vLattice');
    /** Weight, and the share of the age that is shown: the same for a whole string. */
    const own: AnyNode = varying(vec2(0), 'vOwn');

    mat.vertexNode = Fn(() => {
      const corner: AnyNode = positionGeometry;
      const p = weave.point(int(instanceIndex), int(corner.x), int(corner.y));
      about.assign(vec4(p.share, p.since, p.left, p.facing));
      lattice.assign(vec2(p.u, p.v).div(p.period).mul(THREADS));
      own.assign(vec2(p.weight, p.shown));
      return (cameraProjectionMatrix as AnyNode).mul((modelViewMatrix as AnyNode).mul(vec4(p.at, 1)));
    })() as AnyNode;

    const color = (hex: string): AnyNode => {
      const c = new THREE.Color(hex);
      return vec3(c.r, c.g, c.b);
    };
    mat.fragmentNode = Fn(() => {
      about.x.lessThan(0).or(about.x.greaterThan(own.y)).or(about.y.lessThan(0)).or(about.z.lessThan(0)).discard();
      const fade = about.x.oneMinus().toVar();
      // dσ·dt over the area it covers in the picture: bright where the string was slow to leave, or where one looks along the surface
      const light = float(1).div(abs(about.w).add(0.14)).toVar();
      const line = (x: AnyNode): AnyNode => {
        const px = fwidth(x).max(1e-5).toVar();
        const d = abs(fract(x.add(0.5)).sub(0.5)).div(px);
        return smoothstep(1.4, 0.2, d).mul(smoothstep(0.45, 0.1, px));
      };
      const woven = color(LEFT_COLOR).mul(line(lattice.x)).add(color(RIGHT_COLOR).mul(line(lattice.y))).mul(0.55);
      const glow = color(VEIL_COLOR).add(woven).mul(light).mul(fade.mul(fade)).mul(GAIN).mul(own.x);
      return vec4(min(glow, vec3(1.6)), 1);
    })() as AnyNode;
  }

  /** `reach`: how long the trail is (m of light). `up`: 0 in space, 1 with time pointing up, the present at the height `lift`. `eye`: the camera in local units. */
  sync(swept: readonly Swept[], reach: number, up: number, lift: number, eye: THREE.Vector3): void {
    this.weave.sync(swept, reach, up, lift, eye);
    const { shown, deep } = this.weave;
    this.object.visible = shown > 0;
    if (!this.object.visible) return;
    this.geometry.setDrawRange(0, 6 * deep);
    setDotCount(this.object, shown * SHEET);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.weave.dispose();
  }
}
