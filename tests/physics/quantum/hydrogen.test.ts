import { describe, expect, it } from 'vitest';
import { gaussLegendre } from '../../../src/physics/core/quadrature';
import type { Vec3 } from '../../../src/physics/core/vec3';
import {
  dipole,
  hydrogenEnergy,
  meanEnergy,
  meanPosition,
  normaliseComponents,
  orbital,
  radial,
  sphericalHarmonic,
  superposition,
  type Component,
} from '../../../src/physics/quantum/hydrogen';
import { EPS, expectNear, expectVecNear, mulberry32, randomUnitVector, uniform } from '../helpers';

type C = [number, number];
interface State { n: number; l: number; m: number }

// ---------------------------------------------------------------- independent reference functions

const fact = (k: number): number => (k <= 1 ? 1 : k * fact(k - 1));
const binom = (a: number, b: number): number => fact(a) / (fact(b) * fact(a - b));

/**
 * R_nl from the explicit sum of the associated Laguerre polynomial L_k^α(x) = Σ (−1)^j C(k+α, k−j) x^j/j!.
 * `scale` is the same sum with all signs positive: it bounds the size of the terms that cancel, so the
 * rounding error of any evaluation of this polynomial is a small multiple of ε·scale.
 */
function radialRef(n: number, l: number, r: number): { value: number; scale: number } {
  const k = n - l - 1;
  const x = (2 * r) / n;
  const pre = Math.sqrt((2 / n) ** 3 * (fact(k) / (2 * n * fact(n + l)))) * Math.exp(-r / n) * x ** l;
  let s = 0;
  let a = 0;
  for (let j = 0; j <= k; j++) {
    const term = (binom(k + 2 * l + 1, k - j) * x ** j) / fact(j);
    s += j % 2 === 0 ? term : -term;
    a += term;
  }
  return { value: pre * s, scale: pre * a };
}

/**
 * Rounding allowance for one radial value: at most 7 terms with about 8 operations each plus 6 additions,
 * the exponential with argument up to 21 (relative error 21ε), twice (reference and solver): below 128ε·scale.
 */
const RAD = 128 * EPS;

const closedRadial: [number, number, (r: number) => number][] = [
  [1, 0, (r) => 2 * Math.exp(-r)],
  [2, 0, (r) => Math.SQRT1_2 * (1 - r / 2) * Math.exp(-r / 2)],
  [2, 1, (r) => (r / Math.sqrt(24)) * Math.exp(-r / 2)],
  [3, 0, (r) => (2 / (3 * Math.sqrt(3))) * (1 - (2 * r) / 3 + (2 * r * r) / 27) * Math.exp(-r / 3)],
  [3, 1, (r) => (8 / (27 * Math.sqrt(6))) * (1 - r / 6) * r * Math.exp(-r / 3)],
  [3, 2, (r) => (4 / (81 * Math.sqrt(30))) * r * r * Math.exp(-r / 3)],
];

/**
 * Y_lm from the explicit Legendre sum: P_l(x) = 2^(−l) Σ (−1)^k C(l,k) C(2l−2k, l) x^(l−2k), differentiated m times,
 * times sin^m θ, with the Condon–Shortley sign (−1)^m for m > 0; Y_{l,−m} = (−1)^m conj(Y_lm).
 */
function yRef(l: number, m: number, dir: Vec3): C {
  const rxy = Math.hypot(dir[0], dir[1]);
  const r = Math.hypot(rxy, dir[2]);
  const c = r === 0 ? 1 : dir[2] / r;
  const s = r === 0 ? 0 : rxy / r;
  const phi = Math.atan2(dir[1], dir[0]);
  const am = Math.abs(m);
  let d = 0;
  for (let k = 0; 2 * k <= l - am; k++) {
    const p = l - 2 * k;
    d += (k % 2 === 0 ? 1 : -1) * binom(l, k) * binom(2 * l - 2 * k, l) * (fact(p) / fact(p - am)) * c ** (p - am);
  }
  const N = Math.sqrt(((2 * l + 1) / (4 * Math.PI)) * (fact(l - am) / fact(l + am)));
  const sign = m > 0 && am % 2 === 1 ? -1 : 1;
  const v = (sign * N * s ** am * d) / 2 ** l;
  return [v * Math.cos(m * phi), v * Math.sin(m * phi)];
}

function orbitalRef(st: State, p: Vec3): C {
  const R = radialRef(st.n, st.l, Math.hypot(...p)).value;
  const y = yRef(st.l, st.m, p);
  return [R * y[0], R * y[1]];
}

// ---------------------------------------------------------------- quadrature

/**
 * Composite Gauss–Legendre on [0, rMax], panels doubling in width, 24 points each: exact to degree 47 per panel, so for
 * these polynomial·exponential integrands (decay rate ≤ 2, panel width 1 near the origin) the error is below roundoff.
 * R²r² for n ≤ 7 at r = 45n is below 1e-15·e^(−…) (x = 2r/n = 90: x^14·e^(−90) / norm < 1e-18), so the cut-off is negligible.
 */
