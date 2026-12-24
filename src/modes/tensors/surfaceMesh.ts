/**
 * The curved surface as a mesh. Points, normals and curvature come from `Surface.jet`, so the picture has no formulas of its own. Coloured by the curvature K, with the lines
 * of the coordinates u and v. While something is dragged a coarser mesh with a quarter of the points stands in.
 */
import * as THREE from 'three/webgpu';
import { Fn, abs, asin, atan, attribute, cameraPosition, clamp, dot, float, frontFacing, fwidth, int, length, max, mix, normalize, positionWorld, round, select, smoothstep, texture, uniform, varying, vec2, vec3 } from 'three/tsl';
import type { Vec3 } from '../../physics/core/vec3';
import type { Shape, Surface } from '../../physics/tensors/surface';
import { colormapTexture } from '../../render/colormapTexture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** The colours reach from −K_MAX to K_MAX; near 0 they are linear in K, beyond K_LINEAR logarithmic. */
export const K_MAX = 10;
const K_LINEAR = 0.1;
/** Place of a curvature on the colour map, 0 … 1. */
export const tint = (K: number): number => Math.min(1, Math.max(0, 0.5 + (0.5 * Math.asinh(K / K_LINEAR)) / Math.asinh(K_MAX / K_LINEAR)));

/** Lines of the coordinates every half unit, or every 15°. */
const GRID_FLAT = 0.5;
const GRID_ROUND = Math.PI / 12;

/** Base points of a mesh and its triangles; `n` points along the longer side, about n² in all. */
function layout(surface: Surface, n: number): { points: Vec3[]; index: number[] } {
  const { shape } = surface;
  const points: Vec3[] = [];
  const index: number[] = [];
  const patch = (nu: number, nv: number, at: (x: number, y: number) => Vec3): void => {
    const first = points.length;
    for (let k = 0; k <= nv; k++) for (let i = 0; i <= nu; i++) points.push(at(i / nu, k / nv));
    for (let k = 0; k < nv; k++) for (let i = 0; i < nu; i++) {
      const a = first + k * (nu + 1) + i;
      index.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
    }
  };
  if (shape.kind === 'torus') patch(Math.round(1.5 * n), Math.round(0.66 * n), (x, y) => surface.fromCoords(2 * Math.PI * x, 2 * Math.PI * y));
  else if (shape.kind === 'sphere') {
    // the six faces of a cube blown up: no crowding at the poles. (e, f, g) right-handed, so that the triangles face outwards
    for (let k = 0; k < 3; k++) for (const s of [1, -1]) {
      patch(Math.round(0.41 * n), Math.round(0.41 * n), (x, y) => {
        const p: Vec3 = [0, 0, 0];
        p[k] = s;
        p[(k + 1) % 3] = s * Math.tan((x - 0.5) * (Math.PI / 2));
        p[(k + 2) % 3] = Math.tan((y - 0.5) * (Math.PI / 2));
        return surface.onBase(p);
      });
    }
  } else patch(n, n, (x, y) => surface.fromCoords((2 * x - 1) * shape.half, (2 * y - 1) * shape.half));
  return { points, index };
}

class Level {
  readonly geometry = new THREE.BufferGeometry();
  private shape: Shape | null = null;
  private points: Vec3[] = [];

  constructor(private readonly n: number) {}

  update(surface: Surface): void {
    const g = this.geometry;
    if (this.shape !== surface.shape) {
      this.shape = surface.shape;
      const { points, index } = layout(surface, this.n);
      this.points = points;
      g.dispose(); // frees the old buffers
      g.setIndex(index);
      for (const [name, size] of [['position', 3], ['normal', 3], ['base', 3], ['tint', 1]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size * points.length), size));
      points.forEach((b, i) => (g.getAttribute('base') as THREE.BufferAttribute).setXYZ(i, ...b));
    }
    const [pos, nor, col] = ['position', 'normal', 'tint'].map((name) => g.getAttribute(name) as THREE.BufferAttribute) as [THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute];
    this.points.forEach((b, i) => {
      const j = surface.jet(b);
      pos.setXYZ(i, ...j.X);
      nor.setXYZ(i, ...j.n);
      col.setX(i, tint(j.K));
    });
    pos.needsUpdate = nor.needsUpdate = col.needsUpdate = true;
  }
}

