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
import type { Strand } from '../../physics/strings/strand';
import { setDotCount } from '../../render/dots';
import { LEFT_COLOR, RIGHT_COLOR, VEIL_COLOR } from './colors';
import { SHEET, sheetTable } from './sheetTable';

// TSL's node types do not follow arithmetic
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** So many strings can be in the picture of the trail; of more, the newest. */
const SLOTS = 12;
/** Cells back in time: one period of place, and two at each end for the edges and for nodes that have moved. */
const DEEP = SHEET + 5;
/** Lines drawn per period and direction. */
const THREADS = 32;
/** Brightness. */
const GAIN = 0.13;

/** A string in the trail: its own time now, and from when to when it was there on its own clock (±Infinity: always). */
export interface Swept {
  strand: Strand;
  now: number;
  from: number;
  to: number;
}

export class Worldsheet {
  readonly object: THREE.Mesh;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material = new THREE.NodeMaterial();
  private readonly tables = new Vec4Buffer(SLOTS * 4 * SHEET);
  /** Per string: place and time now; from, to, first cell, table; drift and period; weight. */
  private readonly state = new Vec4Buffer(SLOTS * 4);
  private readonly rows = new Float32Array(SLOTS * 16);
  private slots: (Strand | null)[] = new Array<Strand | null>(SLOTS).fill(null);
  private readonly u = { eye: uniform(new THREE.Vector3()), reach: uniform(1), up: uniform(0), lift: uniform(0) };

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
    const { u, material: mat } = this;
    mat.transparent = true;
    mat.depthWrite = false;
    mat.side = THREE.DoubleSide;
    mat.forceSinglePass = true;
    mat.blending = THREE.AdditiveBlending;
    mat.fog = false;
    mat.lights = false;
    const tables = readOnly(this.tables.node, 'vec4');
    const state = readOnly(this.state.node, 'vec4');
    /** Age, time since it began, time until it ended, and l × r seen from the eye. */
    const about: AnyNode = varying(vec4(0), 'vAbout');
    const lattice: AnyNode = varying(vec2(0), 'vLattice');
    const weight: AnyNode = varying(float(0), 'vWeight');

    mat.vertexNode = Fn(() => {
      const id = int(instanceIndex);
      const s = id.div(SHEET).toVar();
      const n = id.sub(s.mul(SHEET)).toVar();
      const row = (k: number): AnyNode => state.element(s.mul(4).add(k)).toVar();
      const [here, span, move, more] = [row(0), row(1), row(2), row(3)];
      const corner: AnyNode = positionGeometry;
      const base = int(span.w).mul(4 * SHEET).toVar();
      /** Entry i of a list, whole periods aside: [place on the wave and integral up to there, direction]. */
      const read = (side: 0 | 1, i: AnyNode): [AnyNode, AnyNode] => {
        const k = floor(float(i).div(SHEET)).toVar();
        const j = i.sub(int(k).mul(SHEET)).add(base).add(2 * side * SHEET).toVar();
        const sum = tables.element(j).toVar();
        return [sum.add(vec4(move.xyz, 1).mul(k.mul(move.w))).toVar(), tables.element(j.add(SHEET)).xyz.toVar()];
      };
      const [L, l] = read(0, n.add(int(span.z)).add(int(corner.x)));
      const [R, r] = read(1, n.add(int(corner.y)));
      const time = L.w.sub(R.w).mul(0.5).toVar();
      const age = here.w.sub(time).toVar();
      const at: AnyNode = here.xyz.add(L.xyz.sub(R.xyz).mul(0.5)).toVar();
      // with time pointing up, height gives way to time; so do the directions in which the two waves run
      at.y.assign(mix(at.y, u.lift.sub(age), u.up));
      l.y.assign(mix(l.y, 1, u.up));
      r.y.assign(mix(r.y, 1, u.up));
      about.assign(vec4(age, time.sub(span.x), span.y.sub(time), dot(cross(l, r), normalize((u.eye as AnyNode).sub(at)))));
      lattice.assign(vec2(L.w, R.w).div(move.w).mul(THREADS));
      weight.assign(more.x);
      return (cameraProjectionMatrix as AnyNode).mul((modelViewMatrix as AnyNode).mul(vec4(at, 1)));
    })() as AnyNode;

    const color = (hex: string): AnyNode => {
      const c = new THREE.Color(hex);
      return vec3(c.r, c.g, c.b);
    };
    mat.fragmentNode = Fn(() => {
      const back = about.x.div(u.reach).toVar();
      about.x.lessThan(0).or(back.greaterThan(1)).or(about.y.lessThan(0)).or(about.z.lessThan(0)).discard();
      const fade = back.oneMinus().toVar();
      // dσ·dt over the area it covers in the picture: bright where the string was slow to leave, or where one looks along the surface
      const light = float(1).div(abs(about.w).add(0.14)).toVar();
      const line = (x: AnyNode): AnyNode => {
        const px = fwidth(x).max(1e-5).toVar();
        const d = abs(fract(x.add(0.5)).sub(0.5)).div(px);
        return smoothstep(1.4, 0.2, d).mul(smoothstep(0.45, 0.1, px));
      };
      const woven = color(LEFT_COLOR).mul(line(lattice.x)).add(color(RIGHT_COLOR).mul(line(lattice.y))).mul(0.55);
      const glow = color(VEIL_COLOR).add(woven).mul(light).mul(fade.mul(fade)).mul(GAIN).mul(weight);
      return vec4(min(glow, vec3(1.6)), 1);
    })() as AnyNode;
  }

  /** `reach`: how long the trail is (m of light). `up`: 0 in space, 1 with time pointing up, the present at the height `lift`. `eye`: the camera in local units. */
  sync(swept: readonly Swept[], reach: number, up: number, lift: number, eye: THREE.Vector3): void {
    const { u, rows } = this;
    const shown = swept.filter((s) => s.to > s.now - reach && s.from <= s.now).slice(-SLOTS);
    this.object.visible = shown.length > 0 && reach > 0;
    if (!this.object.visible) return;
    u.eye.value.copy(eye);
    u.reach.value = reach;
    u.up.value = up;
    u.lift.value = lift;
    for (let i = 0; i < SLOTS; i++) if (this.slots[i] && !shown.some((s) => s.strand === this.slots[i])) this.slots[i] = null;
    let deep = 1;
    shown.forEach((s, i) => {
      const { strand } = s;
      let slot = this.slots.indexOf(strand);
      if (slot < 0) {
        slot = this.slots.indexOf(null);
        this.slots[slot] = strand;
        this.tables.upload(sheetTable(strand), slot * 4 * SHEET);
      }
      // float32 knows places only near the start of a clock: whole periods of the waves are taken out here
      const P = strand.left.period;
      const mean = strand.left.mean;
      const whole = Math.floor(s.now / P) * P;
      const at = addScaled(strand.at, mean, whole) as Vec3;
      const now = s.now - whole;
      const h = P / SHEET;
      const first = Math.floor((2 * (now - Math.min(reach, P / 2))) / h) - 2;
      deep = Math.max(deep, Math.min(DEEP, Math.ceil((2 * Math.min(reach, P / 2)) / h) + 5));
      const held = (x: number): number => Math.min(1e6, Math.max(-1e6, x));
      rows.set([...at, now, held(s.from - whole), held(s.to - whole), first, slot, ...mean, P, strand.open ? 0.5 : 1, 0, 0, 0], 16 * i);
    });
    this.state.upload(rows);
    this.geometry.setDrawRange(0, 6 * deep);
    setDotCount(this.object, shown.length * SHEET);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.tables.dispose();
    this.state.dispose();
  }
}