function radialRule(rMax: number): { r: number[]; w: number[] } {
  const { nodes, weights } = gaussLegendre(24);
  const r: number[] = [];
  const w: number[] = [];
  for (let a = 0, b = 1; a < rMax; a = b, b = Math.min(2 * b, rMax)) {
    for (let i = 0; i < nodes.length; i++) {
      r.push((a + b) / 2 + ((b - a) / 2) * nodes[i]);
      w.push(((b - a) / 2) * weights[i]);
    }
  }
  return { r, w };
}

/** Gauss–Legendre in cos θ and uniform in φ: exact for spherical polynomials of degree ≤ min(2nT − 1, nP − 1). */
function sphereRule(nT: number, nP: number): { d: Vec3[]; w: number[] } {
  const { nodes, weights } = gaussLegendre(nT);
  const d: Vec3[] = [];
  const w: number[] = [];
  for (let i = 0; i < nT; i++) {
    const s = Math.sqrt(1 - nodes[i] ** 2);
    for (let j = 0; j < nP; j++) {
      const phi = (2 * Math.PI * (j + 0.3)) / nP;
      d.push([s * Math.cos(phi), s * Math.sin(phi), nodes[i]]);
      w.push((weights[i] * 2 * Math.PI) / nP);
    }
  }
  return { d, w };
}

/** Turns the whole sphere rule about a skew axis so it is not lined up with +z; the exactness degree is unchanged. */
function tilt(v: Vec3): Vec3 {
  const a = 0.7;
  const b = 1.1;
  const [x, y, z] = v;
  const y1 = Math.cos(a) * y - Math.sin(a) * z;
  const z1 = Math.sin(a) * y + Math.cos(a) * z;
  return [Math.cos(b) * x + Math.sin(b) * z1, y1, -Math.sin(b) * x + Math.cos(b) * z1];
}

const statesUpTo = (nMax: number): State[] => {
  const out: State[] = [];
  for (let n = 1; n <= nMax; n++) for (let l = 0; l < n; l++) for (let m = -l; m <= l; m++) out.push({ n, l, m });
  return out;
};
const label = (s: State): string => `(${s.n},${s.l},${s.m})`;
const meanR = (n: number, l: number): number => (3 * n * n - l * (l + 1)) / 2;

// ---------------------------------------------------------------- tests

describe('hydrogen: energies', () => {
  it('E_n = −1/(2n²) for n = 1…7', () => {
    for (let n = 1; n <= 7; n++) expectNear(hydrogenEnergy(n), -0.5 / (n * n), 2 * EPS, `E_${n}`);
  });
});

describe('hydrogen: radial functions', () => {
  it('match the closed forms for 1s, 2s, 2p, 3s, 3p, 3d', () => {
    for (const [n, l, f] of closedRadial) {
      for (const r of [0, 0.01, 0.5, 1, 2, 3.7, 6, 10, 17, 25]) {
        expectNear(radial(n, l, r), f(r), RAD * radialRef(n, l, r).scale, `R_${n}${l}(${r})`);
      }
    }
  });

  it('match the explicit Laguerre sum for every (n, l) up to n = 7', () => {
    for (let n = 1; n <= 7; n++) {
      for (let l = 0; l < n; l++) {
        for (let i = 0; i <= 60; i++) {
          const r = (3 * n * n * i) / 60;
          const ref = radialRef(n, l, r);
          expectNear(radial(n, l, r), ref.value, RAD * ref.scale, `R_${n}${l}(${r})`);
        }
      }
    }
  });

  it('are positive just outside the origin and behave as r^l there', () => {
    for (let n = 1; n <= 7; n++) {
      for (let l = 0; l < n; l++) {
        const r = 1e-5;
        const v = radial(n, l, r);
        expect(v, `R_${n}${l} near 0`).toBeGreaterThan(0);
        // R(2r)/R(r) = 2^l·(1 + O(r)); the first-order coefficient is at most n − l − 1 + 1 ≤ 7.
        expectNear(radial(n, l, 2 * r) / v, 2 ** l, 2 ** l * 10 * r, `power of r for ${n}${l}`);
      }
    }
  });

  it('have exactly n − l − 1 nodes', () => {
    for (let n = 1; n <= 7; n++) {
      for (let l = 0; l < n; l++) {
        // All nodes lie below r = 2n² (Laguerre zeros are below 4n in x = 2r/n); their spacing is well above 0.02.
        let changes = 0;
        let prev = radial(n, l, 0.005);
        for (let r = 0.025; r < 2 * n * n + 5; r += 0.02) {
          const v = radial(n, l, r);
          if (v * prev < 0) changes++;
          if (v !== 0) prev = v;
        }
        expect(changes, `nodes of R_${n}${l}`).toBe(n - l - 1);
      }
    }
  });

  it('are normalised, orthogonal at equal l, and have ⟨r⟩ = ½(3n² − l(l+1))', () => {
    const { r, w } = radialRule(45 * 7);
    for (let l = 0; l < 7; l++) {
      const vals: number[][] = [];
      const errs: number[][] = [];
      for (let n = l + 1; n <= 7; n++) {
        vals.push(r.map((x) => radial(n, l, x)));
        errs.push(r.map((x) => RAD * radialRef(n, l, x).scale));
      }
      for (let a = 0; a < vals.length; a++) {
        for (let b = 0; b <= a; b++) {
          let s = 0;
          let s1 = 0;
          let tol = 0;
          let tol1 = 0;
          for (let i = 0; i < r.length; i++) {
            const q = w[i] * r[i] * r[i];
            const f = q * vals[a][i] * vals[b][i];
            const e = q * (Math.abs(vals[a][i]) * errs[b][i] + Math.abs(vals[b][i]) * errs[a][i]);
            s += f;
            s1 += f * r[i];
            // Propagated rounding of the two factors plus one rounding per addition of the running sum.
            tol += e + r.length * EPS * Math.abs(f);
            tol1 += e * r[i] + r.length * EPS * Math.abs(f * r[i]);
          }
          const n = l + 1 + a;
          expectNear(s, a === b ? 1 : 0, tol + 4 * EPS, `∫R_${n}${l}·R_${l + 1 + b}${l}`);
          if (a === b) expectNear(s1, meanR(n, l), tol1 + 4 * EPS * meanR(n, l), `⟨r⟩ of ${n}${l}`);
        }
      }
    }
  });
});

