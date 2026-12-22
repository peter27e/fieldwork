/** Many masses, first order in Φ/c² (docs/contracts/milestone4-physics.md). `m` is G·M. */
import { add, addScaled, dot, norm, normSq, scale, sub, type Vec3 } from '../core/vec3';

export interface Mass {
  x: Vec3;
  v: Vec3;
  m: number;
  radius: number;
}

/** Potential and pull (towards the middle, per distance) of a ball of mass 1 and radius R at distance d. */
const ballPotential = (d: number, R: number): number => (d >= R ? -1 / d : (-0.5 * (3 * R * R - d * d)) / R ** 3);
const ballPull = (d: number, R: number): number => (d >= R ? 1 / d ** 3 : 1 / R ** 3);

export function potential(p: Vec3, masses: readonly Mass[]): number {
  let phi = 0;
  for (const q of masses) phi += q.m * ballPotential(norm(sub(q.x, p)), q.radius);
  return phi;
}

export function gravity(p: Vec3, masses: readonly Mass[]): Vec3 {
  const g: Vec3 = [0, 0, 0];
  for (const q of masses) {
    const d = sub(q.x, p);
    const r = norm(d);
    if (r > 0) addScaled(g, d, q.m * ballPull(r, q.radius), g);
  }
  return g;
}

export function clockRate(p: Vec3, v: Vec3, masses: readonly Mass[], c: number): number {
  const phi = (2 * potential(p, masses)) / (c * c);
  const s = 1 + phi - ((1 - phi) * normSq(v)) / (c * c);
  return s > 0 ? Math.sqrt(s) : 0;
}

function kick(masses: Mass[], h: number): void {
  for (let i = 0; i < masses.length; i++) {
    const a = masses[i]!;
    for (let j = i + 1; j < masses.length; j++) {
      const b = masses[j]!;
      const d = sub(b.x, a.x);
      const r = norm(d);
      if (r === 0) continue;
      const k = h * ballPull(r, a.radius + b.radius);
      addScaled(a.v, d, k * b.m, a.v);
      addScaled(b.v, d, -k * a.m, b.v);
    }
  }
}

const drift = (masses: Mass[], h: number): void => {
  for (const q of masses) addScaled(q.x, q.v, h, q.x);
};

/** Forest and Ruth (1990). */
const THETA = 1 / (2 - Math.cbrt(2));

export function nbodyStep(masses: Mass[], dt: number): void {
  drift(masses, 0.5 * THETA * dt);
  kick(masses, THETA * dt);
  drift(masses, 0.5 * (1 - THETA) * dt);
  kick(masses, (1 - 2 * THETA) * dt);
  drift(masses, 0.5 * (1 - THETA) * dt);
  kick(masses, THETA * dt);
  drift(masses, 0.5 * THETA * dt);
}

export function totalEnergy(masses: readonly Mass[]): number {
  let e = 0;
  masses.forEach((a, i) => {
    e += 0.5 * a.m * normSq(a.v);
    for (let j = i + 1; j < masses.length; j++) {
      const b = masses[j]!;
      e += a.m * b.m * ballPotential(norm(sub(b.x, a.x)), a.radius + b.radius);
    }
  });
  return e;
}

export function totalMomentum(masses: readonly Mass[]): Vec3 {
  return masses.reduce<Vec3>((s, q) => addScaled(s, q.v, q.m), [0, 0, 0]);
}

export function totalAngularMomentum(masses: readonly Mass[]): Vec3 {
  return masses.reduce<Vec3>(
    (s, { x, v, m }) => add(s, scale([x[1] * v[2] - x[2] * v[1], x[2] * v[0] - x[0] * v[2], x[0] * v[1] - x[1] * v[0]], m)),
    [0, 0, 0],
  );
}

export function bend(x: Vec3, n: Vec3, masses: readonly Mass[], c: number): Vec3 {
  const out: Vec3 = [0, 0, 0];
  for (const q of masses) {
    const to = sub(q.x, x);
    const s = dot(to, n);
    const across = addScaled(to, n, -s);
    const b2 = normSq(across);
    if (b2 === 0) continue;
    const d = Math.sqrt(s * s + b2);
    // (1 + s/d)/b²; for a mass behind the eye written without the difference of nearly equal numbers
    const f = s < 0 ? 1 / (d * (d - s)) : (1 + s / d) / b2;
    addScaled(out, across, ((2 * q.m) / (c * c)) * f, out);
  }
  return out;
}

export function shiftAt(x: Vec3, n: Vec3, D: number, masses: readonly Mass[], c: number): Vec3 {
  const out: Vec3 = [0, 0, 0];
  for (const q of masses) {
    const to = sub(q.x, x);
    const s = dot(to, n);
    const across = addScaled(to, n, -s);
    const b2 = normSq(across);
    if (b2 === 0) continue;
    const d = Math.sqrt(s * s + b2);
    const dD = Math.sqrt((s - D) * (s - D) + b2);
    const rest = d - (D * s) / d;
    // (d_D − rest)/b², where rest may be close to d_D: then (d_D² − rest²)/(d_D + rest) with d_D² − rest² = D²b²/d²
    const f = rest > 0 ? (D * D) / (d * d * (dD + rest)) : (dD - rest) / b2;
    addScaled(out, across, ((2 * q.m) / (c * c)) * f, out);
  }
  return out;
}

export function einsteinAngle(m: number, c: number, dLens: number, dSource: number): number {
  return dSource > dLens && dLens > 0 ? Math.sqrt((((4 * m) / (c * c)) * (dSource - dLens)) / (dLens * dSource)) : 0;
}

export function traceLight(x: Vec3, n: Vec3, masses: readonly Mass[], c: number, length: number, steps: number): Vec3[] {
  const index = (p: Vec3): number => 1 - (2 * potential(p, masses)) / (c * c);
  const force = (p: Vec3): Vec3 => scale(gravity(p, masses), (2 * index(p)) / (c * c)); // ½∇(index²)
  const h = length / steps;
  const out: Vec3[] = [[...x]];
  let p: Vec3 = [...x];
  let k = scale(n, index(p));
  for (let i = 0; i < steps; i++) {
    // RK4 for p″ = force(p) (Nyström form of the classical scheme)
    const f1 = force(p);
    const f2 = force(addScaled(p, k, 0.5 * h));
    const f3 = force(addScaled(addScaled(p, k, 0.5 * h), f1, 0.25 * h * h));
    const f4 = force(addScaled(addScaled(p, k, h), f2, 0.5 * h * h));
    const sum = add(f1, add(f2, f3));
    p = addScaled(addScaled(p, k, h), sum, (h * h) / 6);
    k = addScaled(k, add(add(f1, f4), scale(add(f2, f3), 2)), h / 6);
    out.push(p);
  }
  return out;
}
