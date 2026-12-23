/**
 * What the pilot sees. The camera stays at the origin and every body is given relative to it, so that the numbers stay small however long the flight is. The bodies glow like hot bodies:
 * with Doppler factor D light of temperature T looks exactly like light of temperature D·T, in colour and brightness.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, cameraProjectionMatrix, cameraViewMatrix, dFdx, dFdy, exp, float, fract, fwidth, length, max, min, mix, normalLocal, normalize, positionGeometry, screenUV, select, smoothstep, step,
  uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { Vec3 } from '../../physics/core/vec3';
import { addScaled, dot, sub } from '../../physics/core/vec3';
import { warpBeta } from '../../physics/relativity/lorentz';
import { writeAttribute } from '../../render/buffers';
import { LabelLayer } from '../../render/labels';
import { blackbodyAt, blackbodyTexture, starSky } from '../../render/starlight';
import { Warp } from '../../render/warp';
import { FLIGHT_DT, LAMP, type Body } from './sim/flightModel';
import type { FlightSim } from './sim/flightSim';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export interface FlightDisplay {
  /** What the eye sees, or everything measured at one moment. */
  view: 'seen' | 'measured';
  /** Factor on the rapidity in the picture. 1 is the physics. */
  warpScale: number;
  colour: boolean;
  brightness: boolean;
  clocks: boolean;
}

/** Brightness in the picture ∝ (luminance over that at rest)^SOFT: at 0.95 c the light from ahead is thousands of times brighter. */
const SOFT = 0.13;
const SKY_SOFT = 0.4;
/** Bodies further than this (metres their light has gone) fade out. */
const FADE: [number, number] = [190, 285];
const ROAD = { length: 600, width: 120 };
const PATTERN = { plain: 0, grid: 1, windows: 2 } as const;

/** A unit cube with n × n squares on every side. */
const cube = (n: number): THREE.BufferGeometry => new THREE.BoxGeometry(1, 1, 1, n, n, n);