const closedY: [number, number, (c: number, s: number) => number][] = [
  [0, 0, () => Math.sqrt(1 / (4 * Math.PI))],
  [1, 0, (c) => Math.sqrt(3 / (4 * Math.PI)) * c],
  [1, 1, (_c, s) => -Math.sqrt(3 / (8 * Math.PI)) * s],
  [2, 0, (c) => Math.sqrt(5 / (16 * Math.PI)) * (3 * c * c - 1)],
  [2, 1, (c, s) => -Math.sqrt(15 / (8 * Math.PI)) * s * c],
  [2, 2, (_c, s) => Math.sqrt(15 / (32 * Math.PI)) * s * s],
  [3, 0, (c) => Math.sqrt(7 / (16 * Math.PI)) * (5 * c * c * c - 3 * c)],
  [3, 1, (c, s) => -Math.sqrt(21 / (64 * Math.PI)) * s * (5 * c * c - 1)],
  [3, 2, (c, s) => Math.sqrt(105 / (32 * Math.PI)) * s * s * c],
  [3, 3, (_c, s) => -Math.sqrt(35 / (64 * Math.PI)) * s * s * s],
];

describe('hydrogen: spherical harmonics', () => {
  const rand = mulberry32(31);
  const dirs = Array.from({ length: 30 }, () => ({
    theta: uniform(rand, 0.05, Math.PI - 0.05),
    phi: uniform(rand, -Math.PI, Math.PI),
  }));
  const vec = (theta: number, phi: number): Vec3 => [
    Math.sin(theta) * Math.cos(phi),
    Math.sin(theta) * Math.sin(phi),
    Math.cos(theta),
  ];
  // Direction (about 4ε), a polynomial of degree ≤ 3 with slope below 6, prefactor and e^(imφ): below 64ε.
  const Y_TOL = 64 * EPS;

  it('match the closed forms for l ≤ 3, with the Condon–Shortley phase', () => {
    for (const { theta, phi } of dirs) {
      for (const [l, m, f] of closedY) {
        const v = f(Math.cos(theta), Math.sin(theta));
        expectVecNear(sphericalHarmonic(l, m, vec(theta, phi)), [v * Math.cos(m * phi), v * Math.sin(m * phi)], Y_TOL, `Y_${l},${m}`);
      }
    }
  });

  it('match the explicit Legendre sum for l ≤ 6 and obey Y_{l,−m} = (−1)^m·conj(Y_lm)', () => {
    for (const { theta, phi } of dirs) {
      const d = vec(theta, phi);
      for (let l = 0; l <= 6; l++) {
        for (let m = -l; m <= l; m++) {
          // l = 6 has Legendre terms of size up to about 100 that cancel: 1024ε.
          expectVecNear(sphericalHarmonic(l, m, d), yRef(l, m, d), 1024 * EPS, `Y_${l},${m}`);
          const p = sphericalHarmonic(l, m, d);
          const q = sphericalHarmonic(l, -m, d);
          const sg = Math.abs(m) % 2 === 0 ? 1 : -1;
          expectVecNear(q, [sg * p[0], -sg * p[1]], 128 * EPS, `conjugation ${l},${m}`);
        }
      }
    }
  });

  it('satisfy the addition theorem Σ_m |Y_lm|² = (2l+1)/4π', () => {
    for (const { theta, phi } of dirs) {
      for (let l = 0; l <= 6; l++) {
        let s = 0;
        for (let m = -l; m <= l; m++) {
          const [a, b] = sphericalHarmonic(l, m, vec(theta, phi));
          s += a * a + b * b;
        }
        const want = (2 * l + 1) / (4 * Math.PI);
        // Each |Y|² has relative error ≲ 64ε (values) and the sum has 13 terms.
        expectNear(s, want, 256 * EPS * want, `addition theorem l = ${l}`);
      }
    }
  });

  it('are orthonormal on the sphere (l ≤ 6)', () => {
    const q = sphereRule(8, 16); // degree 15 ≥ 12, so exact
    const lm: [number, number][] = [];
    for (let l = 0; l <= 6; l++) for (let m = -l; m <= l; m++) lm.push([l, m]);
    const vals = lm.map(([l, m]) => q.d.map((d) => sphericalHarmonic(l, m, tilt(d))));
    for (let a = 0; a < lm.length; a++) {
      for (let b = 0; b <= a; b++) {
        let re = 0;
        let im = 0;
        for (let i = 0; i < q.w.length; i++) {
          const [ar, ai] = vals[a][i];
          const [br, bi] = vals[b][i];
          re += q.w[i] * (ar * br + ai * bi);
          im += q.w[i] * (ar * bi - ai * br);
        }
        // 128 additions (128ε) plus two factors of relative error ≲ 512ε each on an integral bounded by 1.
        expectVecNear([re, im], [a === b ? 1 : 0, 0], 1200 * EPS, `⟨Y ${lm[a]}|Y ${lm[b]}⟩`);
      }
    }
  });

  it('behave at the poles, at the origin and for a direction of any length', () => {
    for (let l = 0; l <= 6; l++) {
      for (let m = -l; m <= l; m++) {
        const top = m === 0 ? Math.sqrt((2 * l + 1) / (4 * Math.PI)) : 0;
        // sin(π) evaluates to 1.2e-16 if an angle is used, hence a few ε instead of exact zero.
        expectVecNear(sphericalHarmonic(l, m, [0, 0, 1]), [top, 0], 16 * EPS, `north ${l},${m}`);
        expectVecNear(sphericalHarmonic(l, m, [0, 0, -1]), [l % 2 === 0 ? top : -top, 0], 16 * EPS, `south ${l},${m}`);
        expectVecNear(sphericalHarmonic(l, m, [0, 0, 0]), [top, 0], 16 * EPS, `origin ${l},${m}`);
        const d: Vec3 = [0.3, -0.5, 0.8];
        const unit = sphericalHarmonic(l, m, d);
        for (const k of [1e-8, 7, 1e8]) {
          expectVecNear(sphericalHarmonic(l, m, [k * d[0], k * d[1], k * d[2]]), unit, 256 * EPS, `scale ${k} of ${l},${m}`);
        }
      }
    }
  });
});

