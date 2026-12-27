import * as THREE from 'three/webgpu';
import { Fn, dFdx, dFdy, float, instanceIndex, length, max, mod, normalize, positionGeometry, screenUV, smoothstep, uint, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { hashU32, rand01 } from '../gpu/gpgpu';
import { softDotMaterial, softDotMesh } from './dots';
import { blackbodyTexture, starSky } from './starlight';

/** Space around a scene: the star sky of Relativity, seen at rest, and specks of dust that stand still, so that one can see something fly. Decoration, both. */

// TSL's node types do not follow arithmetic
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export class Sky {
  readonly object: THREE.Mesh<THREE.PlaneGeometry, THREE.NodeMaterial>;
  /** For whatever reflects the sky. */
  readonly table = blackbodyTexture();
  /** Factor on the brightness, for a sky that comes and goes. */
  readonly light = uniform(1);
  private readonly u = { right: uniform(new THREE.Vector3()), up: uniform(new THREE.Vector3()), forward: uniform(new THREE.Vector3()) };

  /** `brightness` counts from the sky of Relativity; `fine` as in `starSky`. */
  constructor(brightness = 1, fine = 1) {
    const mat = new THREE.NodeMaterial();
    mat.fog = false;
    mat.lights = false;
    mat.depthTest = false;
    mat.depthWrite = false;
    mat.vertexNode = vec4((positionGeometry as AnyNode).xy, 1, 1) as AnyNode;
    mat.fragmentNode = Fn(() => {
      const q: AnyNode = (screenUV as AnyNode).mul(2).sub(1).mul(vec2(1, -1));
      const n = normalize((this.u.forward as AnyNode).add((this.u.right as AnyNode).mul(q.x)).add((this.u.up as AnyNode).mul(q.y))).toVar();
      const foot = max(length(dFdx(n)).max(length(dFdy(n))).mul(0.5), 1e-5);
      return vec4(starSky(this.table, n, float(1), foot, float(0.5), fine).mul(brightness).mul(this.light), 1);
    })() as AnyNode;
    this.object = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    this.object.frustumCulled = false;
    this.object.renderOrder = -10;
  }

  sync(camera: THREE.PerspectiveCamera): void {
    const e = camera.matrixWorld.elements;
    const p = camera.projectionMatrix.elements;
    const { right, up, forward } = this.u;
    right.value.set(e[0]!, e[1]!, e[2]!).divideScalar(p[0]!);
    up.value.set(e[4]!, e[5]!, e[6]!).divideScalar(p[5]!);
    // the picture may be shifted to one side
    forward.value.set(-e[8]!, -e[9]!, -e[10]!).addScaledVector(right.value, p[8]!).addScaledVector(up.value, p[9]!);
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
    this.table.dispose();
  }
}

/** Specks at fixed places of the world. Only a box around the eye is drawn; what leaves it on one side comes in on the other, faded out. */
export class Dust {
  readonly object: THREE.Mesh;
  private readonly material: THREE.NodeMaterial;
  private readonly centre = uniform(new THREE.Vector3());

  constructor(count: number, box: number, color: THREE.ColorRepresentation = '#9fb4e8') {
    const place: AnyNode = Fn(() => {
      const state = uint(hashU32((instanceIndex as AnyNode).add(uint(1)))).toVar();
      const p = vec3(rand01(state), rand01(state), rand01(state)).mul(box);
      const c: AnyNode = this.centre;
      return c.add(mod(p.sub(c), box)).sub(box / 2);
    })();
    const from: AnyNode = place.sub(this.centre);
    const far = length(from).div(box / 2);
    const own = float(hashU32((instanceIndex as AnyNode).add(uint(7919))).bitAnd(uint(255))).div(255);
    const c = new THREE.Color(color);
    this.material = softDotMaterial({
      position: place,
      visible: far.lessThan(1),
      color: vec3(c.r, c.g, c.b).mul(smoothstep(1, 0.55, far)).mul(own.mul(own).mul(0.75).add(0.1)),
      size: own.mul(1.6).add(1.6),
      intensity: float(1),
    });
    this.object = softDotMesh(count, this.material);
    this.object.renderOrder = -5;
  }

  sync(centre: THREE.Vector3): void {
    this.centre.value.copy(centre);
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.material.dispose();
  }
}