/** Two posts and a beam in a unit box: x along the course, z across. */
function archGeometry(): THREE.BufferGeometry {
  const part = (sy: number, sz: number, y: number, z: number, ny: number, nz: number): THREE.BufferGeometry => new THREE.BoxGeometry(1, sy, sz, 3, ny, nz).translate(0, y, z);
  const parts = [part(1, 0.05, 0.5, -0.475, 90, 1), part(1, 0.05, 0.5, 0.475, 90, 1), part(0.08, 0.9, 0.96, 0, 1, 130)];
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  for (const g of parts) {
    const base = position.length / 3;
    position.push(...g.getAttribute('position').array);
    normal.push(...g.getAttribute('normal').array);
    index.push(...Array.from(g.index!.array, (i) => i + base));
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  out.setIndex(index);
  return out;
}

/**
 * Straight edges bend, so a side needs many small pieces, most of all near the eye: a tower of 25 m that is 10 m away is cut every 0.4 m.
 * Few bodies are near, so this costs no more than the same mesh for all.
 */
const GEOMETRY = {
  box: () => cube(12),
  boxNear: () => cube(60),
  ball: () => new THREE.SphereGeometry(0.5, 32, 20),
  ballNear: () => new THREE.SphereGeometry(0.5, 96, 64),
  arch: archGeometry,
};
type ShapeName = keyof typeof GEOMETRY;
/** Up to this distance, metres, a body counts as near. */
const NEAR = 32;

/** All bodies of one shape. Their places are written every frame, relative to the eye. */
class Shape {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private place = new Float32Array(0);
  private size = new Float32Array(0);
  private look = new Float32Array(0);
  count = 0;

  constructor(kind: ShapeName, material: THREE.Material) {
    const g = GEOMETRY[kind]();
    this.geometry.setAttribute('position', g.getAttribute('position'));
    this.geometry.setAttribute('normal', g.getAttribute('normal'));
    this.geometry.setIndex(g.index);
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.write();
  }

  begin(room: number): void {
    if (this.place.length < 4 * room) {
      this.place = new Float32Array(4 * room);
      this.size = new Float32Array(3 * room);
      this.look = new Float32Array(4 * room);
    }
    this.count = 0;
  }

  /** `glow`: factor on the brightness. */
  add(x: Vec3, b: Body, glow: number): void {
    const i = this.count++;
    this.place.set([...x, glow], 4 * i);
    this.size.set(b.size, 3 * i);
    this.look.set([b.kelvin, PATTERN[b.pattern], b.beta, 0], 4 * i);
  }

  write(): void {
    const some = Math.max(1, this.count);
    if (this.place.length < 4 * some) this.begin(some);
    writeAttribute(this.geometry, 'iPlace', this.place, 4, true);
    writeAttribute(this.geometry, 'iSize', this.size, 3, true);
    writeAttribute(this.geometry, 'iLook', this.look, 4, true);
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}

/** Thin lines with this spacing, one pixel wide or `width` metres, whichever is more. */
function gridLine(x: AnyNode, spacing: number, width: number): AnyNode {
  const d = abs(fract(x.div(spacing).sub(0.5)).sub(0.5)).mul(spacing);
  const px = fwidth(x).max(1e-5).toVar();
  const half = float(width / 2);
  // where a pixel is wider than the line, the line gets fainter instead of flickering
  return smoothstep(half.add(px), half.sub(px).max(0), d).mul(min(float(1), half.mul(2).div(px).max(0.08))).mul(float(1).sub(smoothstep(0.25, 0.6, px.div(spacing))));
}

export class FlightView {
  readonly root = new THREE.Group();
  readonly warp = new Warp();
  private readonly table = blackbodyTexture();
  private readonly shapes: Record<ShapeName, Shape>;
  private readonly bodyMaterial: THREE.NodeMaterial;
  private readonly floor: THREE.Mesh;
  private readonly sky: THREE.Mesh;
  private readonly labels: LabelLayer;
  private readonly u = {
    colour: uniform(1),
    brightness: uniform(1),
    /** The floor's place relative to the eye, and where along the course its middle is. */
    floor: uniform(new THREE.Vector3()),
    along: uniform(0),
    right: uniform(new THREE.Vector3(0, 0, 1)),
    up: uniform(new THREE.Vector3(0, 1, 0)),
    forward: uniform(new THREE.Vector3(1, 0, 0)),
  };
  private width = 1;
  private height = 1;

  constructor(host: { overlay: HTMLElement }) {
    this.labels = new LabelLayer(host.overlay);
    this.bodyMaterial = this.buildBodies();
    this.shapes = Object.fromEntries((Object.keys(GEOMETRY) as ShapeName[]).map((k) => [k, new Shape(k, this.bodyMaterial)])) as Record<ShapeName, Shape>;
    this.floor = this.buildFloor();
    this.sky = this.buildSky();
    this.root.add(this.sky, this.floor, ...Object.values(this.shapes).map((s) => s.mesh));
  }

  /** Light of a body at `kelvin` seen with shift D. `base`: its brightness in the picture when seen at rest. */
  private light(kelvin: AnyNode, D: AnyNode, base: AnyNode): AnyNode {
    const moved = blackbodyAt(this.table, kelvin.mul(D)).toVar();
    const still = blackbodyAt(this.table, kelvin).toVar();
    const colour = mix(still.rgb, moved.rgb, this.u.colour);
    const stops = moved.a.sub(still.a).mul(this.u.brightness);
    const v = base.mul(exp(stops.mul(SOFT * Math.LN2)));
    // a shoulder like that of film: up to 0.6 as it is, never above 1.6
    const over = max(v.sub(0.6), 0).toVar();
    return colour.mul(min(v, 0.6).add(over.div(over.add(1))));
  }

  private fade(from: AnyNode): AnyNode {
    return smoothstep(FADE[1], FADE[0], length(from));
  }

  private buildBodies(): THREE.NodeMaterial {
    const mat = new THREE.NodeMaterial();
    mat.fog = false;
    mat.lights = false;
    const place: AnyNode = attribute('iPlace', 'vec4');
    const size: AnyNode = attribute('iSize', 'vec3');
    const look: AnyNode = attribute('iLook', 'vec4');
    const w: AnyNode = vec3(look.z, 0, 0);
    // a moving body is shorter along its motion
    const local: AnyNode = (positionGeometry as AnyNode).mul(size);
    const p: AnyNode = place.xyz.add(local.mul(vec3(look.z.mul(look.z).oneMinus().sqrt(), 1, 1)));
    const from: AnyNode = varying(vec3(0), 'vFrom');
    mat.vertexNode = Fn(() => {
      const q = this.warp.place(p, w);
      from.assign(q.from);
      return (cameraProjectionMatrix as AnyNode).mul((cameraViewMatrix as AnyNode).mul(vec4(q.at, 1)));
    })() as AnyNode;
    const vLocal: AnyNode = varying(local);
    const vNormal: AnyNode = varying(normalLocal);
    const vLook: AnyNode = varying(look);
    const vGlow: AnyNode = varying(place.w);
    const vSize: AnyNode = varying(size);
    mat.fragmentNode = Fn(() => {
      const n: AnyNode = abs(vNormal).toVar();
      // sides of a body shine unequally, so that its shape can be read: ends 0.55, top 1, sides 0.8
      const side = n.x.mul(0.5).add(n.y).add(n.z.mul(0.75)).div(n.x.add(n.y).add(n.z));
      const grid = gridLine(vLocal.x, 0.5, 0.05).mul(n.x.lessThan(0.7)).max(gridLine(vLocal.y, 0.5, 0.05).mul(n.y.lessThan(0.7))).max(gridLine(vLocal.z, 0.5, 0.05).mul(n.z.lessThan(0.7)));
      // windows 1.6 m apart, on the walls only
      const wall = n.y.lessThan(0.5);
      const across = select(n.x.greaterThan(0.5), vLocal.z, vLocal.x).toVar();
      const height = vLocal.y.add(vSize.y.mul(0.5)).toVar();
      const cell = (x: AnyNode, a: number, b: number): AnyNode => {
        const f = fract(x.div(1.6)).toVar();
        const px = fwidth(x).div(1.6).max(1e-4);
        return smoothstep(float(a).sub(px), float(a).add(px), f).mul(smoothstep(float(b).add(px), float(b).sub(px), f));
      };
      const window = cell(across.add(0.8), 0.22, 0.78).mul(cell(height, 0.25, 0.8)).toVar();
      const seenWindow = mix(window, float(0.31), smoothstep(0.35, 0.9, fwidth(across).max(fwidth(height)).div(1.6)));
      const grey = select(vLook.y.lessThan(0.5), float(0.7), select(vLook.y.lessThan(1.5), mix(float(0.2), float(0.85), grid), select(wall, mix(float(0.12), float(0.8), seenWindow), float(0.16))));
      const D = this.warp.shift(from, vec3(vLook.z, 0, 0)).toVar();
      return vec4(this.light(vLook.x, D, grey.mul(side).mul(vGlow)).mul(this.fade(from)), 1);
    })() as AnyNode;
    return mat;
  }

  /** The ground: a grid of 5 m, the road and its middle line. */
  private buildFloor(): THREE.Mesh {
    // squares of 0.2 m under the pilot, up to 4 m far away
    const g = new THREE.PlaneGeometry(2, 2, 400, 120).rotateX(-Math.PI / 2);
    const at = g.getAttribute('position');
    const spread = (s: number, near: number): number => s * (near + (1 - near) * s * s);
    for (let i = 0; i < at.count; i++) at.setXYZ(i, 0.5 * ROAD.length * spread(at.getX(i), 0.15), 0, 0.5 * ROAD.width * spread(at.getZ(i), 0.2));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3);
    const mat = new THREE.NodeMaterial();
    mat.fog = false;
    mat.lights = false;
    mat.side = THREE.DoubleSide;
    const from: AnyNode = varying(vec3(0), 'vFloorFrom');
    mat.vertexNode = Fn(() => {
      const q = this.warp.place((positionGeometry as AnyNode).add(this.u.floor));
      from.assign(q.from);
      return (cameraProjectionMatrix as AnyNode).mul((cameraViewMatrix as AnyNode).mul(vec4(q.at, 1)));
    })() as AnyNode;
    const x: AnyNode = varying((positionGeometry as AnyNode).x.add(this.u.along));
    const z: AnyNode = varying((positionGeometry as AnyNode).z);
    mat.fragmentNode = Fn(() => {
      const road = step(abs(z), 4);
      const lines = gridLine(x, 5, 0.12).max(gridLine(z, 5, 0.12)).mul(float(1).sub(road));
      const cross = gridLine(x, 5, 0.1).mul(road).mul(0.2);
      const px = fwidth(z).max(1e-4);
      const edge = smoothstep(px.add(0.1), float(0.06), abs(abs(z).sub(4)));
      const dash = smoothstep(px.add(0.12), float(0.08), abs(z)).mul(step(fract(x.div(5)), 0.5));
      const D = this.warp.shift(from).toVar();
      const base = lines.mul(0.3).max(cross).max(edge.mul(0.75)).max(dash.mul(0.7)).add(0.012);
      const kelvin = mix(float(3600), float(5200), road);
      return vec4(this.light(kelvin, D, base).mul(this.fade(from)), 1);
    })() as AnyNode;
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Far stars behind everything: every pixel asks where on the sky its light comes from. */
  private buildSky(): THREE.Mesh {
    const mat = new THREE.NodeMaterial();
    mat.fog = false;
    mat.lights = false;
    mat.depthTest = false;
    mat.depthWrite = false;
    mat.vertexNode = vec4((positionGeometry as AnyNode).xy, 1, 1) as AnyNode;
    mat.fragmentNode = Fn(() => {
      const q: AnyNode = (screenUV as AnyNode).mul(2).sub(1).mul(vec2(1, -1));
      const n = normalize((this.u.forward as AnyNode).add((this.u.right as AnyNode).mul(q.x)).add((this.u.up as AnyNode).mul(q.y))).toVar();
      const sky = this.warp.skyAt(n).toVar();
      const D = this.warp.shift(sky).toVar();
      const foot = max(length(dFdx(sky)).max(length(dFdy(sky))).mul(0.5), 1e-5);
      // colour and brightness can be switched off one by one; the star sky knows only one shift
      const shift = select((this.u.colour as AnyNode).add(this.u.brightness).greaterThan(0.5), D, float(1));
      return vec4(starSky(this.table, sky, shift, foot, float(SKY_SOFT)), 1);
    })() as AnyNode;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    return mesh;
  }

  /** `ahead`: seconds of the pilot's time since the last step. */
  sync(sim: FlightSim, d: FlightDisplay, camera: THREE.PerspectiveCamera, ahead: number): void {
    const { pilot, course } = sim;
    const seconds = Math.min(FLIGHT_DT, Math.max(0, ahead));
    const eye = addScaled(pilot.x, pilot.u, sim.c * seconds);
    const now = pilot.t + sim.gamma() * seconds;
    this.warp.set(warpBeta(sim.beta(), d.warpScale), d.view === 'seen');
    this.u.colour.value = d.colour && d.view === 'seen' ? 1 : 0;
    this.u.brightness.value = d.brightness && d.view === 'seen' ? 1 : 0;

    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const e = camera.matrixWorld.elements;
    this.u.right.value.set(e[0]!, e[1]!, e[2]!).multiplyScalar(tan * camera.aspect);
    this.u.up.value.set(e[4]!, e[5]!, e[6]!).multiplyScalar(tan);
    this.u.forward.value.set(-e[8]!, -e[9]!, -e[10]!);

    const reach = sim.region.halfSize;
    const { period } = course;
    const first = period > 0 ? Math.floor((eye[0] - reach) / period) : 0;
    const last = period > 0 ? Math.floor((eye[0] + reach) / period) : 0;
    for (const s of Object.values(this.shapes)) s.begin(course.bodies.length * (last - first + 1));
    for (const b of course.bodies) {
      const x = sim.bodyAt(b, now);
      const glow = this.glow(sim, b);
      for (let i = first; i <= last; i++) {
        const dx = x[0] + i * period - eye[0];
        if (b.beta === 0 && Math.abs(dx) > reach + b.size[0]) continue;
        const at: Vec3 = [dx, x[1] - eye[1], x[2] - eye[2]];
        const name = b.kind !== 'arch' && Math.hypot(...at) < NEAR ? (`${b.kind}Near` as const) : b.kind;
        this.shapes[name].add(at, b, glow);
      }
    }
    for (const s of Object.values(this.shapes)) s.write();

    this.floor.visible = course.road;
    const whole = Math.floor(eye[0] / 5) * 5; // the grid repeats every 5 m
    this.u.floor.value.set(whole - eye[0], -eye[1], -eye[2]);
    this.u.along.value = 0;
    this.sync2d(sim, d, eye);
  }

  /** A lamp of the two flashes lights up for a quarter of a second of its own time; the pilot sees it when that light arrives. */
  private glow(sim: FlightSim, b: Body): number {
    if (b.lamp === undefined || b.kind !== 'ball') return 1;
    const since = sim.sinceFlash(b.lamp, sim.bodyAt(b)) ?? -1;
    return since < 0 ? 0.15 : 0.15 + 6 * Math.exp(-since / 0.15);
  }

  private sync2d(sim: FlightSim, d: FlightDisplay, eye: Vec3): void {
    const keep = new Set<string>();
    const label = (id: string, p: Vec3, html: string): void => {
      const beta = warpBeta(sim.beta(), d.warpScale);
      const at = d.view === 'seen' ? sim.seen(p, [0, 0, 0], beta).at : sim.measured(p, beta);
      this.labels.set(id, [at[0], at[1], at[2]], html);
      keep.add(id);
    };
    if (d.clocks && sim.course.beacon !== null) {
      const home: Vec3 = [0, 12, 0];
      const far = Math.hypot(home[0] - eye[0], home[1] - eye[1], home[2] - eye[2]);
      // measured: what is at the same moment for the pilot is earlier at home by β·(eye − home)/c
      const reads = sim.pilot.t - (d.view === 'seen' ? far : dot(sim.beta(), sub(eye, home))) / sim.c;
      label('home', home, `home · clock ${reads.toFixed(1)} s`);
      label('beacon', [sim.course.beacon, 12, 0], 'turning point');
    }
    if (sim.flashes) {
      for (const [i, name] of [[0, 'A'], [1, 'B']] as const) label(name, [sim.epoch.x + sim.flashes[i].x, LAMP[0] + 5, LAMP[1]], name);
    }
    this.labels.prune(keep);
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
    for (const s of Object.values(this.shapes)) s.dispose();
    this.bodyMaterial.dispose();
    for (const m of [this.floor, this.sky]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.table.dispose();
  }
}
