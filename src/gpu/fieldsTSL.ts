import * as THREE from 'three/webgpu';
import { Fn, Loop, bool, cross, dot, float, inverseSqrt, max, select, uniform, uniformArray, vec3 } from 'three/tsl';
import type { Constants, FieldSources } from '../physics/vectors/types';

export const MAX_FIELD_CHARGES = 16;
export const MAX_FIELD_WIRES = 8;

/** A TSL node of any type (the TSL typings track node types; the field functions accept any vec3 node). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/**
 * Uniform nodes read by fieldE, fieldB, potential and insideCharge. Everything that can be
 * precomputed is precomputed in float64 by packFieldUniforms, so the shader only does the
 * position-dependent arithmetic. Each consumer (sampler, beam, tracers) owns one set and passes it
 * to the field functions; the values are uploaded (rounded to float32) at every kernel run or draw.
 */
export interface FieldUniforms {
  /** Per charge: xyz centre, w = q/(4π·ε₀). `array` holds MAX_FIELD_CHARGES THREE.Vector4. */
  chargePos: THREE.UniformArrayNode<'vec4'>;
  /** Per charge: x = a², y = 1/a², z = q/(8π·ε₀·a), w unused. */
  chargeShape: THREE.UniformArrayNode<'vec4'>;
  chargeCount: THREE.UniformNode<'int', number>;
  /** Per wire: xyz = point of the axis closest to the origin, w = a². MAX_FIELD_WIRES THREE.Vector4. */
  wirePoint: THREE.UniformArrayNode<'vec4'>;
  /** Per wire: xyz = unit direction, w = μ₀·I/(2π). */
  wireDir: THREE.UniformArrayNode<'vec4'>;
  wireCount: THREE.UniformNode<'int', number>;
  E0: THREE.UniformNode<'vec3', THREE.Vector3>;
  B0: THREE.UniformNode<'vec3', THREE.Vector3>;
  /** 1/c², for consumers that need γ = √(1 + |u|²/c²). */
  invC2: THREE.UniformNode<'float', number>;
}

const vec4s = (n: number): THREE.Vector4[] => Array.from({ length: n }, () => new THREE.Vector4());

export function createFieldUniforms(): FieldUniforms {
  return {
    chargePos: uniformArray(vec4s(MAX_FIELD_CHARGES), 'vec4'),
    chargeShape: uniformArray(vec4s(MAX_FIELD_CHARGES), 'vec4'),
    chargeCount: uniform(0, 'int'),
    wirePoint: uniformArray(vec4s(MAX_FIELD_WIRES), 'vec4'),
    wireDir: uniformArray(vec4s(MAX_FIELD_WIRES), 'vec4'),
    wireCount: uniform(0, 'int'),
    E0: uniform(new THREE.Vector3()),
    B0: uniform(new THREE.Vector3()),
    invC2: uniform(1),
  };
}

/**
 * Fills `u` from the sources (float64; rounded to float32 once, on upload). Charges beyond
 * MAX_FIELD_CHARGES and wires beyond MAX_FIELD_WIRES are ignored; the scene model caps them.
 */
export function packFieldUniforms(src: FieldSources, k: Constants, u: FieldUniforms): void {
  const fourPiEps0 = 4 * Math.PI * k.eps0;
  const mu0 = 1 / (k.eps0 * k.c * k.c);
  const nq = Math.min(src.charges.length, MAX_FIELD_CHARGES);
  const cp = u.chargePos.array as THREE.Vector4[];
  const cs = u.chargeShape.array as THREE.Vector4[];
  for (let i = 0; i < nq; i++) {
    const c = src.charges[i]!;
    const a = Math.max(c.radius, 1e-6);
    cp[i]!.set(c.pos[0], c.pos[1], c.pos[2], c.q / fourPiEps0);
    cs[i]!.set(a * a, 1 / (a * a), c.q / (2 * fourPiEps0 * a), 0);
  }
  u.chargeCount.value = nq;

  const nw = Math.min(src.wires.length, MAX_FIELD_WIRES);
  const wp = u.wirePoint.array as THREE.Vector4[];
  const wd = u.wireDir.array as THREE.Vector4[];
  for (let i = 0; i < nw; i++) {
    const w = src.wires[i]!;
    const len = Math.hypot(w.dir[0], w.dir[1], w.dir[2]) || 1;
    const dx = w.dir[0] / len;
    const dy = w.dir[1] / len;
    const dz = w.dir[2] / len;
    // Move the anchor to the axis point nearest the origin, so |p − anchor| stays of the order of
    // the workspace and the cross product in the shader does not lose digits.
    const s = w.point[0] * dx + w.point[1] * dy + w.point[2] * dz;
    const a = Math.max(w.radius, 1e-6);
    wp[i]!.set(w.point[0] - s * dx, w.point[1] - s * dy, w.point[2] - s * dz, a * a);
    wd[i]!.set(dx, dy, dz, (mu0 * w.current) / (2 * Math.PI));
  }
  u.wireCount.value = nw;

  u.E0.value.set(src.uniformE[0], src.uniformE[1], src.uniformE[2]);
  u.B0.value.set(src.uniformB[0], src.uniformB[1], src.uniformB[2]);
  u.invC2.value = 1 / (k.c * k.c);
}