describe('hydrogen: orbitals', () => {
  it('are R_nl·Y_lm, including at the origin', () => {
    const rand = mulberry32(5);
    for (const s of statesUpTo(7)) {
      for (let i = 0; i < 4; i++) {
        const u = randomUnitVector(rand);
        const r = uniform(rand, 0.1, 1.5 * s.n * s.n);
        const p: Vec3 = [r * u[0], r * u[1], r * u[2]];
        // Radial rounding allowance plus the angular one (1024ε on values of size below 1.2).
        const tol = 2 * radialRef(s.n, s.l, r).scale * (RAD + 1024 * EPS);
        expectVecNear(orbital(s.n, s.l, s.m, p), orbitalRef(s, p), tol, `ψ ${label(s)}`);
      }
      const at0 = s.l === 0 ? radialRef(s.n, 0, 0).value / Math.sqrt(4 * Math.PI) : 0;
      expectVecNear(orbital(s.n, s.l, s.m, [0, 0, 0]), [at0, 0], RAD * radialRef(s.n, s.l, 0).scale, `ψ(0) ${label(s)}`);
    }
  });

  it('are orthonormal by a 3D quadrature', () => {
    const set: State[] = [
      ...statesUpTo(3),
      { n: 4, l: 3, m: -2 },
      { n: 5, l: 3, m: 1 },
      { n: 5, l: 4, m: 4 },
      { n: 6, l: 2, m: 1 },
      { n: 6, l: 3, m: 1 },
      { n: 7, l: 0, m: 0 },
      { n: 7, l: 3, m: 1 },
      { n: 7, l: 6, m: -6 },
    ];
    const rr = radialRule(45 * 7);
    const sq = sphereRule(8, 16); // l + l' ≤ 12 ≤ 15: exact
    const pts: Vec3[] = [];
    const w: number[] = [];
    for (let i = 0; i < rr.r.length; i++) {
      for (let j = 0; j < sq.d.length; j++) {
        const d = tilt(sq.d[j]);
        pts.push([rr.r[i] * d[0], rr.r[i] * d[1], rr.r[i] * d[2]]);
        w.push(rr.w[i] * rr.r[i] * rr.r[i] * sq.w[j]);
      }
    }
    const re = set.map(() => new Float64Array(pts.length));
    const im = set.map(() => new Float64Array(pts.length));
    set.forEach((s, a) => {
      pts.forEach((p, i) => {
        const v = orbital(s.n, s.l, s.m, p);
        re[a][i] = v[0];
        im[a][i] = v[1];
      });
    });
    for (let a = 0; a < set.length; a++) {
      for (let b = 0; b <= a; b++) {
        let x = 0;
        let y = 0;
        for (let i = 0; i < w.length; i++) {
          x += w[i] * (re[a][i] * re[b][i] + im[a][i] * im[b][i]);
          y += w[i] * (re[a][i] * im[b][i] - im[a][i] * re[b][i]);
        }
        // Relative error of ψ ≲ (128ε + 1024ε)·cancellation, cancellation ≲ 100 in the L² sense for n ≤ 7; two factors: 5e-11.
        expectVecNear([x, y], [a === b ? 1 : 0, 0], 5e-11, `⟨${label(set[a])}|${label(set[b])}⟩`);
      }
    }
  });

  it('solve −½∇²ψ − ψ/r = Eψ (fourth-order differences at random points)', () => {
    const rand = mulberry32(77);
    const set: State[] = [
      ...statesUpTo(4),
      { n: 5, l: 0, m: 0 },
      { n: 5, l: 4, m: -3 },
      { n: 6, l: 1, m: 1 },
      { n: 7, l: 2, m: -2 },
      { n: 7, l: 6, m: 5 },
    ];
    let telling = 0;
    let total = 0;
    for (const s of set) {
      const E = -0.5 / (s.n * s.n);
      for (let trial = 0; trial < 4; trial++) {
        const u = randomUnitVector(rand);
        const r = uniform(rand, 0.7, 1.2 * s.n * s.n + 1);
        const p: Vec3 = [r * u[0], r * u[1], r * u[2]];
        const psi0 = orbital(s.n, s.l, s.m, p);
        let biggest = 0;
        const laplace = (h: number): C => {
          const out: C = [-90 * psi0[0], -90 * psi0[1]];
          for (let axis = 0; axis < 3; axis++) {
            for (const [k, c] of [[-2, -1], [-1, 16], [1, 16], [2, -1]]) {
              const q: Vec3 = [p[0], p[1], p[2]];
              q[axis] += k * h;
              const v = orbital(s.n, s.l, s.m, q);
              biggest = Math.max(biggest, Math.hypot(v[0], v[1]));
              out[0] += c * v[0];
              out[1] += c * v[1];
            }
          }
          return [out[0] / (12 * h * h), out[1] / (12 * h * h)];
        };
        const h = 0.01;
        const fine = laplace(h);
        const coarse = laplace(2 * h);
        const res: C = [0, 0];
        for (let k = 0; k < 2; k++) res[k] = -0.5 * fine[k] - psi0[k] / r - E * psi0[k];
        // Truncation: fourth order, so the error at h is (L_2h − L_h)/15; allow twice that (times ½ from −½∇²).
        const trunc = Math.hypot(coarse[0] - fine[0], coarse[1] - fine[1]) / 15;
        // Rounding: stencil coefficients sum to 3·64/12 = 16 in size, over h², halved: 8/h²; values good to 1200ε
        // times a cancellation of at most 10 at a point.
        const round = (8 / (h * h)) * 12000 * EPS * biggest;
        const tol = trunc + round;
        expectVecNear(res, [0, 0], tol, `Schrödinger ${label(s)} at r = ${r}`);
        total++;
        if (Math.abs(E) * Math.hypot(psi0[0], psi0[1]) > 100 * tol) telling++;
      }
    }
    // The check means something only where Eψ is large compared with the allowance.
    expect(telling).toBeGreaterThan(0.9 * total);
  });

  it('rejects quantum numbers outside 1 ≤ n ≤ 7, 0 ≤ l < n, |m| ≤ l', () => {
    const bad: [number, number, number][] = [
      [0, 0, 0], [8, 0, 0], [-1, 0, 0], [1, 1, 0], [2, 2, 0], [2, -1, 0], [2, 1, 2], [2, 1, -2], [1, 0, 1],
    ];
    for (const [n, l, m] of bad) {
      expect(() => orbital(n, l, m, [1, 1, 1]), `orbital ${n},${l},${m}`).toThrow(RangeError);
      expect(() => dipole({ n, l, m }, { n: 1, l: 0, m: 0 }), `dipole a ${n},${l},${m}`).toThrow(RangeError);
      expect(() => dipole({ n: 1, l: 0, m: 0 }, { n, l, m }), `dipole b ${n},${l},${m}`).toThrow(RangeError);
      expect(() => superposition([{ n, l, m, re: 1, im: 0 }], 0, [1, 1, 1]), `superposition ${n},${l},${m}`).toThrow(RangeError);
    }
    for (const [n, l] of [[0, 0], [8, 0], [2, 2], [3, -1]]) expect(() => radial(n, l, 1), `radial ${n},${l}`).toThrow(RangeError);
    for (const n of [0, 8, -2]) expect(() => hydrogenEnergy(n), `E ${n}`).toThrow(RangeError);
    for (const [l, m] of [[0, 1], [2, -3], [-1, 0]]) expect(() => sphericalHarmonic(l, m, [1, 0, 0]), `Y ${l},${m}`).toThrow(RangeError);
  });
});

