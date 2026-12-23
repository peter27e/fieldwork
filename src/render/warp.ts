import * as THREE from 'three/webgpu';
import { dot, float, length, mix, normalize, select, sqrt, uniform, vec3 } from 'three/tsl';
import type { Vec3 } from '../physics/core/vec3';
import { gammaOf } from '../physics/relativity/lorentz';

/**
 * The world as someone fast sees it (docs/plans/2026-12-23-relativity-design.md): a shader part for any mesh, not only the flight scene. Every vertex is moved to
 * where its light comes from in the observer's frame: `seenAt` and `retardedTime` of src/physics/relativity/lorentz.ts, which holds light travel time, contraction and aberration at
 * once. Positions are relative to the eye. Straight edges become curves, so what is long needs many vertices.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

export interface Warped {
  /** Where the point is drawn, relative to the eye, axes of the observer (a pure boost: not turned). */
  at: AnyNode;
  /** Where it was in the home frame when it sent the light (measured view: where it is at the observer's moment), relative to the eye now. */
  from: AnyNode;
}

export class Warp {
  /** Observer's velocity in the home frame over the speed of light. */
  readonly beta = uniform(new THREE.Vector3());
  /** γ, worked out in float64: near the speed of light 1 − β² has no digits left in float32. */
  private readonly gammaOfBeta = uniform(1);
  /** 1: what the eye sees. 0: what the observer measures, everything at one moment. */
  readonly seen = uniform(1);

  set(beta: Vec3, seen: boolean): void {
    this.beta.value.set(...beta);
    this.gammaOfBeta.value = gammaOf(beta);
    this.seen.value = seen ? 1 : 0;
  }

  private gamma(): AnyNode {
    return this.gammaOfBeta;
  }

  /** For a point at p (relative to the eye, home frame, now) that moves with velocity w over c. */
  place(p: AnyNode, w: AnyNode = vec3(0)): Warped {
    const beta: AnyNode = this.beta;
    const g = this.gamma().toVar();
    const k = g.mul(g).div(g.add(1)).toVar();
    // seen: |p + w·t| = −t. The two forms avoid the difference of nearly equal numbers.
    const a = float(1).sub(dot(w, w)).toVar();
    const pw = dot(p, w).toVar();
    const pp = dot(p, p).toVar();
    const root = sqrt(pw.mul(pw).add(a.mul(pp))).toVar();
    const light = select(pw.greaterThan(0), pp.negate().div(pw.add(root).max(1e-12)), pw.sub(root).div(a)).toVar();
    // measured: the moment t with t = β·(p + w·t)
    const same = dot(beta, p).div(float(1).sub(dot(beta, w))).toVar();
    const t = select((this.seen as AnyNode).greaterThan(0.5), light, same).toVar();
    const from = p.add(w.mul(t)).toVar();
    return { at: from.add(beta.mul(k.mul(dot(beta, from)).sub(g.mul(t)))), from };
  }

  /** Received over sent frequency for light from `from` (as in `Warped`), sent by something that moves with w. 1 in the measured view. */
  shift(from: AnyNode, w: AnyNode = vec3(0)): AnyNode {
    const n = from.div(length(from).max(1e-9)).toVar();
    const d = this.gamma().mul(dot(this.beta as AnyNode, n).add(1)).mul(sqrt(float(1).sub(dot(w, w)))).div(dot(w, n).add(1));
    return mix(float(1), d, this.seen);
  }

  /** The direction on the sky, home frame, that is drawn in direction n (unit vector). */
  skyAt(n: AnyNode): AnyNode {
    const beta: AnyNode = this.beta;
    const g = this.gamma().toVar();
    const k = g.mul(g).div(g.add(1));
    return normalize(n.add(beta.mul(k.mul(dot(beta, n)).sub(g.mul(this.seen)))));
  }
}
