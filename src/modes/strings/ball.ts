/**
 * The ball of directions, made of glass: every point of it is a velocity, the surface is the speed of light. On the surface lie the directions of the two waves; every spot of the string moves with the mean of the two
 * directions that meet there, so all the velocities it has now are a curve inside, which touches the glass exactly where a cusp forms.
 * It stands at a fixed place of the picture, is drawn without perspective, and is turned as the scene is.
 */
import { Fn, abs, dot, exp, float, length, max, min, mix, normalize, positionGeometry, pow, smoothstep, sqrt, uniform, varying, vec3, vec4 } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { dot as inner, type Vec3 } from '../../physics/core/vec3';
import type { Wave } from '../../physics/strings/wave';
import { Dots } from '../../render/dots';
import { FatLines } from '../../render/lines';
import { starSky } from '../../render/starlight';
import { CUSP_COLOR, LEFT_COLOR, RIGHT_COLOR } from './colors';

// TSL's node types do not follow arithmetic
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** The picture of the glass reaches this far beyond it, for the light around it. */
const MARGIN = 1.35;
/** The back of a curve is seen through the glass this strongly. */
const BACK = 0.3;

/** Points along the curve of a wave, close enough together for a smooth line, and whether the direction jumps to the next one. */
export function curveOf(w: Wave): { points: Vec3[]; jumps: boolean[] } {
  const points: Vec3[] = [];
  const jumps: boolean[] = [];
  for (let i = 0; i < w.count; i++) {
    const { from, to, length: l } = w.arc(i);
    const parts = Math.max(1, Math.ceil(Math.acos(Math.min(1, inner(from, to))) / 0.06));
    for (let k = 0; k < parts; k++) points.push(w.value(w.start(i) + (l * k) / parts));
    for (let k = 1; k < parts; k++) jumps.push(false);
    const next = w.arc((i + 1) % w.count).from;
    jumps.push(false);
    points.push([...to]);
    jumps.push(inner(to, next) < 0.9995);
  }
  return { points, jumps };
}

/** What is marked on the ball. */
export interface BallMarks {
  /** Directions of cusps, with a brightness. */
  stars: { dir: Vec3; light: number }[];
  /** Velocities of the string now, in order, as xyz triples, and their colours. */
  inside: { at: Float32Array; color: Float32Array } | null;
  /** The two directions that meet in a spot of the string. */
  pair: [Vec3, Vec3] | null;
  /** The line being drawn, in the colour of its wave. */
  stroke: { points: Vec3[]; left: boolean } | null;
}

export class Ball {
  readonly object = new THREE.Group();
  private readonly glass: THREE.Mesh<THREE.PlaneGeometry, THREE.NodeMaterial>;
  private readonly shine: THREE.Mesh<THREE.PlaneGeometry, THREE.NodeMaterial>;
  private readonly curves = new FatLines({ width: 2.4 });
  private readonly strand = new FatLines({ width: 1.6 });
  private readonly stroke = new FatLines({ width: 3 });
  private readonly stars: Dots;
  private readonly round = disc();
  private readonly ends = new Dots({ size: 8, vertexColors: true, transparent: true, map: this.round });
  private readonly turned: THREE.Object3D[];
  private readonly u = { at: uniform(new THREE.Vector2()), half: uniform(new THREE.Vector2()), right: uniform(new THREE.Vector3()), up: uniform(new THREE.Vector3()), back: uniform(new THREE.Vector3()) };
  /** Radius in device pixels. */
  private readonly radius: AnyNode = uniform(100);
  private readonly back = new THREE.Vector3(0, 0, 1);
  private lines: { left: ReturnType<typeof curveOf>; right: ReturnType<typeof curveOf> | null } | null = null;

  constructor(private readonly table: THREE.Texture, star: THREE.Texture) {
    this.stars = new Dots({ size: 44, vertexColors: true, additive: true, map: star });
    this.glass = this.layer(this.body(), 100);
    this.shine = this.layer(this.gloss(), 105);
    this.shine.material.blending = THREE.AdditiveBlending;
    const inOrder: [{ object: THREE.Object3D; material: THREE.Material }, number][] = [[this.strand, 101], [this.curves, 102], [this.stroke, 103], [this.stars, 104], [this.ends, 106]];
    for (const [x, order] of inOrder) {
      x.material.depthTest = false;
      x.object.renderOrder = order;
    }
    this.turned = inOrder.map(([x]) => x.object);
    for (const o of this.turned) o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false;
    this.object.add(this.glass, this.shine, ...this.turned);
  }

