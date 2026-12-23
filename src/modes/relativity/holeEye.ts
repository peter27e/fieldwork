/**
 * What the eye near the black hole sees: for every pixel the way of its light back, around the hole, to the disk or to the stars (`LightPaths`). The picture is the
 * light's own: direction, colour and brightness follow from the eye's place and motion. Clocks are dots of light at the place where their light comes from.
 */
import * as THREE from 'three/webgpu';
import { Fn, atan, dot, exp, float, fwidth, length, max, min, mix, normalize, positionGeometry, pow, screenUV, select, sin, smoothstep, sqrt, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { LightPaths } from '../../gpu/lightTable';
import { blackbodyColor, blackbodyXYZ } from '../../physics/core/blackbody';
import { cross, dot as dotOf, norm, normalize as unit, scale, type Vec3 } from '../../physics/core/vec3';
import { aberrate } from '../../physics/relativity/lorentz';
import { Dots } from '../../render/dots';
import { LabelLayer } from '../../render/labels';
import { blackbodyAt, blackbodyTexture, starSky, REFERENCE_KELVIN } from '../../render/starlight';
import { Warp } from '../../render/warp';
import { fmtDuration } from './quantities';
import { DISK_INNER, DISK_OUTER, HOLE_DT } from './sim/holeModel';
import { HoleSight } from './sim/holeSight';
import type { HoleSim } from './sim/holeSim';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export interface EyeDisplay {
  /** Part of the bending that is drawn; 1 is the physics. */
  bending: number;
  colour: boolean;
  brightness: boolean;
}

/** Brightness in the picture ∝ luminance^SOFT. */
const SKY_SOFT = 0.4;
/**
 * The disk: luminance over that of its hottest ring next to it, to the power DISK_SOFT, times DISK_GAIN, and bent over at the bright end.
 * The side that comes towards you is tens of times as bright as the one that goes away: compressed, but it has to be seen.
 */
const DISK_SOFT = 0.8;
const DISK_GAIN = 0.75;
/** Hottest ring of the disk. A real disk around a hole of this mass shines mostly in the ultraviolet; the colours are moved to where the eye can tell them apart. */
const DISK_KELVIN = 7500;
/** T ∝ r^(−3/4)·(1 − √(6/r))^(1/4) is largest at r = 49/6 with the value 0.488 for 6^(3/4)·T. */
const PEAK = 0.488 / 6 ** 0.75;
const CLOCK_KELVIN = 5200;
const CLOCK_SOFT = 0.16;
const DOT_AT = 50;

function softDot(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(4 * n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(i + 0.5 - n / 2, j + 0.5 - n / 2) / (n / 2);
      const core = Math.min(1, Math.max(0, (0.34 - d) / 0.06));
      const v = Math.min(1, core + 0.35 * Math.max(0, 1 - d) ** 2.5);
      data.set([255, 255, 255, Math.round(255 * v)], 4 * (j * n + i));
    }
  }
  const t = new THREE.DataTexture(data, n, n);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export class HoleEye {
  readonly scene = new THREE.Scene();
  private readonly warp = new Warp();
  private readonly paths = new LightPaths();
  private readonly table = blackbodyTexture();
  private readonly dot = softDot();
  private readonly quad: THREE.Mesh;
  private readonly dots: Dots;
  private readonly labels: LabelLayer;
  private sight: HoleSight | null = null;
  private seenBy: HoleSim | null = null;
  private readonly u = {
    out: uniform(new THREE.Vector3(0, 0, 1)),
    r: uniform(20),
    right: uniform(new THREE.Vector3(1, 0, 0)),
    up: uniform(new THREE.Vector3(0, 1, 0)),
    forward: uniform(new THREE.Vector3(0, 0, -1)),
    time: uniform(0),
    disk: uniform(1),
    colour: uniform(1),
    brightness: uniform(1),
  };
  private width = 1;
  private height = 1;

  constructor(overlay: HTMLElement) {
    this.labels = new LabelLayer(overlay);
    this.quad = this.build();
    this.dots = new Dots({ size: 34, vertexColors: true, additive: true, map: this.dot });
    this.dots.object.renderOrder = 2;
    this.scene.add(this.quad, this.dots.object);
  }

  /** Light of the disk, a blackbody at `kelvin`, seen with shift D; colour and brightness can be switched off one by one. */
  private light(kelvin: AnyNode, D: AnyNode): AnyNode {
    const moved = blackbodyAt(this.table, kelvin.mul(D)).toVar();
    const still = blackbodyAt(this.table, kelvin).toVar();
    const stops = mix(still.a, moved.a, this.u.brightness);
    const v = exp(stops.sub(Math.log2(blackbodyXYZ(DISK_KELVIN)[1] / blackbodyXYZ(REFERENCE_KELVIN)[1])).mul(DISK_SOFT * Math.LN2)).mul(DISK_GAIN).toVar();
    const over = max(v.sub(0.5), 0).toVar();
    return mix(still.rgb, moved.rgb, this.u.colour).mul(min(v, 0.5).add(over.div(over.add(1)).mul(0.6)));
  }

  private build(): THREE.Mesh {
    const { u } = this;
    const mat = new THREE.NodeMaterial();
    mat.fog = false;
    mat.lights = false;
    mat.depthTest = false;
    mat.depthWrite = false;
    mat.vertexNode = vec4((positionGeometry as AnyNode).xy, 1, 1) as AnyNode;
    mat.fragmentNode = Fn(() => {
      const q: AnyNode = (screenUV as AnyNode).mul(2).sub(1).mul(vec2(1, -1));
      const own = normalize((u.forward as AnyNode).add((u.right as AnyNode).mul(q.x)).add((u.up as AnyNode).mul(q.y))).toVar();
      // from the axes of the moving eye to those of space falling in at the same place
      const n = this.warp.skyAt(own).toVar();
      const D = this.warp.shift(n).toVar();
      const light = vec3(0).toVar();
      const through = float(1).toVar();
      const out: AnyNode = u.out;
      const r: AnyNode = u.r;
      // E and L_y of the light: the disk needs them while the path is built
      const E = sqrt(float(2).div(r)).mul(dot(n, out)).add(1).toVar();
      const turn = n.z.mul(out.x).sub(n.x.mul(out.z)).mul(r).toVar();
      const path = this.paths.sight({ out, n }, {
        normal: vec3(0, 1, 0), inner: float(DISK_INNER), outer: float(DISK_OUTER).mul(u.disk),
        cross: ({ r: rc, position }) => {
          const omega = pow(rc, -1.5).toVar();
          const shift = D.div(E).mul(sqrt(float(1).sub(float(3).div(rc)))).div(float(1).sub(omega.mul(turn.div(E)))).toVar();
          const kelvin = float(DISK_KELVIN / PEAK).mul(pow(rc, -0.75)).mul(pow(max(float(1).sub(sqrt(float(DISK_INNER).div(rc))), 1e-4), 0.25));
          // streaks that move with the gas: drawn in, only to show which way and how fast it turns
          const a = (atan(position.z.negate(), position.x) as AnyNode).sub(omega.mul(u.time)).toVar();
          const streak = sin(a.mul(3).add(rc.mul(3.1))).mul(sin(a.mul(8).sub(rc.mul(1.7)))).mul(0.2).add(0.8);
          const cover = smoothstep(DISK_OUTER, DISK_OUTER * 0.7, rc).mul(smoothstep(DISK_INNER, DISK_INNER + 0.4, rc)).mul(0.94).mul(streak).toVar();
          light.addAssign(this.light(kelvin, max(shift, 1e-3)).mul(cover).mul(through));
          through.mulAssign(cover.oneMinus());
        },
      });
      const sky = path.sky.toVar();
      const foot = max(length(fwidth(sky)).mul(0.5), 1e-5);
      const shift = select((u.colour as AnyNode).add(u.brightness).greaterThan(0.5), D.div(max(path.E, 1e-6)), float(1));
      light.addAssign(starSky(this.table, sky, shift, foot, float(SKY_SOFT)).mul(path.seen).mul(through));
      return vec4(min(light, 4), 1);
    })() as AnyNode;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    return mesh;
  }

  /** `camera` turns on the axes of the eye: x towards the hole, y up, z to the right. */
  sync(sim: HoleSim, d: EyeDisplay, camera: THREE.PerspectiveCamera): void {
    const { u } = this;
    const x = sim.body.x;
    const out = unit(x);
    u.out.value.set(...out);
    u.r.value = norm(x);
    this.paths.set(norm(x), d.bending);
    this.warp.set(sim.beta(), true);
    u.time.value = (sim.stepIndex * HOLE_DT) % 1e5;
    u.disk.value = sim.disk ? 1 : 0;
    u.colour.value = d.colour ? 1 : 0;
    u.brightness.value = d.brightness ? 1 : 0;
    const axes = eyeAxes(x);
    const e = camera.matrixWorld.elements;
    const world = (a: number, b: number, c: number, k: number): [number, number, number] => axes[0].map((_, i) => k * (a * axes[0][i]! + b * axes[1][i]! + c * axes[2][i]!)) as [number, number, number];
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    u.right.value.set(...world(e[0]!, e[1]!, e[2]!, tan * camera.aspect));
    u.up.value.set(...world(e[4]!, e[5]!, e[6]!, tan));
    u.forward.value.set(...world(e[8]!, e[9]!, e[10]!, -1));
    this.clocks(sim, d, axes);
  }

  private clocks(sim: HoleSim, d: EyeDisplay, axes: [Vec3, Vec3, Vec3]): void {
    if (this.seenBy !== sim) {
      this.sight = new HoleSight(sim);
      this.seenBy = sim;
    }
    const keep = new Set<string>();
    const at: number[] = [];
    const color: number[] = [];
    const still = Math.log2(blackbodyXYZ(CLOCK_KELVIN)[1]);
    const beta = sim.beta();
    for (const i of sim.items) {
      const s = this.sight!.see(i);
      if (!s) continue;
      const own = aberrate(s.n, beta);
      const p = axes.map((a) => DOT_AT * dotOf(own, a)) as Vec3;
      const D = Math.min(1e3, Math.max(1e-3, s.D));
      const c = blackbodyColor(d.colour ? CLOCK_KELVIN * D : CLOCK_KELVIN);
      const stops = d.brightness ? Math.log2(Math.max(1e-300, blackbodyXYZ(CLOCK_KELVIN * D)[1])) - still : 0;
      const v = Math.min(1.6, 2 ** (Math.max(-60, stops) * CLOCK_SOFT));
      at.push(...p);
      color.push(...c.map((k) => k * v));
      const id = `clock-${i.id}`;
      const speed = s.D < 0.005 ? 'frozen' : `runs at ${(100 * s.D).toFixed(0)} %`;
      this.labels.set(id, p, `<b>${i.id}</b> ${fmtDuration(s.tau * sim.seconds())} · ${speed}`, { offsetY: 26 });
      keep.add(id);
    }
    this.dots.set(at, color);
    this.labels.prune(keep);
  }

  updateLabels(camera: THREE.Camera): void {
    this.labels.update(camera, this.width, this.height);
  }

  hideLabels(): void {
    this.labels.prune(new Set());
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  dispose(): void {
    this.labels.dispose();
    this.dots.dispose();
    this.dot.dispose();
    this.quad.geometry.dispose();
    (this.quad.material as THREE.Material).dispose();
    this.table.dispose();
    this.paths.dispose();
  }
}

/** Axes of the view at x: towards the hole, up, to the right. */
export function eyeAxes(x: Vec3): [Vec3, Vec3, Vec3] {
  const ahead = scale(unit(x), -1);
  const side = cross(ahead, [0, 1, 0]);
  const right = norm(side) > 1e-6 ? unit(side) : ([0, 0, 1] as Vec3);
  return [ahead, cross(right, ahead), right];
}
