import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraProjectionMatrix, float, materialOpacity, modelViewMatrix, positionGeometry, screenDPR, select, texture, uniform, varying,
  vec3, vec4, viewportSize,
} from 'three/tsl';
import { sphereOf, writeAttribute } from './buffers';

/*
 * Dots of a given size. WebGPU draws points one pixel wide, so each dot is a square facing the screen: one instance
 * of a unit quad, sized in the vertex shader.
 */

/** A TSL node of any type (the TSL typings track node types; these helpers accept any). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

const CORNERS = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
const QUAD = [0, 1, 2, 0, 2, 3];

interface QuadSpec {
  /** Local position of the dot (vec3, vertex stage). */
  position: AnyNode;
  /** False hides the dot (bool, vertex stage). */
  visible?: AnyNode;
  /** Side of the square in device pixels, given the dot's view-space position. */
  size: (view: AnyNode) => AnyNode;
  /** Colour and alpha at `corner` ∈ [−1, 1]² of the square (vec4, fragment stage). */
  fragment: (corner: AnyNode) => AnyNode;
}

function quadMaterial(s: QuadSpec): THREE.NodeMaterial {
  const mat = new THREE.NodeMaterial();
  mat.depthWrite = false;
  mat.fog = false;
  mat.lights = false;
  const corner: AnyNode = positionGeometry.xy;
  mat.vertexNode = Fn(() => {
    const view: AnyNode = (modelViewMatrix as AnyNode).mul(vec4(s.position, 1)).toVar();
    const clip: AnyNode = (cameraProjectionMatrix as AnyNode).mul(view).toVar();
    // corner ±1 → ±size/2 px; clip space spans 2 over the viewport, so the factors of 2 cancel
    clip.xy.addAssign(corner.mul(s.size(view)).div(viewportSize).mul(clip.w));
    return s.visible ? select(s.visible, clip, vec4(0, 0, 2, 1)) : clip; // hidden: outside the clip volume
  })() as AnyNode;
  mat.fragmentNode = Fn(() => s.fragment(varying(corner)))() as AnyNode;
  return mat;
}

// ---------------------------------------------------------------- dots whose data live on the GPU

export interface SoftDotSpec {
  /** Per dot, from storage buffers (vertex stage): local position (vec3), alive (bool), linear RGB (vec3). */
  position: AnyNode;
  visible: AnyNode;
  color: AnyNode;
  /** Diameter in CSS pixels (float). */
  size: AnyNode;
  /** Factor on the colour (float). */
  intensity: AnyNode;
}

/** Round soft additive dots, alpha (1 − r²)². */
export function softDotMaterial(d: SoftDotSpec): THREE.NodeMaterial {
  const color: AnyNode = varying(d.color);
  const mat = quadMaterial({
    position: d.position,
    visible: d.visible,
    size: () => d.size.mul(screenDPR),
    fragment: (q) => {
      const r2: AnyNode = q.dot(q).toVar();
      r2.greaterThan(1).discard();
      const a = r2.oneMinus();
      return vec4(color.mul(d.intensity), a.mul(a));
    },
  });
  mat.transparent = true;
  mat.blending = THREE.AdditiveBlending;
  return mat;
}

/** The mesh for `softDotMaterial`: `count` instances, never culled or picked. */
export function softDotMesh(count: number, material: THREE.Material): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(CORNERS, 3));
  g.setIndex(QUAD);
  // Fixed bounds: the real positions live in a storage buffer (three needs a sphere for sorting).
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3);
  const mesh = new THREE.Mesh(g, material);
  setDotCount(mesh, count);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  return mesh;
}

/** Instances drawn per mesh. WebGPURenderer reads `count` on any mesh; the typings only know it on InstancedMesh. */
export function setDotCount(mesh: THREE.Mesh, count: number): void {
  (mesh as unknown as { count: number }).count = count;
}

// ---------------------------------------------------------------- dots whose data live on the CPU

const canvasSize = new THREE.Vector2();
/** Half the canvas height in CSS pixels. */
const halfHeight: AnyNode = uniform(1).onRenderUpdate(({ renderer }: AnyNode) => 0.5 * renderer.getSize(canvasSize).y);

export interface DotsOptions {
  /** Side in CSS pixels, or with `attenuate` in units that shrink with distance (see `Dots`). */
  size: number;
  attenuate?: boolean;
  /** Picture of one dot (its colour and alpha multiply the dot's); plain squares without it. Caller-owned. */
  map?: THREE.Texture;
  color?: THREE.ColorRepresentation;
  /** Colours come per dot through `set`. */
  vertexColors?: boolean;
  opacity?: number;
  transparent?: boolean;
  additive?: boolean;
}

/**
 * The stand-in for `THREE.Points` + `PointsMaterial`. With `attenuate`, a dot at view depth d is
 * size · (viewport height / 2) / d pixels wide, the rule of `PointsMaterial.sizeAttenuation`.
 * `material.opacity` fades all dots.
 */
export class Dots {
  readonly object: THREE.Mesh;
  readonly material: THREE.NodeMaterial;
  private geometry = new THREE.InstancedBufferGeometry();
  private vertexColors: boolean;

  constructor(o: DotsOptions) {
    this.vertexColors = o.vertexColors ?? false;
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(CORNERS, 3));
    this.geometry.setIndex(QUAD);
    this.geometry.instanceCount = 0;
    const px: AnyNode = float(o.size).mul(screenDPR);
    const tint: AnyNode = uniform(new THREE.Color(o.color ?? 0xffffff));
    const color: AnyNode = this.vertexColors ? varying(tint.mul(attribute('dotColor', 'vec3'))) : tint;
    this.material = quadMaterial({
      position: attribute('dotPosition', 'vec3'),
      size: (view) => (o.attenuate ? px.mul(halfHeight).div(view.z.negate()) : px),
      fragment: (q) => {
        const base: AnyNode = vec4(vec3(color), o.transparent || o.additive ? materialOpacity : 1);
        return o.map ? base.mul(texture(o.map, q.mul(0.5).add(0.5))) : base;
      },
    });
    this.material.transparent = o.transparent ?? o.additive ?? false;
    this.material.opacity = o.opacity ?? 1;
    if (o.additive) this.material.blending = THREE.AdditiveBlending;
    this.object = new THREE.Mesh(this.geometry, this.material);
    this.object.frustumCulled = false;
    this.object.raycast = () => {};
  }

  /** xyz (and with `vertexColors` linear rgb) of every dot. */
  set(positions: ArrayLike<number>, colors?: ArrayLike<number>): void {
    writeAttribute(this.geometry, 'dotPosition', positions, 3, true);
    if (this.vertexColors) writeAttribute(this.geometry, 'dotColor', colors!, 3, true);
    this.geometry.instanceCount = positions.length / 3;
    this.geometry.boundingSphere ??= sphereOf(positions);
    this.object.visible = positions.length > 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