  /** A square around the ball, with its own coordinates q: the rim of the ball is |q| = 1. */
  private layer(fragment: (q: AnyNode) => AnyNode, order: number): THREE.Mesh<THREE.PlaneGeometry, THREE.NodeMaterial> {
    const mat = new THREE.NodeMaterial();
    mat.transparent = true;
    mat.depthTest = mat.depthWrite = false;
    mat.fog = mat.lights = false;
    const q: AnyNode = varying((positionGeometry as AnyNode).xy.mul(MARGIN));
    mat.vertexNode = vec4((this.u.at as AnyNode).add((this.u.half as AnyNode).mul((positionGeometry as AnyNode).xy.mul(MARGIN))), 0.5, 1) as AnyNode;
    mat.fragmentNode = Fn(() => fragment(q))() as AnyNode;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.raycast = () => {};
    return mesh;
  }

  private world(v: AnyNode): AnyNode {
    const { right, up, back } = this.u;
    return (right as AnyNode).mul(v.x).add((up as AnyNode).mul(v.y)).add((back as AnyNode).mul(v.z));
  }

  /** What lies behind the curves: the darker inside, a net of 30° on the far side, and light around the rim. */
  private body(): (q: AnyNode) => AnyNode {
    return (q) => {
      const r = length(q).toVar();
      const px = float(1).div(this.radius).toVar();
      const inside = smoothstep(float(1).add(px), float(1).sub(px), r).toVar();
      const z = sqrt(max(r.mul(r).oneMinus(), 0)).toVar();
      const far = this.net(this.world(vec3(q, z.negate())), px).mul(0.1);
      const near = this.net(this.world(vec3(q, z)), px).mul(0.2);
      const rim = pow(z.oneMinus(), 3).toVar();
      const deep = vec3(0.012, 0.018, 0.05).add(vec3(0.07, 0.1, 0.28).mul(rim));
      const color = deep.add(vec3(0.42, 0.55, 1).mul(far.add(near)));
      const halo = exp(r.sub(1).max(0).mul(-9)).mul(smoothstep(MARGIN, 1.02, r)).mul(0.2);
      const outside = vec4(vec3(0.3, 0.42, 1).mul(halo), halo.mul(0.5));
      return mix(outside, vec4(color, 0.72), inside);
    };
  }

  /** What lies on the glass in front of the curves: the sky mirrored in it, two soft lamps, the bright rim. */
  private gloss(): (q: AnyNode) => AnyNode {
    return (q) => {
      const r = length(q).toVar();
      const px = float(1).div(this.radius).toVar();
      const inside = smoothstep(float(1).add(px), float(1).sub(px.mul(1.5)), r).toVar();
      const z = sqrt(max(r.mul(r).oneMinus(), 0)).toVar();
      const n = vec3(q, z);
      const fresnel = pow(z.oneMinus(), 4).mul(0.9).add(0.05).toVar();
      const to = this.world(vec3(q.mul(z).mul(2), z.mul(z).mul(2).sub(1))).toVar();
      const sky = starSky(this.table, normalize(to), float(1), px.mul(1.5)).mul(fresnel).mul(1.6);
      const lamp = (x: number, y: number, size: number, light: number): AnyNode => {
        const d = new THREE.Vector3(x, y, 1).normalize();
        return smoothstep(Math.cos(size * 1.6), Math.cos(size * 0.7), dot(n, vec3(d.x, d.y, d.z))).mul(light);
      };
      const lamps = lamp(-0.62, 0.78, 0.13, 0.42).add(lamp(0.75, -0.7, 0.08, 0.12));
      const edge = smoothstep(px.mul(5), px, abs(r.sub(float(1).sub(px.mul(2))))).mul(0.5);
      const glow = vec3(0.62, 0.74, 1).mul(edge.add(fresnel.mul(0.35)).add(lamps));
      return vec4(sky.add(glow).mul(inside), 1);
    };
  }

  /** 1 on circles of longitude and latitude, 30° apart, through the direction d. */
  private net(d: AnyNode, px: AnyNode): AnyNode {
    const near = (x: AnyNode): AnyNode => smoothstep(px.mul(1.6), px.mul(0.4), abs(x));
    let on: AnyNode = float(0);
    for (const s of [0, Math.sin(Math.PI / 6), -Math.sin(Math.PI / 6), Math.sin(Math.PI / 3), -Math.sin(Math.PI / 3)]) on = max(on, near(d.y.sub(s)));
    for (let k = 0; k < 6; k++) on = max(on, near(d.x.mul(Math.sin((k * Math.PI) / 6)).add(d.z.mul(Math.cos((k * Math.PI) / 6)))));
    return min(on, 1);
  }

  /** Centre and radius in CSS pixels of a picture of width × height. */
  place(camera: THREE.PerspectiveCamera, x: number, y: number, radius: number, width: number, height: number, dpr: number): void {
    const { at, half, right, up, back } = this.u;
    at.value.set((2 * x) / width - 1, 1 - (2 * y) / height);
    half.value.set((2 * radius) / width, (2 * radius) / height);
    this.radius.value = radius * dpr;
    camera.matrixWorld.extractBasis(right.value, up.value, back.value);
    this.back.copy(back.value);
    // directions of the world → turned with the camera → their place in the picture, straight on; and back through projection and view, which will be applied to it
    const flat = new THREE.Matrix4().set(half.value.x, 0, 0, at.value.x, 0, half.value.y, 0, at.value.y, 0, 0, -0.001, 0.5, 0, 0, 0, 1);
    const turn = new THREE.Matrix4().makeBasis(right.value, up.value, back.value).transpose();
    const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert().multiply(flat).multiply(turn);
    for (const o of this.turned) o.matrixWorld.copy(m);
  }