const comp = (n: number, l: number, m: number, re: number, im = 0): Component => ({ n, l, m, re, im });
const amp = (cs: readonly Component[], n: number, l: number, m: number): C => {
  const hits = cs.filter((c) => c.n === n && c.l === l && c.m === m);
  expect(hits.length, `entries for ${n},${l},${m}`).toBeLessThanOrEqual(1);
  return hits.length === 0 ? [0, 0] : [hits[0].re, hits[0].im];
};

describe('hydrogen: normaliseComponents', () => {
  it('adds up duplicates, then scales to Σ|c|² = 1, keeping phases', () => {
    const input = [comp(2, 1, 0, 1, 0), comp(1, 0, 0, 1, 1), comp(2, 1, 0, 0, 1)];
    const copy = JSON.stringify(input);
    const out = normaliseComponents(input);
    expect(out.length).toBe(2);
    expectVecNear(amp(out, 2, 1, 0), [0.5, 0.5], 4 * EPS, '2p');
    expectVecNear(amp(out, 1, 0, 0), [0.5, 0.5], 4 * EPS, '1s');
    expect(JSON.stringify(input), 'input untouched').toBe(copy);
  });

  it('scales a state of any size and leaves the overall phase alone', () => {
    for (const k of [1e-6, 1, 37]) {
      const out = normaliseComponents([comp(3, 2, -1, 0, 3 * k), comp(3, 2, 1, -4 * k, 0)]);
      expectVecNear(amp(out, 3, 2, -1), [0, 0.6], 4 * EPS, 'first');
      expectVecNear(amp(out, 3, 2, 1), [-0.8, 0], 4 * EPS, 'second');
    }
  });

  it('gives an empty list when nothing is left', () => {
    expect(normaliseComponents([])).toEqual([]);
    expect(normaliseComponents([comp(1, 0, 0, 0, 0)])).toEqual([]);
    expect(normaliseComponents([comp(2, 0, 0, 1, -2), comp(2, 0, 0, -1, 2)])).toEqual([]);
  });
});

