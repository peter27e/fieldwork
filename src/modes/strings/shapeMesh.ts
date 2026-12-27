/**
 * The slice as a polished body. Its points lie in four dimensions; the shadow is made on the GPU, so turning it costs nothing. The light comes from the exact directions along the surface at every pixel, so the net may be coarse.
 * Colour: how far a point is out in the fourth direction, the one that the shadow leaves out.
 */
import {
  Fn, abs, attribute, cameraPosition, cameraWorldMatrix, cross, dFdx, dFdy, dot, exp, float, fract, fwidth, instanceIndex, length, max, mix, normalize, positionGeometry, positionWorld, pow, reflect, select, smoothstep, uniform, varying, vec3, vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { quinticNet } from '../../physics/strings/quintic';
import { starSky } from '../../render/starlight';
import { HIDDEN_COLORS, NEAR_COLOR } from './colors';

// TSL's node types do not follow arithmetic
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** The fourth direction in full colour, in units of z. */
const FULL = 1.05;
/** Lines on a piece, along x and along y. */
const LINES = [8, 4] as const;
/** What stands farther away is darker: by this factor e for each unit (world). */
export const DARKER = 0.13;

export class ShapeMesh {
  readonly object: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material = new THREE.NodeMaterial();
  private readonly indices: number;
  private readonly u = { cos: uniform(1), sin: uniform(0), first: uniform(1), others: uniform(1), far: uniform(0), front: uniform(0), lines: uniform(1) };

  /** `places`: where copies of it stand, three numbers each; the first is the one that can have a size of its own. */
  constructor(table: THREE.Texture, net: ReturnType<typeof quinticNet>, places: Float32Array) {
    const count = net.at.length / 2;
    const place = new Float32Array(3 * count);
    for (let i = 0; i < count; i++) place.set([net.at[2 * i]!, net.at[2 * i + 1]!, Math.floor(i / net.points)], 3 * i);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(place, 3));
    this.geometry.setAttribute('four', new THREE.BufferAttribute(new Float32Array(net.z), 4));
    this.geometry.setAttribute('middle', new THREE.InstancedBufferAttribute(places, 3));
    this.geometry.setIndex(new THREE.BufferAttribute(net.index.slice(), 1));
    this.geometry.instanceCount = places.length / 3;
    this.indices = net.indices;
    this.build(table);
    this.object = new THREE.Mesh(this.geometry, this.material);
    this.object.frustumCulled = false;
    this.object.raycast = () => {};
  }

  private build(table: THREE.Texture): void {
    const { u, material: mat } = this;
    mat.fog = mat.lights = false;
    mat.side = THREE.DoubleSide;
    // made here, not on the GPU: there sin and cos are only specified up to ±π, and the angle goes once round
    const [c, s]: [AnyNode, AnyNode] = [u.cos, u.sin];
    const shadow = (v: AnyNode): AnyNode => vec3(v.x, v.z, v.y.mul(c).add(v.w.mul(s)));
    const four: AnyNode = attribute('four', 'vec4');
    const size = select(instanceIndex.equal(0), u.first, u.others);
    mat.positionNode = shadow(four).mul(size).add(attribute('middle', 'vec3')) as AnyNode;
    const z: AnyNode = varying(four, 'vFour');
    const at: AnyNode = varying(positionGeometry, 'vAt');

    mat.fragmentNode = Fn(() => {
      const squared = (a: AnyNode): AnyNode => vec4(a.x.mul(a.x).sub(a.y.mul(a.y)), a.x.mul(a.y).mul(2), 0, 0).xy.toVar();
      const [p, q] = [squared(squared(z.xy)), squared(squared(z.zw))];
      // z₁⁴·dz₁ + z₂⁴·dz₂ = 0: this direction, and i times it
      const along = vec4(q.x.negate(), q.y.negate(), p.x, p.y).toVar();
      const n: AnyNode = normalize(cross(shadow(along), shadow(vec4(along.y.negate(), along.x, along.w.negate(), along.z)))).toVar();
      const from: AnyNode = (cameraPosition as AnyNode).sub(positionWorld);
      const eye: AnyNode = normalize(from).toVar();
      n.assign(select(dot(n, eye).lessThan(0), n.negate(), n));
      const facing = dot(n, eye).clamp(0, 1).toVar();
      const rim = pow(facing.oneMinus(), 3).toVar();

      const out = z.w.mul(c).sub(z.y.mul(s)).div(FULL).toVar();
      const [warm, cold, near] = [...HIDDEN_COLORS, NEAR_COLOR].map((h) => { const k = new THREE.Color(h); return vec3(k.r, k.g, k.b); }) as [AnyNode, AnyNode, AnyNode];
      const color = mix(near, select(out.greaterThan(0), warm, cold), smoothstep(0, 0.8, abs(out))).toVar();

      // two soft lamps that stay with the viewer
      const lamp = (x: number, y: number, d: number): AnyNode => { const l = new THREE.Vector3(x, y, d).normalize(); return normalize((cameraWorldMatrix as AnyNode).mul(vec4(l.x, l.y, l.z, 0)).xyz); };
      const [main, side] = [lamp(-0.55, 0.75, 0.55), lamp(0.8, -0.35, 0.3)];
      const mirrored = reflect(eye.negate(), n).toVar();
      const diffuse = max(dot(n, main), 0).mul(0.62).add(max(dot(n, side), 0).mul(0.16)).add(0.05);
      const gloss = pow(max(dot(mirrored, main), 0), 60).mul(1.1).add(pow(max(dot(mirrored, side), 0), 24).mul(0.12));
      const foot = max(length(dFdx(mirrored)).max(length(dFdy(mirrored))).mul(0.5), 1e-4);
      const sky = starSky(table, mirrored, float(1), foot).mul(rim.mul(1.2));

      // a pixel wide, and gone where they would be closer than a few pixels
      const line = (x: AnyNode, wide: number): AnyNode => {
        const px = fwidth(x).max(1e-5).toVar();
        return smoothstep(wide + 0.8, wide - 0.4, abs(fract(x.add(0.5)).sub(0.5)).div(px)).mul(smoothstep(0.35, 0.1, px));
      };
      const share = at.y.div(Math.PI / 2);
      const net = max(line(at.x.mul(LINES[0] / 2), 0.7), line(share.mul(LINES[1]), 0.7)).mul(0.16).toVar();
      const border = max(line(share, 1.2), line(at.x.add(1).div(2), 1.6)).mul(0.75);
      const drawn = max(net, border).mul(u.lines);

      const body = color.mul(diffuse).add(color.mul(rim).mul(0.55)).add(vec3(0.85, 0.9, 1).mul(gloss)).add(sky);
      const lit = mix(body, color.mul(0.35).add(vec3(0.75, 0.82, 1)), drawn);
      return vec4(lit.mul(mix(1, exp(length(from).sub(u.front).max(0).mul(-DARKER)), u.far)), 1);
    })() as AnyNode;
  }

  /** `alpha`: angle of the shadow (radians). `first`, `others`: sizes of the first copy and of the rest. `far`: 1 when copies farther away than `front` get darker. */
  sync(o: { alpha: number; pieces: number; first: number; others: number; far: number; front: number; lines: boolean }): void {
    const { u } = this;
    u.cos.value = Math.cos(o.alpha);
    u.sin.value = Math.sin(o.alpha);
    u.first.value = o.first;
    u.others.value = o.others;
    u.far.value = o.far;
    u.front.value = o.front;
    u.lines.value = o.lines ? 1 : 0;
    this.geometry.setDrawRange(0, o.pieces * this.indices);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