  /** The two curves; an open string has only one. */
  setWaves(left: Wave, right: Wave | null): void {
    this.lines = { left: curveOf(left), right: right && curveOf(right) };
  }

  draw(m: BallMarks, dimmed: 'left' | 'right' | null): void {
    const { back } = this;
    const facing = (p: Vec3): number => {
      const z = p[0] * back.x + p[1] * back.y + p[2] * back.z;
      return BACK + (1 - BACK) * Math.min(1, Math.max(0, 0.5 + 3 * z));
    };
    const pos: number[] = [];
    const col: number[] = [];
    const add = (points: readonly Vec3[], hex: string, light: number, jumps: readonly boolean[] | null, closed: boolean, p: number[], c: number[]): void => {
      const k = new THREE.Color(hex);
      const n = points.length;
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const [a, b] = [points[i]!, points[(i + 1) % n]!];
        const own = jumps?.[i] ? 0.16 : light;
        p.push(...a, ...b);
        for (const x of [a, b]) {
          const f = own * facing(x);
          c.push(f * k.r, f * k.g, f * k.b);
        }
      }
    };
    if (this.lines) {
      add(this.lines.left.points, LEFT_COLOR, dimmed === 'left' ? 0.25 : 1.25, this.lines.left.jumps, true, pos, col);
      if (this.lines.right) add(this.lines.right.points, RIGHT_COLOR, dimmed === 'right' ? 0.25 : 1.25, this.lines.right.jumps, true, pos, col);
    }
    if (m.pair) {
      add([m.pair[0], m.pair[1]], '#dfe8ff', 0.8, null, false, pos, col);
    }
    this.curves.set(pos, col);
    if (m.inside) this.strand.set(m.inside.at, m.inside.color);
    this.strand.object.visible = m.inside !== null;
    const [sp, sc]: [number[], number[]] = [[], []];
    if (m.stroke) add(m.stroke.points, m.stroke.left ? LEFT_COLOR : RIGHT_COLOR, 1.8, null, false, sp, sc);
    this.stroke.set(sp, sc);
    const white = new THREE.Color(CUSP_COLOR);
    this.stars.set(m.stars.flatMap((s) => s.dir), m.stars.flatMap((s) => { const f = s.light * facing(s.dir); return [f * white.r, f * white.g, f * white.b]; }));
    const pair = m.pair ? [m.pair[0], m.pair[1], m.pair[0].map((x, k) => (x + m.pair![1][k]!) / 2) as Vec3] : [];
    const tints = [new THREE.Color(LEFT_COLOR), new THREE.Color(RIGHT_COLOR), white];
    this.ends.set(pair.flat(), pair.flatMap((_, i) => tints[i]!.toArray()));
  }

  dispose(): void {
    for (const m of [this.glass, this.shine]) {
      m.geometry.dispose();
      m.material.dispose();
    }
    for (const x of [this.curves, this.strand, this.stroke, this.stars, this.ends]) x.dispose();
    this.round.dispose();
  }
}

/** A round dot with a soft edge. */
export function disc(n = 32): THREE.DataTexture {
  return picture(n, (r) => Math.min(1, Math.max(0, (1 - r) * 5)));
}

/** A point of light as a space telescope with a mirror of six sides sees it. */
export function starTexture(n = 256): THREE.DataTexture {
  return picture(n, (r, x, y) => {
    let v = Math.exp(-((r / 0.05) ** 2)) + 0.3 * Math.exp(-((r / 0.13) ** 2)) + 0.1 * Math.exp(-((r / 0.36) ** 2));
    for (let k = 0; k < 4; k++) {
      // three long spikes through the middle, and a short level one
      const a = k < 3 ? Math.PI / 6 + (k * Math.PI) / 3 : 0;
      const across = Math.abs(x * Math.sin(a) - y * Math.cos(a));
      v += (k < 3 ? 0.75 : 0.4) * Math.exp(-((across / 0.011) ** 2)) * Math.exp(-r * (k < 3 ? 3.2 : 7));
    }
    return Math.min(1, v) * Math.min(1, Math.max(0, 1 - r) * 4);
  });
}

function picture(n: number, alpha: (r: number, x: number, y: number) => number): THREE.DataTexture {
  // in 8 bits a faint glow would end in a step one can see
  const data = new Uint16Array(4 * n * n).fill(THREE.DataUtils.toHalfFloat(1));
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [x, y] = [(2 * i + 1) / n - 1, (2 * j + 1) / n - 1];
      data[4 * (j * n + i) + 3] = THREE.DataUtils.toHalfFloat(alpha(Math.hypot(x, y), x, y));
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