describe('hydrogen: superposition in time', () => {
  it('is Σ c·e^(−iEt)·ψ, amplitudes as given', () => {
    const cs = [comp(1, 0, 0, 0.6, 0.2), comp(2, 1, 1, -0.3, 0.5), comp(3, 2, -2, 0, 0.4)];
    const rand = mulberry32(9);
    for (const t of [0, 1.3, -7, 250]) {
      for (let i = 0; i < 6; i++) {
        const p: Vec3 = [uniform(rand, -4, 4), uniform(rand, -4, 4), uniform(rand, -4, 4)];
        let re = 0;
        let im = 0;
        for (const c of cs) {
          const v = orbitalRef(c, p);
          const ph = (0.5 / (c.n * c.n)) * t; // −E·t
          const a = c.re * Math.cos(ph) - c.im * Math.sin(ph);
          const b = c.re * Math.sin(ph) + c.im * Math.cos(ph);
          re += a * v[0] - b * v[1];
          im += a * v[1] + b * v[0];
        }
        // |ψ| ≤ 0.6 here; phase rounding |Et|·ε ≤ 125ε and the orbital allowance of about 2000ε.
        expectVecNear(superposition(cs, t, p), [re, im], 2000 * EPS, `t = ${t}`);
      }
    }
  });

  it('the density of 1s + 2p₀ beats with period 2π/(E₂ − E₁) = 16π/3', () => {
    const cs = [comp(1, 0, 0, Math.SQRT1_2), comp(2, 1, 0, Math.SQRT1_2)];
    const T = (16 * Math.PI) / 3;
    const dens = (t: number, p: Vec3): number => {
      const [a, b] = superposition(cs, t, p);
      return a * a + b * b;
    };
    const p: Vec3 = [0.4, -0.3, 1.2];
    for (const t of [0, 2, 9.7]) expectNear(dens(t + T, p), dens(t, p), 200 * EPS, `period at t = ${t}`);
    // Half a period later the cross term 2·½·ψ₁ψ₂ has changed sign.
    const a = orbitalRef({ n: 1, l: 0, m: 0 }, p)[0];
    const b = orbitalRef({ n: 2, l: 1, m: 0 }, p)[0];
    expectNear(dens(0, p), 0.5 * (a + b) ** 2, 200 * EPS, 't = 0');
    expectNear(dens(T / 2, p), 0.5 * (a - b) ** 2, 200 * EPS, 'T/2');
  });
});

