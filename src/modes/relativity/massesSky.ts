/**
 * What the eye sees between many masses: for every pixel the way of its light, bent by all of them to first order, back to the nearest body or to the stars far
 * away. So a star behind another one shows as two arcs, or as a ring when the three are in line.
 */
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, abs, asin, atan, clamp, cos, dFdx, dFdy, dot, float, fract, fwidth, int, length, max, min, normalize, positionGeometry, screenUV, select, sqrt, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import { lensBend, lensShift } from '../../gpu/weakLens';
import { blackbodyColor } from '../../physics/core/blackbody';
import { dot as dotOf, norm, normSq, normalize as unit, scale, sub, type Vec3 } from '../../physics/core/vec3';
import { clockRate, potential, type Mass } from '../../physics/relativity/weakField';
import { blackbodyTexture, starSky } from '../../render/starlight';
import { MAX_BODIES } from './sim/massesModel';
import type { MassesSim, Star } from './sim/massesSim';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export interface SkyDisplay {
  /** Lines on the sky, 10° apart. */
  grid: boolean;
  bending: boolean;
}

const SKY_SOFT = 0.4;
const PLANET: Vec3 = [0.3, 0.46, 0.72];
const SHIP: Vec3 = [0.75, 0.75, 0.78];
const GRID = (10 * Math.PI) / 180;
const vectors = (): THREE.Vector4[] => Array.from({ length: MAX_BODIES }, () => new THREE.Vector4());

export class MassesSky {
  readonly mesh: THREE.Mesh;
  private readonly table = blackbodyTexture();
  /** Relative to the eye, w = 2·G·M/c². */
  private readonly lens = vectors();
  /** Relative to the eye, w = radius; the nearest first. */
  private readonly body = vectors();
  /** Colour; w = 1 if it shines itself. */
  private readonly color = vectors();
  /** Direction to the star that lights a dark body. */
  private readonly lit = vectors();
  private readonly u = {
    right: uniform(new THREE.Vector3(1, 0, 0)),
    up: uniform(new THREE.Vector3(0, 1, 0)),
    forward: uniform(new THREE.Vector3(0, 0, -1)),
    lenses: uniform(0, 'int'),
    bodies: uniform(0, 'int'),
    shift: uniform(1),
    grid: uniform(0),
  };

  constructor() {
    this.mesh = this.build();
  }

  private build(): THREE.Mesh {
    const { u } = this;
    const mat = new THREE.NodeMaterial();
    mat.fog = false;
    mat.lights = false;
    mat.depthTest = false;
    mat.depthWrite = false;
    mat.vertexNode = vec4((positionGeometry as AnyNode).xy, 1, 1) as AnyNode;
    const [body, color, lit]: AnyNode[] = [this.body, this.color, this.lit].map((a) => uniformArray(a, 'vec4'));
    const masses = { at: uniformArray(this.lens, 'vec4'), count: u.lenses };
    mat.fragmentNode = Fn(() => {
      const q: AnyNode = (screenUV as AnyNode).mul(2).sub(1).mul(vec2(1, -1));
      const n = normalize((u.forward as AnyNode).add((u.right as AnyNode).mul(q.x)).add((u.up as AnyNode).mul(q.y))).toVar();
      const light = vec3(0).toVar();
      const through = float(1).toVar();
      const bent = lensBend(n, masses).toVar();
      (Loop as AnyNode)({ start: int(0), end: u.bodies, type: 'int', condition: '<', name: 'j' }, ({ j }: AnyNode) => {
        const { xyz: at, w: R } = body.element(j).toVar();
        const D = length(at).toVar();
        // from the way of the light at that distance to the middle of the body: first the straight way
        const across: AnyNode = at.sub(n.mul(dot(at, n))).toVar();
        const b: AnyNode = length(across).toVar();
        // Bodies the light cannot reach, however it is bent, are done. The jump of b at this border is at most D·w: with the factor 1.5 it lies so far from the body that this does
        // not blur the body's edge (b − R more than half of fwidth b), unless D·w is below half a pixel, where it does not show.
        If(b.sub(R).lessThan(D.mul(bent.w).mul(1.5)), () => {
          const shift = lensShift(n, D, masses).toVar();
          across.subAssign(shift.sub(n.mul(dot(shift, n))));
          b.assign(length(across));
        });
        // what lies behind the eye is not seen, unless the eye is inside the body
        const ahead = select(dot(at, n).greaterThan(0).or(D.lessThan(R)), float(1), float(0));
        const cover = clamp(R.sub(b).div(max(fwidth(b), 1e-6)).add(0.5), 0, 1).mul(ahead).mul(through).toVar();
        If(cover.greaterThan(0), () => {
          const deep = sqrt(max(R.mul(R).sub(b.mul(b)), 0)).div(R).toVar();
          const normal = across.div(R).add(n.mul(deep)).negate();
          const c = color.element(j).toVar();
          // a star is darker at its edge, where the light comes from higher, cooler layers; planets are lit by their star
          const bright = select(c.w.greaterThan(0.5), deep.mul(0.6).add(0.4), max(dot(normal, lit.element(j).xyz), 0).mul(0.95).add(0.05));
          light.addAssign(c.rgb.mul(bright).mul(cover));
          through.subAssign(cover);
        });
      });
      const sky = normalize(n.add(bent.xyz)).toVar();
      const foot = max(length(fwidth(sky)).mul(0.5), 1e-5).toVar();
      const stars = starSky(this.table, sky, u.shift, foot, float(SKY_SOFT)).toVar();
      If(u.grid.greaterThan(0), () => {
        const lat = asin(clamp(sky.y, -1, 1)).toVar();
        const away = (x: AnyNode): AnyNode => abs(fract(x.div(GRID).sub(0.5)).sub(0.5)).mul(GRID);
        // distance to the nearest line in pixels: each family by how fast its own angle changes on the screen, which a lens stretches differently in each direction
        const east = normalize(vec3(sky.z.negate(), 0, sky.x)).toVar();
        const across = abs(dot(dFdx(sky), east)).add(abs(dot(dFdy(sky), east)));
        const line = min(away(lat).div(max(fwidth(lat), 1e-7)), away(atan(sky.z, sky.x)).mul(cos(lat)).div(max(across, 1e-7)));
        stars.addAssign(vec3(0.16, 0.24, 0.36).mul(clamp(float(1.3).sub(line), 0, 1)).mul(u.grid));
      });
      light.addAssign(stars.mul(through));
      return vec4(min(light, 4), 1);
    })() as AnyNode;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    return mesh;
  }

