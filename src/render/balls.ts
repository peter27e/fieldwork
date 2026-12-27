import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraProjectionMatrix, clamp, dot, exp, fwidth, length, materialOpacity, max, modelViewMatrix, positionGeometry, pow, select, sqrt, uniform, varying, vec3, vec4,
} from 'three/tsl';
import { sphereOf, writeAttribute } from './buffers';

// TSL's node types do not follow arithmetic
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/**
 * Thousands of shaded balls, each one a square that faces the camera: perfectly round however near one comes, for two triangles each. Radii are lengths of the scene, so they grow with the group they are in.
 * With `glass` one sees only their rims, and through them.
 */
export class Balls {
  readonly object: THREE.Mesh;
  readonly material = new THREE.NodeMaterial();
  /** Factor on the brightness of all of them. */
  readonly light = uniform(1);
  /** They get darker with the distance from the origin of their group, to 1/e at this one. */
  readonly reach = uniform(1e9);
  private readonly geometry = new THREE.InstancedBufferGeometry();

  constructor({ glass = false } = {}) {
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.geometry.instanceCount = 0;
    const mat = this.material;
    mat.fog = mat.lights = false;
    if (glass) {
      mat.transparent = true;
      mat.depthWrite = false;
      mat.blending = THREE.AdditiveBlending;
    } else mat.alphaToCoverage = true; // smooth edges without sorting
    const place: AnyNode = attribute('ballPlace', 'vec4');
    const corner: AnyNode = (positionGeometry as AnyNode).xy;
    mat.vertexNode = Fn(() => {
      const view: AnyNode = (modelViewMatrix as AnyNode).mul(vec4(place.xyz, 1)).toVar();
      const r: AnyNode = place.w.mul(length((modelViewMatrix as AnyNode).mul(vec4(1, 0, 0, 0)).xyz)).toVar();
      view.xy.addAssign(corner.mul(r).mul(1.03)); // room for a soft edge
      const clip: AnyNode = (cameraProjectionMatrix as AnyNode).mul(view);
      return select(view.z.negate().greaterThan(r.mul(1.2)), clip, vec4(0, 0, 2, 1)); // the camera is in it
    })() as AnyNode;
    const q: AnyNode = varying(corner.mul(1.03));
    const near: AnyNode = varying(exp(dot(place.xyz, place.xyz).div((this.reach as AnyNode).mul(this.reach)).negate()));
    const base: AnyNode = varying(attribute('ballColor', 'vec3'));
    mat.fragmentNode = Fn(() => {
      const r = length(q).toVar();
      const edge = clamp(r.oneMinus().div(max(fwidth(r), 1e-6)).add(0.5), 0, 1).toVar();
      edge.lessThanEqual(0).discard();
      const z = sqrt(max(r.mul(r).oneMinus(), 0)).toVar();
      const n = vec3(q, z);
      const lamp = new THREE.Vector3(-0.5, 0.7, 0.62).normalize();
      const half = lamp.clone().add(new THREE.Vector3(0, 0, 1)).normalize();
      const rim = pow(z.oneMinus(), 2.6).toVar();
      const gloss = pow(max(dot(n, vec3(half.x, half.y, half.z)), 0), glass ? 220 : 60);
      const lit = glass
        ? base.mul(rim.mul(1.1).add(0.035)).add(gloss.mul(0.35))
        : base.mul(max(dot(n, vec3(lamp.x, lamp.y, lamp.z)), 0).mul(0.8).add(0.1)).add(vec3(0.3, 0.42, 1).mul(rim).mul(0.55)).add(gloss.mul(0.55));
      const color = lit.mul(this.light).mul(near);
      return glass ? vec4(color.mul(edge), 1) : vec4(color, edge.mul(materialOpacity));
    })() as AnyNode;
    this.object = new THREE.Mesh(this.geometry, mat);
    this.object.frustumCulled = false;
    this.object.raycast = () => {};
  }

  /** Per ball x, y, z and radius, and its linear colour. */
  set(places: ArrayLike<number>, colors: ArrayLike<number>): void {
    writeAttribute(this.geometry, 'ballPlace', places, 4, true);
    writeAttribute(this.geometry, 'ballColor', colors, 3, true);
    this.geometry.instanceCount = places.length / 4;
    this.geometry.boundingSphere ??= sphereOf([0, 0, 0]);
    this.object.visible = places.length > 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