const Z0 = (128 * Math.SQRT2) / 243; // ⟨1s|z|2p₀⟩

const flat = (d: ReturnType<typeof dipole>): number[] => d.flat();

/** ⟨a|r|b⟩ = ∫R_a·R_b·r³dr · ∫Y_a*·r̂·Y_b dΩ, all from the reference functions. */
const refDipole = (() => {
  const rr = radialRule(45 * 7);
  const sq = sphereRule(8, 16); // l + l' + 1 ≤ 14 ≤ 15: exact
  const Rc = new Map<string, number[]>();
  const Ic = new Map<string, number>();
  const Yc = new Map<string, C[]>();
  const R = (n: number, l: number): number[] => {
    const k = `${n},${l}`;
    let v = Rc.get(k);
    if (!v) Rc.set(k, (v = rr.r.map((r) => radialRef(n, l, r).value)));
    return v;
  };
  const Y = (l: number, m: number): C[] => {
    const k = `${l},${m}`;
    let v = Yc.get(k);
    if (!v) Yc.set(k, (v = sq.d.map((d) => yRef(l, m, d))));
    return v;
  };
  return (a: State, b: State): number[] => {
    const k = `${a.n},${a.l},${b.n},${b.l}`;
    let I = Ic.get(k);
    if (I === undefined) {
      const ra = R(a.n, a.l);
      const rb = R(b.n, b.l);
      I = 0;
      for (let i = 0; i < rr.r.length; i++) I += rr.w[i] * rr.r[i] ** 3 * ra[i] * rb[i];
      Ic.set(k, I);
    }
    const ya = Y(a.l, a.m);
    const yb = Y(b.l, b.m);
    const out = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < sq.d.length; i++) {
      const re = sq.w[i] * (ya[i][0] * yb[i][0] + ya[i][1] * yb[i][1]);
      const im = sq.w[i] * (ya[i][0] * yb[i][1] - ya[i][1] * yb[i][0]);
      for (let k2 = 0; k2 < 3; k2++) {
        out[2 * k2] += re * sq.d[i][k2];
        out[2 * k2 + 1] += im * sq.d[i][k2];
      }
    }
    return out.map((v) => v * (I as number));
  };
})();

/**
 * Cauchy–Schwarz bounds ∫|R_a R_b|r³ by √(⟨r⟩_a⟨r⟩_b). Times a relative error of 2.5e-11 for radial cancellation
 * (≲ 100 for n ≤ 7, on 1152ε per factor) and the angular sum (≲ 1000ε).
 */
const dipoleTol = (a: State, b: State): number => 5e-11 * Math.sqrt(meanR(a.n, a.l) * meanR(b.n, b.l));

describe('hydrogen: dipole elements', () => {
  const s1: State = { n: 1, l: 0, m: 0 };

  it('⟨1s|z|2p₀⟩ = 128√2/243, and ⟨1s|r|2p±1⟩ = (128/243)·(∓1, −i, 0)', () => {
    const t = dipoleTol(s1, { n: 2, l: 1, m: 0 });
    expectVecNear(flat(dipole(s1, { n: 2, l: 1, m: 0 })), [0, 0, 0, 0, Z0, 0], t, 'm = 0');
    const q = Z0 / Math.SQRT2;
    expectVecNear(flat(dipole(s1, { n: 2, l: 1, m: 1 })), [-q, 0, 0, -q, 0, 0], t, 'm = +1');
    expectVecNear(flat(dipole(s1, { n: 2, l: 1, m: -1 })), [q, 0, 0, -q, 0, 0], t, 'm = −1');
  });

  it('agrees with quadrature for 2p–3d and 2s–3p', () => {
    for (const [na, la, nb, lb] of [[2, 1, 3, 2], [2, 0, 3, 1]]) {
      let nonzero = 0;
      for (let ma = -la; ma <= la; ma++) {
        for (let mb = -lb; mb <= lb; mb++) {
          const a = { n: na, l: la, m: ma };
          const b = { n: nb, l: lb, m: mb };
          const want = refDipole(a, b);
          if (Math.hypot(...want) > 0.1) nonzero++;
          expectVecNear(flat(dipole(a, b)), want, dipoleTol(a, b), `${label(a)}–${label(b)}`);
        }
      }
      expect(nonzero).toBeGreaterThan(2);
    }
  });

  it('agrees with quadrature for all pairs up to n = 7, is Hermitian and obeys the selection rules exactly', () => {
    const all = statesUpTo(7);
    for (const a of all) {
      for (const b of all) {
        const d = flat(dipole(a, b));
        if (Math.abs(a.l - b.l) !== 1 || Math.abs(a.m - b.m) > 1) {
          if (d.some((v) => v !== 0)) expect(d, `forbidden ${label(a)}–${label(b)}`).toEqual([0, 0, 0, 0, 0, 0]);
          continue;
        }
        expectVecNear(d, refDipole(a, b), dipoleTol(a, b), `${label(a)}–${label(b)}`);
        const h = flat(dipole(b, a));
        expectVecNear(h, [d[0], -d[1], d[2], -d[3], d[4], -d[5]], dipoleTol(a, b), `Hermitian ${label(a)}–${label(b)}`);
      }
    }
  });
});