/*
 * The field library as TSL functions of a position node p (vec3, cm) and the consumer's uniforms.
 * Each returns a node and can be used inside any TSL Fn (compute kernels, vertex or fragment stages).
 *
 * Charge (uniform ball, radius a, R := max(r, a)):  E = q·d / (4π·ε₀·R³), d = p − centre.
 *   Outside this is Coulomb; inside it is q·d/(4π·ε₀·a³). Using max() keeps the code branch-free.
 *   φ = q/(4π·ε₀·r) outside, q·(3 − r²/a²)/(8π·ε₀·a) inside.
 * Wire (axis through w₀ with unit direction ŝ, current I, radius a):
 *   ŝ × d has length ρ and points along ŝ × ρ̂, so B = μ₀·I/(2π) · (ŝ × d) / max(ρ², a²),
 *   which is μ₀·I/(2π·ρ) outside and μ₀·I·ρ/(2π·a²) inside, with no ρ̂ to normalise and no
 *   subtraction of the parallel part (which would cancel catastrophically far along the wire).
 * Uniform fields add E₀, B₀ and −E₀·p to the potential.
 * All differences are taken relative to the source (p − centre), never between large absolute values.
 * The arithmetic and its order are those of the former GLSL library, operation for operation, so the
 * float32 error model (tests/gpu/errorModel.ts) applies unchanged: WGSL gives +, −, × correctly
 * rounded, x/y 2.5 ULP, inverseSqrt 2 ULP and sqrt as 1/inverseSqrt (WGSL spec, "Floating Point
 * Accuracy"), the same bounds as GLSL ES 3.00 §4.5.1 for highp.
 */

/** Electric field E(p): Σ charges + E₀. */
export function fieldE(p: AnyNode, u: FieldUniforms): AnyNode {
  return Fn(() => {
    const q = vec3(p).toVar();
    const E = vec3(0).toVar();
    Loop(u.chargeCount, ({ i }: { i: AnyNode }) => {
      const c: AnyNode = u.chargePos.element(i);
      const d = q.sub(c.xyz).toVar();
      const ir = inverseSqrt(max(dot(d, d), u.chargeShape.element(i).x)).toVar();
      E.addAssign(c.w.mul(ir).mul(ir).mul(ir).mul(d));
    });
    return E.add(u.E0);
  })();
}

/** Magnetic field B(p): Σ wires + B₀. */
export function fieldB(p: AnyNode, u: FieldUniforms): AnyNode {
  return Fn(() => {
    const q = vec3(p).toVar();
    const B = vec3(0).toVar();
    Loop(u.wireCount, ({ i }: { i: AnyNode }) => {
      const s: AnyNode = u.wireDir.element(i);
      const w: AnyNode = u.wirePoint.element(i);
      const c = cross(s.xyz, q.sub(w.xyz)).toVar();
      B.addAssign(s.w.div(max(dot(c, c), w.w)).mul(c));
    });
    return B.add(u.B0);
  })();
}

/** Electrostatic potential φ(p) (zero at infinity for the charges, −E₀·p for the uniform field). */
export function potential(p: AnyNode, u: FieldUniforms): AnyNode {
  return Fn(() => {
    const q = vec3(p).toVar();
    const phi = float(0).toVar();
    Loop(u.chargeCount, ({ i }: { i: AnyNode }) => {
      const c: AnyNode = u.chargePos.element(i);
      const d = q.sub(c.xyz).toVar();
      const r2 = dot(d, d).toVar();
      const s: AnyNode = u.chargeShape.element(i);
      // select() evaluates both branches. Outside (r² ≥ a²) max(r², a²) = r² exactly, so the value is
      // the GLSL library's; inside, the max only keeps inverseSqrt away from 0 at a centre (WGSL lets
      // a compiler assume no infinities), and that branch is discarded anyway.
      phi.addAssign(select(r2.lessThan(s.x), s.z.mul(float(3).sub(r2.mul(s.y))), c.w.mul(inverseSqrt(max(r2, s.x)))));
    });
    return phi.sub(dot(u.E0, q));
  })();
}

/** True inside any charge ball (|p − centre| < a). */
export function insideCharge(p: AnyNode, u: FieldUniforms): AnyNode {
  return Fn(() => {
    const q = vec3(p).toVar();
    const inside = bool(false).toVar();
    Loop(u.chargeCount, ({ i }: { i: AnyNode }) => {
      const d = q.sub(u.chargePos.element(i).xyz).toVar();
      inside.assign(inside.or(dot(d, d).lessThan(u.chargeShape.element(i).x)));
    });
    return inside;
  })();
}
