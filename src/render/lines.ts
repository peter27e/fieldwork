import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, attribute, cameraProjectionMatrix, clamp, float, materialOpacity, max, mix, mod, modelViewMatrix, normalize, positionGeometry, pow, screenDPR, select,
  uniform, varying, vec2, vec4, viewportSize,
} from 'three/tsl';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { sphereOf } from './buffers';

/** A TSL node of any type (the TSL typings track node types; these helpers accept any). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export interface FatLineOptions {
  width: number;
  dashed?: boolean;
  dashSize?: number;
  gapSize?: number;
  opacity?: number;
  additive?: boolean;
  /** For lines that lie on a surface: drawn this share of their distance closer to the camera. Their place on the screen stays the same. */
  nearer?: number;
  /** A soft light that fades out to both sides, instead of a band with edges. Where pieces overlap, the brightest one counts, so joints do not show. */
  glow?: boolean;
  /** For a picture of a fixed size (a render target): `width` counts in its pixels, whatever the screen. */
  pixels?: boolean;
  /** Nearer parts are drawn thicker: `width` holds at the distance given to `setDepth`. */
  deep?: boolean;
}

/**
 * Crisp screen-space-width line segments with per-vertex colour.
 * `positions` and `colors` hold two vertices per segment (xyz / rgb, linear colour).
 *
 * The shader is three's `LineMaterial` (screen-space part). Its WebGPU version, `Line2NodeMaterial`, does not fit: a
 * transparent line there copies the opaque scene behind it, so it wipes out other transparent things it crosses.
 */
export class FatLines {
  readonly object: THREE.Mesh;
  readonly material = new THREE.NodeMaterial();
  private geometry = new THREE.InstancedBufferGeometry();
  private width: THREE.UniformNode<'float', number>;
  private dashed: boolean;
  private readonly depth = uniform(1);
  /** Segments the buffers have room for. */
  private capacity = 0;

  constructor(opts: FatLineOptions) {
    this.width = uniform(opts.width);
    this.dashed = opts.dashed ?? false;
    const quad = new LineSegmentsGeometry(); // x = ±1 across the line; y = 0 … 1 along it, −1 and 2 at the end caps
    this.geometry.setAttribute('position', quad.getAttribute('position'));
    this.geometry.setIndex(quad.index);
    this.geometry.instanceCount = 0;
    this.buildMaterial(opts);
    this.object = new THREE.Mesh(this.geometry, this.material);
    this.object.frustumCulled = false;
    this.object.raycast = () => {};
    this.object.visible = false;
  }

