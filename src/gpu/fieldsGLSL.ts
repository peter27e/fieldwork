import type { IUniform } from 'three';
import type { Constants, FieldSources } from '../physics/vectors/types';

export const MAX_FIELD_CHARGES = 16;
export const MAX_FIELD_WIRES = 8;

/**
 * Uniforms read by FIELD_GLSL. Everything that can be precomputed is precomputed in float64
 * by packFieldUniforms, so the shader only does the position-dependent arithmetic.
 */
export interface FieldUniforms {
  /** Per charge: xyz centre, w = q/(4π·ε₀). */
  fwChargePos: IUniform<Float32Array>;
  /** Per charge: x = a², y = 1/a², z = q/(8π·ε₀·a), w unused. */
  fwChargeShape: IUniform<Float32Array>;
  fwChargeCount: IUniform<number>;
  /** Per wire: xyz = point of the axis closest to the origin, w = a². */
  fwWirePoint: IUniform<Float32Array>;
  /** Per wire: xyz = unit direction, w = μ₀·I/(2π). */
  fwWireDir: IUniform<Float32Array>;
  fwWireCount: IUniform<number>;
  fwE0: IUniform<Float32Array>;
  fwB0: IUniform<Float32Array>;
  /** 1/c², for consumers that need γ = √(1 + |u|²/c²). */
  fwInvC2: IUniform<number>;
  [name: string]: IUniform;
}

export function createFieldUniforms(): FieldUniforms {
  return {
    fwChargePos: { value: new Float32Array(MAX_FIELD_CHARGES * 4) },
    fwChargeShape: { value: new Float32Array(MAX_FIELD_CHARGES * 4) },
    fwChargeCount: { value: 0 },
    fwWirePoint: { value: new Float32Array(MAX_FIELD_WIRES * 4) },
    fwWireDir: { value: new Float32Array(MAX_FIELD_WIRES * 4) },
    fwWireCount: { value: 0 },
    fwE0: { value: new Float32Array(3) },
    fwB0: { value: new Float32Array(3) },
    fwInvC2: { value: 1 },
  };
}

/**
 * Fills `u` from the sources (float64 → float32 once per uniform). Charges beyond
 * MAX_FIELD_CHARGES and wires beyond MAX_FIELD_WIRES are ignored; the scene model caps them.
 */
export function packFieldUniforms(src: FieldSources, k: Constants, u: FieldUniforms): void {
  const fourPiEps0 = 4 * Math.PI * k.eps0;
  const mu0 = 1 / (k.eps0 * k.c * k.c);
  const nq = Math.min(src.charges.length, MAX_FIELD_CHARGES);
  const cp = u.fwChargePos.value;
  const cs = u.fwChargeShape.value;
  for (let i = 0; i < nq; i++) {
    const c = src.charges[i]!;
    const a = Math.max(c.radius, 1e-6);
    cp[i * 4] = c.pos[0];
    cp[i * 4 + 1] = c.pos[1];
    cp[i * 4 + 2] = c.pos[2];
    cp[i * 4 + 3] = c.q / fourPiEps0;
    cs[i * 4] = a * a;
    cs[i * 4 + 1] = 1 / (a * a);
    cs[i * 4 + 2] = c.q / (2 * fourPiEps0 * a);
    cs[i * 4 + 3] = 0;
  }
  u.fwChargeCount.value = nq;

  const nw = Math.min(src.wires.length, MAX_FIELD_WIRES);
  const wp = u.fwWirePoint.value;
  const wd = u.fwWireDir.value;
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
    wp[i * 4] = w.point[0] - s * dx;
    wp[i * 4 + 1] = w.point[1] - s * dy;
    wp[i * 4 + 2] = w.point[2] - s * dz;
    wp[i * 4 + 3] = a * a;
    wd[i * 4] = dx;
    wd[i * 4 + 1] = dy;
    wd[i * 4 + 2] = dz;
    wd[i * 4 + 3] = (mu0 * w.current) / (2 * Math.PI);
  }
  u.fwWireCount.value = nw;

  u.fwE0.value.set(src.uniformE);
  u.fwB0.value.set(src.uniformB);
  u.fwInvC2.value = 1 / (k.c * k.c);
}

/**
 * GLSL ES 3.00 chunk: fieldE, fieldB, potential and fwInsideCharge.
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
 */
export const FIELD_GLSL = /* glsl */ `
#define FW_MAX_CHARGES ${MAX_FIELD_CHARGES}
#define FW_MAX_WIRES ${MAX_FIELD_WIRES}
uniform vec4 fwChargePos[FW_MAX_CHARGES];
uniform vec4 fwChargeShape[FW_MAX_CHARGES];
uniform int fwChargeCount;
uniform vec4 fwWirePoint[FW_MAX_WIRES];
uniform vec4 fwWireDir[FW_MAX_WIRES];
uniform int fwWireCount;
uniform vec3 fwE0;
uniform vec3 fwB0;
uniform float fwInvC2;

vec3 fieldE(vec3 p) {
  vec3 E = vec3(0.0);
  for (int i = 0; i < FW_MAX_CHARGES; ++i) {
    if (i >= fwChargeCount) break;
    vec3 d = p - fwChargePos[i].xyz;
    float ir = inversesqrt(max(dot(d, d), fwChargeShape[i].x));
    E += (fwChargePos[i].w * ir * ir * ir) * d;
  }
  return E + fwE0;
}

vec3 fieldB(vec3 p) {
  vec3 B = vec3(0.0);
  for (int i = 0; i < FW_MAX_WIRES; ++i) {
    if (i >= fwWireCount) break;
    vec3 c = cross(fwWireDir[i].xyz, p - fwWirePoint[i].xyz);
    B += (fwWireDir[i].w / max(dot(c, c), fwWirePoint[i].w)) * c;
  }
  return B + fwB0;
}

float potential(vec3 p) {
  float phi = 0.0;
  for (int i = 0; i < FW_MAX_CHARGES; ++i) {
    if (i >= fwChargeCount) break;
    vec3 d = p - fwChargePos[i].xyz;
    float r2 = dot(d, d);
    vec4 s = fwChargeShape[i];
    phi += r2 < s.x ? s.z * (3.0 - r2 * s.y) : fwChargePos[i].w * inversesqrt(r2);
  }
  return phi - dot(fwE0, p);
}

bool fwInsideCharge(vec3 p) {
  for (int i = 0; i < FW_MAX_CHARGES; ++i) {
    if (i >= fwChargeCount) break;
    vec3 d = p - fwChargePos[i].xyz;
    if (dot(d, d) < fwChargeShape[i].x) return true;
  }
  return false;
}
`;