export class SurfaceMesh {
  readonly object: THREE.Mesh;
  private readonly fine = new Level(200);
  private readonly coarse = new Level(100);
  private readonly material = new THREE.MeshBasicNodeMaterial();
  private readonly map = colormapTexture('diverging');
  private readonly kind = uniform(0, 'int');
  private readonly size = uniform(new THREE.Vector2(1, 1));
  private of = '';

  constructor() {
    const m = this.material;
    m.side = THREE.DoubleSide;
    m.polygonOffset = true; // behind the lines that lie on it
    m.polygonOffsetFactor = 1;
    m.polygonOffsetUnits = 1;
    m.colorNode = this.look();
    this.object = new THREE.Mesh(this.fine.geometry, m);
    this.object.frustumCulled = false;
  }

  private look(): AnyNode {
    const b: AnyNode = varying(attribute('base', 'vec3'));
    const n: AnyNode = varying(attribute('normal', 'vec3'));
    const t: AnyNode = varying(attribute('tint', 'float'));
    /** How much of a coordinate line covers this pixel: `off` its distance, `px` the size of a pixel, `gap` the distance to the next line. */
    const line = (off: AnyNode, px: AnyNode, gap: AnyNode): AnyNode => smoothstep(px.mul(0.15), px.mul(0.8), off).oneMinus().mul(smoothstep(px.mul(3), px.mul(9), gap));
    const beside = (q: AnyNode, step: number): AnyNode => abs(q.sub(round(q.div(step)).mul(step)));
    return Fn(() => {
      const px: AnyNode = (length as AnyNode)(fwidth(b)).toVar();
      const R: AnyNode = this.size.x;
      const r: AnyNode = this.size.y;
      const rho: AnyNode = length(b.xz).toVar();
      const u: AnyNode = atan(b.z.negate(), b.x);
      const v: AnyNode = select(this.kind.equal(int(1)), asin(clamp(b.y.div(R), -1, 1)), atan(b.y, rho.sub(R)));
      const flat: AnyNode = max(line(beside(b.x, GRID_FLAT), px, float(GRID_FLAT)), line(beside(b.z, GRID_FLAT), px, float(GRID_FLAT)));
      const round15: AnyNode = max(line(beside(u, GRID_ROUND).mul(rho), px, rho.mul(GRID_ROUND)), line(beside(v, GRID_ROUND).mul(r), px, r.mul(GRID_ROUND)));
      const grid: AnyNode = select(this.kind.equal(int(0)), flat, round15);
      // light from above and a little from the eye, so that the shape can be seen; the map beside it has the pure colours
      const up: AnyNode = (normalize as AnyNode)(select(frontFacing, n, n.negate())).toVar();
      const eye: AnyNode = normalize(cameraPosition.sub(positionWorld));
      const sky: AnyNode = dot(up, normalize(vec3(0.45, 1, 0.35)));
      const front: AnyNode = clamp(dot(up, eye), 0, 1);
      const light: AnyNode = sky.mul(0.5).add(0.5).mul(0.75).add(front.mul(0.35)).toVar();
      const base: AnyNode = (texture(this.map, vec2(t, 0.5)) as AnyNode).rgb.add(vec3(0.012, 0.016, 0.022)).mul(light);
      return mix(base, vec3(0.42, 0.5, 0.58), grid.mul(0.24));
    })();
  }

  /** `of`: changes whenever the ground does. */
  update(surface: Surface, of: number, live: boolean): void {
    const key = `${of} ${live}`;
    if (key === this.of) return;
    this.of = key;
    const level = live ? this.coarse : this.fine;
    level.update(surface);
    this.object.geometry = level.geometry;
    const { shape } = surface;
    this.kind.value = shape.kind === 'sphere' ? 1 : shape.kind === 'torus' ? 2 : 0;
    if (shape.kind === 'sphere') this.size.value.set(shape.R, shape.R);
    else if (shape.kind === 'torus') this.size.value.set(shape.R, shape.r);
  }

  dispose(): void {
    this.fine.geometry.dispose();
    this.coarse.geometry.dispose();
    this.material.dispose();
    this.map.dispose();
  }
}