describe('hydrogen: mean position and energy', () => {
  const half = Math.SQRT1_2;
  const w = 3 / 8; // E₂ − E₁
  // Rounding of the phase (ω·t ≤ 40, so 40ε) and of the dipole element (tolerance above, about 1e-10 here).
  const TOL = 2e-10;

  it('1s + 2p₀ swings along z as cos(ωt), and as sin(ωt) with a factor i', () => {
    const cs = [comp(1, 0, 0, half), comp(2, 1, 0, half)];
    const ci = [comp(1, 0, 0, half), comp(2, 1, 0, 0, half)];
    for (const t of [0, 1, 4.2, 8.377, 30, 100]) {
      expectVecNear(meanPosition(cs, t), [0, 0, Z0 * Math.cos(w * t)], TOL, `real, t = ${t}`);
      expectVecNear(meanPosition(ci, t), [0, 0, Z0 * Math.sin(w * t)], TOL, `imaginary, t = ${t}`);
    }
  });

  it('1s + 2p₊₁ circles about +z at the Bohr frequency', () => {
    const cs = [comp(1, 0, 0, half), comp(2, 1, 1, half)];
    const a = Z0 / Math.SQRT2;
    for (const t of [0, 0.9, 3, 12, 50]) {
      expectVecNear(meanPosition(cs, t), [-a * Math.cos(w * t), -a * Math.sin(w * t), 0], TOL, `t = ${t}`);
    }
  });

  it('agrees with ∫r|ψ|² d³r for a mixed state at several times', () => {
    const cs = normaliseComponents([
      comp(1, 0, 0, 0.5, 0.1),
      comp(2, 0, 0, 0.2, -0.4),
      comp(2, 1, 1, 0.3, 0.3),
      comp(3, 1, 0, -0.4, 0),
      comp(3, 2, 1, 0, 0.5),
    ]);
    const rr = radialRule(45 * 3);
    const sq = sphereRule(6, 10); // degree l + l' + 1 ≤ 5: exact
    const pts: Vec3[] = [];
    const wq: number[] = [];
    const vals: C[][] = [];
    for (let i = 0; i < rr.r.length; i++) {
      for (let j = 0; j < sq.d.length; j++) {
        const p: Vec3 = [rr.r[i] * sq.d[j][0], rr.r[i] * sq.d[j][1], rr.r[i] * sq.d[j][2]];
        pts.push(p);
        wq.push(rr.w[i] * rr.r[i] ** 2 * sq.w[j]);
        vals.push(cs.map((c) => orbitalRef(c, p)));
      }
    }
    for (const t of [0, 1.7, 13, 60]) {
      const out = [0, 0, 0];
      const ph = cs.map((c): C => {
        const x = (0.5 / (c.n * c.n)) * t;
        return [c.re * Math.cos(x) - c.im * Math.sin(x), c.re * Math.sin(x) + c.im * Math.cos(x)];
      });
      for (let i = 0; i < pts.length; i++) {
        let re = 0;
        let im = 0;
        for (let k = 0; k < cs.length; k++) {
          re += ph[k][0] * vals[i][k][0] - ph[k][1] * vals[i][k][1];
          im += ph[k][0] * vals[i][k][1] + ph[k][1] * vals[i][k][0];
        }
        const d = wq[i] * (re * re + im * im);
        for (let k = 0; k < 3; k++) out[k] += d * pts[i][k];
      }
      expect(Math.hypot(...out)).toBeGreaterThan(0.01);
      // ⟨r⟩ is at most 15 bohr, quadrature rounding about 3000 additions and factors good to 1e-12: 1e-10.
      expectVecNear(meanPosition(cs, t), out, 1e-10, `t = ${t}`);
    }
  });

  it('a stationary state sits at the origin', () => {
    expect(meanPosition([comp(3, 1, 1, 0, 1)], 5).every((v) => v === 0)).toBe(true);
  });

  it('⟨H⟩ = Σ|c|²·E', () => {
    const cs = [comp(1, 0, 0, 0.6), comp(2, 1, 0, 0, 0.48), comp(4, 3, -3, -0.64)];
    const want = -0.36 / 2 - 0.2304 / 8 - 0.4096 / 32;
    expectNear(meanEnergy(cs), want, 8 * EPS, '⟨H⟩');
  });
});