  private buildMaterial(opts: FatLineOptions): void {
    const mat = this.material;
    mat.transparent = true;
    mat.depthWrite = false;
    mat.fog = false;
    mat.lights = false;
    mat.opacity = opts.opacity ?? 1;
    // The quads are built on screen and always face the camera. Three.js swaps front and back for a
    // mirrored parent (det < 0), which would cull every line under it.
    mat.side = THREE.DoubleSide;
    mat.forceSinglePass = true;
    if (opts.additive) mat.blending = THREE.AdditiveBlending;
    if (opts.glow) {
      mat.blending = THREE.CustomBlending;
      mat.blendEquation = mat.blendEquationAlpha = THREE.MaxEquation;
      mat.blendSrc = mat.blendSrcAlpha = mat.blendDst = mat.blendDstAlpha = THREE.OneFactor; // WebGPU takes no others with a maximum
    }

    const corner: AnyNode = positionGeometry;
    const atStart: AnyNode = corner.y.lessThan(0.5);
    const P: AnyNode = cameraProjectionMatrix;

    /** Where the segment s → e meets the near plane (s in front of the camera, e behind it). */
    const trimmed = (s: AnyNode, e: AnyNode): AnyNode => {
      const near = P.element(3).element(2).div(P.element(2).element(2)).negate();
      return vec4(mix(s.xyz, e.xyz, near.sub(s.z).div(e.z.sub(s.z))) as AnyNode, 1);
    };

    mat.vertexNode = Fn(() => {
      const start: AnyNode = (modelViewMatrix as AnyNode).mul(vec4(attribute('instanceStart', 'vec3'), 1)).toVar();
      const end: AnyNode = (modelViewMatrix as AnyNode).mul(vec4(attribute('instanceEnd', 'vec3'), 1)).toVar();
      if (opts.nearer) for (const p of [start, end]) p.xyz.mulAssign(1 - opts.nearer);
      // a segment that runs behind a perspective camera cannot be projected there: cut it at the near plane
      If(P.element(2).element(3).equal(-1), () => {
        If(start.z.lessThan(0).and(end.z.greaterThanEqual(0)), () => {
          end.assign(trimmed(start, end));
        }).ElseIf(end.z.lessThan(0).and(start.z.greaterThanEqual(0)), () => {
          start.assign(trimmed(end, start));
        });
      });
      const clipStart: AnyNode = P.mul(start).toVar();
      const clipEnd: AnyNode = P.mul(end).toVar();
      const aspect = viewportSize.x.div(viewportSize.y);
      const along: AnyNode = clipEnd.xy.div(clipEnd.w).sub(clipStart.xy.div(clipStart.w)).toVar();
      along.x.mulAssign(aspect);
      along.assign(normalize(along));
      const offset: AnyNode = vec2(along.y, along.x.negate()).mul(select(corner.x.lessThan(0), -1, 1)).toVar();
      offset.addAssign(along.mul(select(corner.y.lessThan(0), -1, select(corner.y.greaterThan(1), 1, 0))));
      offset.x.divAssign(aspect);
      // `width` · DPR² device pixels. The WebGL version measured DPR-scaled widths against the canvas height in CSS
      // pixels, so on a Retina screen its lines were DPR times their nominal width; that look is kept.
      offset.mulAssign((opts.pixels ? this.width : this.width.mul(screenDPR).mul(screenDPR)).div(viewportSize.y));
      const clip: AnyNode = select(atStart, clipStart, clipEnd).toVar();
      if (opts.deep) offset.mulAssign(clamp(this.depth.div(clip.w), 0.5, 2));
      clip.xy.addAssign(offset.mul(clip.w));
      return clip;
    })() as AnyNode;

    const color: AnyNode = varying(select(atStart, attribute('instanceColorStart', 'vec3'), attribute('instanceColorEnd', 'vec3')));
    // −1 … 1 along the segment, beyond ±1 in the end caps
    const cap: AnyNode = varying(vec2(corner.x, select(atStart, corner.y.sub(1), corner.y)));
    const distance: AnyNode = this.dashed ? varying(select(atStart, attribute('instanceDistanceStart', 'float'), attribute('instanceDistanceEnd', 'float'))) : null;
    const dash = opts.dashSize ?? 0.3;
    const period = dash + (opts.gapSize ?? 0.2);
    mat.fragmentNode = Fn(() => {
      const beyond: AnyNode = abs(cap.y).sub(1).toVar();
      if (opts.glow) {
        beyond.assign(max(beyond, 0));
        const f = max(cap.x.mul(cap.x).add(beyond.mul(beyond)).oneMinus(), 0);
        return vec4(color.mul(pow(f, 6)).mul(materialOpacity), 0);
      }
      if (this.dashed) {
        beyond.greaterThan(0).discard();
        mod(distance, float(period)).greaterThan(dash).discard();
      } else {
        beyond.greaterThan(0).and(cap.x.mul(cap.x).add(beyond.mul(beyond)).greaterThan(1)).discard(); // round ends
      }
      return vec4(color, materialOpacity);
    })() as AnyNode;
  }

  set(positions: Float32Array | number[], colors: Float32Array | number[]): void {
    const n = positions.length / 6;
    this.object.visible = n > 0;
    this.geometry.instanceCount = n;
    if (n === 0) return;
    if (n > this.capacity) this.grow(n);
    this.write('instanceStart', positions);
    this.write('instanceColorStart', colors);
    if (this.dashed) this.write('instanceDistanceStart', distances(positions));
    this.geometry.boundingSphere = sphereOf(positions);
  }

  setWidth(w: number): void {
    this.width.value = w;
  }

  /** The distance from the camera at which a `deep` line has its width. */
  setDepth(d: number): void {
    this.depth.value = d;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }

  /** New buffers with room for at least n segments; disposing the geometry frees the old ones. */
  private grow(n: number): void {
    this.capacity = Math.max(n, Math.ceil(1.5 * this.capacity));
    this.geometry.dispose();
    const pair = (start: string, end: string, itemSize: number): void => {
      const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(this.capacity * 2 * itemSize), 2 * itemSize, 1);
      this.geometry.setAttribute(start, new THREE.InterleavedBufferAttribute(buffer, itemSize, 0));
      this.geometry.setAttribute(end, new THREE.InterleavedBufferAttribute(buffer, itemSize, itemSize));
    };
    pair('instanceStart', 'instanceEnd', 3);
    pair('instanceColorStart', 'instanceColorEnd', 3);
    if (this.dashed) pair('instanceDistanceStart', 'instanceDistanceEnd', 1);
  }

  private write(name: string, data: ArrayLike<number>): void {
    const buffer = (this.geometry.getAttribute(name) as THREE.InterleavedBufferAttribute).data;
    (buffer.array as Float32Array).set(data);
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, data.length);
    buffer.needsUpdate = true;
  }
}

/** Running length at both ends of every segment, so dashes continue from one segment to the next. */
function distances(p: ArrayLike<number>): Float32Array {
  const out = new Float32Array(p.length / 3);
  let s = 0;
  for (let i = 0, j = 0; i + 5 < p.length; i += 6) {
    out[j++] = s;
    s += Math.hypot(p[i + 3]! - p[i]!, p[i + 4]! - p[i + 1]!, p[i + 5]! - p[i + 2]!);
    out[j++] = s;
  }
  return out;
}