  /** `camera` looks along the axes of the sim; its place is the sim's eye. */
  sync(sim: MassesSim, d: SkyDisplay, camera: THREE.PerspectiveCamera): void {
    const { u } = this;
    const c = sim.speedOfLight();
    const all = sim.bodies.map((b) => b.mass);
    const eyeRate = clockRate(sim.eye, [0, 0, 0], all, c) || 1;
    let k = 0;
    if (d.bending) for (const m of all) if (m.m > 0) this.lens[k++]!.set(...sub(m.x, sim.eye), (2 * m.m) / (c * c));
    u.lenses.value = k;
    const near = [...sim.bodies].sort((a, b) => norm(sub(a.mass.x, sim.eye)) - norm(sub(b.mass.x, sim.eye)));
    near.forEach((b, i) => {
      const { x, v, radius } = b.mass;
      this.body[i]!.set(...sub(x, sim.eye), radius);
      if (b.kelvin > 0) {
        // light climbs out of the star's own field and that of the others, and the star moves
        const D = surfaceRate(b.mass, all, c) / eyeRate / (1 + dotOf(v, unit(sub(x, sim.eye))) / c);
        this.color[i]!.set(...scale(blackbodyColor(b.kelvin * D), 1.15), 1);
      } else {
        const sun = brightest(b, sim.bodies);
        const tint = sun ? blackbodyColor(sun.kelvin) : ([0, 0, 0] as const);
        const own = b.mass.m > 0 ? PLANET : SHIP;
        this.color[i]!.set(own[0] * tint[0], own[1] * tint[1], own[2] * tint[2], 0);
        this.lit[i]!.set(...(sun ? unit(sub(sun.mass.x, x)) : ([0, 1, 0] as Vec3)), 0);
      }
    });
    u.bodies.value = near.length;
    u.shift.value = 1 / eyeRate;
    u.grid.value = d.grid ? 1 : 0;
    const e = camera.matrixWorld.elements;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const axis = (v: THREE.Vector3, at: number, s: number): void => void v.set(e[at]!, e[at + 1]!, e[at + 2]!).normalize().multiplyScalar(s);
    axis(u.right.value, 0, tan * camera.aspect);
    axis(u.up.value, 4, tan);
    axis(u.forward.value, 8, -1);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.table.dispose();
  }
}

/** Clock rate on the surface of a star. */
function surfaceRate(star: Mass, all: readonly Mass[], c: number): number {
  const phi = potential(star.x, all.filter((q) => q !== star)) - star.m / star.radius;
  return Math.sqrt(Math.max(0.01, 1 + (2 * phi - normSq(star.v)) / (c * c)));
}

/** The star that lights a body most: ∝ T⁴·R²/d². */
function brightest(b: Star, all: readonly Star[]): Star | null {
  let best: Star | null = null;
  let most = 0;
  for (const s of all) {
    const l = s === b ? 0 : (s.kelvin ** 4 * s.mass.radius ** 2) / Math.max(1e-9, normSq(sub(s.mass.x, b.mass.x)));
    if (l > most) [best, most] = [s, l];
  }
  return best;
}
