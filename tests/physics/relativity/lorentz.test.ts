import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../src/physics/core/vec3';
import {
  aberrate,
  addVelocities,
  betaOf,
  boost,
  celerity,
  doppler,
  gammaOf,
  interval,
  measuredAt,
  retardedTime,
  seenAt,
  simultaneousFrame,
  warpBeta,
  type SpacetimeEvent,
} from '../../../src/physics/relativity/lorentz';
import { EPS, expectNear, expectRel, expectVecNear, mulberry32, randomUnitVector, uniform } from '../helpers';

// ---------------------------------------------------------------- independent reference functions

const len = (v: Vec3): number => Math.hypot(v[0], v[1], v[2]);
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const times = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const neg = (a: Vec3): Vec3 => times(a, -1);
const unit = (v: Vec3): Vec3 => times(v, 1 / len(v));
/** 1/√((1 − b)(1 + b)), which loses less than 1 − b². */
const gam = (beta: Vec3): number => {
  const b = len(beta);
  return 1 / Math.sqrt((1 - b) * (1 + b));
};

/** The 4×4 matrix of a pure boost: Λ⁰₀ = γ, Λ⁰ᵢ = −γβᵢ, Λⁱⱼ = δᵢⱼ + (γ − 1)·n̂ᵢn̂ⱼ. */
function matrix(beta: Vec3): number[][] {
  const g = gam(beta);
  const b = len(beta);
  const n: Vec3 = b === 0 ? [0, 0, 0] : unit(beta);
  const M = [[g, -g * beta[0], -g * beta[1], -g * beta[2]]];
  for (let i = 0; i < 3; i++) {
    M.push([-g * beta[i], ...[0, 1, 2].map((j) => (i === j ? 1 : 0) + (g - 1) * n[i] * n[j])]);
  }
  return M;
}
const apply = (M: number[][], e: readonly number[]): SpacetimeEvent =>
  M.map((row) => row.reduce((s, m, k) => s + m * e[k], 0)) as SpacetimeEvent;

/**
 * γ from 1 − β² has a relative error of about εγ², and it multiplies numbers of size γ·size: the error of a boosted quantity is a
 * few εγ³·size.
 */
const boostTol = (beta: Vec3, size: number): number => 64 * EPS * gam(beta) ** 3 * size;

const rand = mulberry32(41);
const randomBeta = (max = 0.99): Vec3 => times(randomUnitVector(rand), uniform(rand, 0, max));
const randomEvent = (s = 10): SpacetimeEvent => [uniform(rand, -s, s), uniform(rand, -s, s), uniform(rand, -s, s), uniform(rand, -s, s)];
const randomPoint = (s = 10): Vec3 => [uniform(rand, -s, s), uniform(rand, -s, s), uniform(rand, -s, s)];

const BETAS: Vec3[] = [
  [0, 0, 0],
  [0.6, 0, 0],
  [0, -0.8, 0],
  [0.3, -0.4, 0.5],
  [0, 0, 0.999],
  [-0.577, -0.577, -0.577],
  [1e-9, 0, 0],
  [0.999999, 0, 0],
  ...Array.from({ length: 12 }, () => randomBeta()),
];

// ---------------------------------------------------------------- tests

describe('gamma and celerity', () => {
  it('gammaOf is 1/√(1 − β²)', () => {
    expect(gammaOf([0, 0, 0])).toBe(1);
    expectRel(gammaOf([0.6, 0, 0]), 1.25, 8 * EPS);
    expectRel(gammaOf([0, 0.8, 0]), 5 / 3, 16 * EPS);
    for (const b of BETAS) expectRel(gammaOf(b), gam(b), 8 * EPS * gam(b) ** 2, `γ(${b})`);
  });

  it('gammaOf throws a RangeError for |β| ≥ 1', () => {
    for (const b of [[1, 0, 0], [0, -1, 0], [0, 0, 1.5], [0.8, 0.8, 0]] as Vec3[]) {
      expect(() => gammaOf(b)).toThrow(RangeError);
    }
  });

  it('celerity is γβ and betaOf undoes it', () => {
    for (const b of BETAS) {
      const u = celerity(b);
      expectVecNear(u, times(b, gam(b)), 16 * EPS * gam(b) ** 3, `u(${b})`);
      expectVecNear(betaOf(u), b, 16 * EPS * gam(b) ** 2, `β(u(${b}))`);
    }
  });

  it('betaOf is slower than light for large celerity', () => {
    for (const u of [[10, 0, 0], [0, 1e4, 0], [3e5, -4e5, 1e5]] as Vec3[]) {
      const b = betaOf(u);
      expect(len(b)).toBeLessThan(1);
      expectVecNear(b, times(u, 1 / Math.sqrt(1 + dot(u, u))), 8 * EPS);
    }
    // Beyond u ≈ 10⁸ the difference from 1 is below round-off.
    expect(len(betaOf([1e12, 0, 0]))).toBeLessThanOrEqual(1);
  });
});

describe('boost and interval', () => {
  it('is the Lorentz matrix of a pure boost', () => {
    for (const b of BETAS) {
      for (let i = 0; i < 5; i++) {
        const e = randomEvent();
        expectVecNear(boost(e, b), apply(matrix(b), e), boostTol(b, 20), `boost by ${b}`);
      }
    }
  });

  it('β = 0 changes nothing', () => {
    const e: SpacetimeEvent = [1, 2, -3, 4];
    expectVecNear(boost(e, [0, 0, 0]), e, 0);
  });

  it('leaves its arguments alone', () => {
    const e: SpacetimeEvent = [1, 2, 3, 4];
    const b: Vec3 = [0.5, 0.2, -0.1];
    boost(e, b);
    expect(e).toEqual([1, 2, 3, 4]);
    expect(b).toEqual([0.5, 0.2, -0.1]);
  });

  it('interval is −Δt² + |Δx|²', () => {
    expect(interval([0, 0, 0, 0], [1, 0, 0, 0])).toBe(-1);
    expect(interval([1, 1, 1, 1], [3, 2, 3, 4])).toBe(10);
    expect(interval([0, 0, 0, 0], [5, 3, 4, 0])).toBe(0);
  });

  it('the interval is the same in every frame, and −β undoes β', () => {
    for (const b of BETAS) {
      const e = randomEvent();
      const f = randomEvent();
      // Components of size γ·40 are squared, each with an error of εγ³·40.
      expectNear(interval(boost(e, b), boost(f, b)), interval(e, f), 256 * EPS * gam(b) ** 4 * 1600, `s² under ${b}`);
      expectVecNear(boost(boost(e, b), neg(b)), e, boostTol(b, 40) * gam(b), `back from ${b}`);
    }
  });
});

describe('addVelocities', () => {
  /** A thing with velocity v in the frame moving with u, seen from outside: transform its 4-velocity back. */
  const ref = (u: Vec3, v: Vec3): Vec3 => {
    const k = apply(matrix(neg(u)), [1, ...v]);
    return [k[1] / k[0], k[2] / k[0], k[3] / k[0]];
  };
  // 1 + u·v ≥ 1 − |u||v| divides, and γ(u) enters: a few εγ²(u)/(1 − |u||v|).
  const tol = (u: Vec3, v: Vec3): number => (32 * EPS * gam(u) ** 2) / (1 - len(u) * len(v));

  it('matches the transformation of a 4-velocity', () => {
    for (let i = 0; i < 100; i++) {
      const u = randomBeta();
      const v = randomBeta();
      expectVecNear(addVelocities(u, v), ref(u, v), tol(u, v), `${u} ⊕ ${v}`);
    }
  });

  it('parallel and antiparallel velocities: (a + b)/(1 + ab)', () => {
    for (const [a, b] of [[0.5, 0.5], [0.9, 0.99], [0.8, -0.8], [0.999, -0.5], [0, 0.3], [0.3, 0]]) {
      const u: Vec3 = [0, a, 0];
      const v: Vec3 = [0, b, 0];
      expectVecNear(addVelocities(u, v), [0, (a + b) / (1 + a * b), 0], tol(u, v), `${a} ⊕ ${b}`);
    }
    // Light stays light.
    expectVecNear(addVelocities([0.9, 0, 0], [0, 1, 0]), ref([0.9, 0, 0], [0, 1, 0]), 1e3 * EPS);
    expectNear(len(addVelocities([0.9, 0, 0], [0, 1, 0])), 1, 1e3 * EPS, 'speed of light');
  });

  it('two boosts are one boost by u ⊕ v and a rotation', () => {
    for (let i = 0; i < 40; i++) {
      const u = randomBeta(0.95);
      const v = randomBeta(0.95);
      const w = addVelocities(u, v);
      const e = randomEvent();
      const twice = boost(boost(e, u), v);
      const once = boost(e, w);
      // γ(w) ≤ 2γ(u)γ(v).
      const t = 64 * EPS * (2 * gam(u) * gam(v)) ** 3 * 20;
      expectNear(once[0], twice[0], t, 'time');
      expectNear(Math.hypot(once[1], once[2], once[3]), Math.hypot(twice[1], twice[2], twice[3]), t, 'distance');
    }
  });
});

describe('aberration and Doppler', () => {
  /** Light seen in direction n travels along −n: 4-vector (1, −n). Its transform gives the new direction and the frequency ratio. */
  const ref = (n: Vec3, beta: Vec3): { n: Vec3; D: number } => {
    const k = apply(matrix(beta), [1, -n[0], -n[1], -n[2]]);
    return { n: [-k[1] / k[0], -k[2] / k[0], -k[3] / k[0]], D: k[0] };
  };
  // 1 + β·n can be as small as 1 − β ≈ 1/(2γ²), and dividing by it multiplies the round-off by that.
  const tol = (b: Vec3): number => 64 * EPS * gam(b) ** 3;

  it('matches the transformation of the light’s 4-vector', () => {
    for (const b of BETAS) {
      const dirs = [randomUnitVector(rand), randomUnitVector(rand), randomUnitVector(rand)];
      if (len(b) > 0) dirs.push(unit(b), neg(unit(b)));
      for (const n of dirs) {
        const got = aberrate(n, b);
        expectVecNear(got, ref(n, b).n, tol(b), `aberrate under ${b}`);
        expectNear(len(got), 1, 8 * EPS, 'unit length');
        expectRel(doppler(n, b), ref(n, b).D, tol(b), `D under ${b}`);
      }
    }
  });

  it('obeys cos θ′ = (cos θ + β)/(1 + β cos θ) with the same azimuth', () => {
    const b = 0.9;
    for (const th of [0, 0.3, Math.PI / 2, 2.5, Math.PI]) {
      const phi = 1.1;
      const c = (Math.cos(th) + b) / (1 + b * Math.cos(th));
      const s = Math.sin(th) / ((1 + b * Math.cos(th)) / Math.sqrt(1 - b * b));
      const got = aberrate([Math.sin(th) * Math.cos(phi), Math.sin(th) * Math.sin(phi), Math.cos(th)], [0, 0, b]);
      expectVecNear(got, [s * Math.cos(phi), s * Math.sin(phi), c], tol([0, 0, b]), `θ = ${th}`);
      expectRel(doppler([Math.sin(th), 0, Math.cos(th)], [0, 0, b]), (1 + b * Math.cos(th)) / Math.sqrt(1 - b * b), tol([0, 0, b]));
    }
  });

  it('β = 0 changes nothing, and −β undoes β', () => {
    const n = unit([1, 2, 3]);
    expectVecNear(aberrate(n, [0, 0, 0]), n, 4 * EPS);
    expectNear(doppler(n, [0, 0, 0]), 1, 0);
    for (const b of BETAS) {
      const m = randomUnitVector(rand);
      const seen = aberrate(m, b);
      // The way back spreads an error by at most 2γ.
      expectVecNear(aberrate(seen, neg(b)), m, 2 * gam(b) * tol(b), `back from ${b}`);
      expectNear(doppler(m, b) * doppler(seen, neg(b)), 1, 2 * gam(b) * tol(b), 'D·D′');
    }
  });
});

describe('seen and measured', () => {
  it('seenAt is the event on the past light cone, transformed', () => {
    for (const b of BETAS) {
      for (let i = 0; i < 4; i++) {
        const x = randomPoint();
        const r = len(x);
        const e = apply(matrix(b), [-r, ...x]);
        const got = seenAt(x, b);
        expectVecNear(got, [e[1], e[2], e[3]], boostTol(b, 2 * r), `seenAt under ${b}`);
        // Still on the light cone, and D times as far away in the aberrated direction.
        const n = unit(x);
        const D = gam(b) * (1 + dot(b, n));
        expectNear(len(got), D * r, boostTol(b, 2 * r), 'distance');
        const dir = aberrate(n, b);
        expectVecNear(got, times(dir, D * r), 2 * boostTol(b, 2 * r), 'direction');
      }
    }
  });

  it('seenAt: the eye’s own place stays, and β = 0 changes nothing', () => {
    expectVecNear(seenAt([0, 0, 0], [0.9, 0, 0]), [0, 0, 0], 0);
    expectVecNear(seenAt([1, -2, 3], [0, 0, 0]), [1, -2, 3], 0);
  });

  it('measuredAt is the point at the observer’s own moment t′ = 0', () => {
    for (const b of BETAS) {
      const x = randomPoint();
      // t′ = γ(t − β·x) = 0 on the point's worldline.
      const e = apply(matrix(b), [dot(b, x), ...x]);
      expectVecNear(measuredAt(x, b), [e[1], e[2], e[3]], boostTol(b, 40), `measuredAt under ${b}`);
    }
    // Contraction along β only.
    expectVecNear(measuredAt([10, 7, -3], [0.8, 0, 0]), [6, 7, -3], 64 * EPS * 10);
  });

  it('seenAt and measuredAt leave their arguments alone', () => {
    const x: Vec3 = [1, 2, 3];
    const b: Vec3 = [0.5, 0.1, 0.2];
    seenAt(x, b);
    measuredAt(x, b);
    aberrate(x, b);
    warpBeta(b, 2);
    retardedTime(x, b);
    expect(x).toEqual([1, 2, 3]);
    expect(b).toEqual([0.5, 0.1, 0.2]);
  });
});

describe('retardedTime', () => {
  /** Root t ≤ 0 of (1 − w²)t² − 2(x·w)t − x² = 0, in the form without cancellation. */
  const ref = (x: Vec3, w: Vec3): number => {
    const xw = dot(x, w);
    const k = (1 - len(w)) * (1 + len(w));
    const root = Math.sqrt(xw * xw + k * dot(x, x));
    return xw > 0 ? -dot(x, x) / (xw + root) : (xw - root) / k;
  };
  const rel = (w: Vec3): number => 64 * EPS * gam(w) ** 2;

  it('solves |x + w·t| = −t with t ≤ 0', () => {
    for (const w of BETAS) {
      for (let i = 0; i < 4; i++) {
        const x = randomPoint();
        const t = retardedTime(x, w);
        expect(t).toBeLessThanOrEqual(0);
        expectRel(t, ref(x, w), rel(w), `t for w = ${w}`);
      }
    }
  });

  it('approaching, receding, at rest and at the eye', () => {
    // Along the line: the point at distance 10 moving away sent its light from x − w·|t|, so |t| = 10/(1 + w).
    for (const w of [0.5, 0.999999]) {
      expectRel(retardedTime([10, 0, 0], [w, 0, 0]), -10 / (1 + w), rel([w, 0, 0]), 'receding');
      expectRel(retardedTime([10, 0, 0], [-w, 0, 0]), -10 / (1 - w), rel([w, 0, 0]), 'approaching');
    }
    expectRel(retardedTime([3, 4, 0], [0, 0, 0]), -5, 4 * EPS);
    expectNear(retardedTime([0, 0, 0], [0.5, 0, 0]), 0, 0);
  });
});

describe('warpBeta', () => {
  /** Velocity of rapidity scale·artanh|β| along β. */
  const ref = (b: Vec3, s: number): Vec3 => (len(b) === 0 ? [0, 0, 0] : times(unit(b), Math.tanh(s * Math.atanh(len(b)))));

  it('keeps the direction and multiplies the rapidity', () => {
    for (const b of BETAS) {
      for (const s of [0, 0.25, 1, 2, 3]) {
        // artanh near 1 multiplies round-off by γ²; the factor s multiplies it again.
        expectVecNear(warpBeta(b, s), ref(b, s), 32 * EPS * (1 + s) * gam(b) ** 2, `warp ${s} of ${b}`);
      }
    }
  });

  it('1 is the real physics, 0 is off, 2 is β ⊕ β', () => {
    const b: Vec3 = [0.3, -0.4, 0.5];
    expectVecNear(warpBeta(b, 1), b, 64 * EPS);
    expectVecNear(warpBeta(b, 0), [0, 0, 0], 0);
    const speed = len(b);
    expectVecNear(warpBeta(b, 2), times(b, 2 / (1 + speed * speed)), 64 * EPS);
  });

  it('standing still stays at rest, and a large scale stays at most c', () => {
    expectVecNear(warpBeta([0, 0, 0], 3), [0, 0, 0], 0);
    const w = warpBeta([0.99, 0, 0], 50);
    expect(Number.isFinite(w[0])).toBe(true);
    expect(w[0]).toBeGreaterThan(0.999999);
    expect(w[0]).toBeLessThanOrEqual(1);
  });
});

describe('simultaneousFrame', () => {
  it('is Δt·Δx/|Δx|², and both events happen at once there', () => {
    let done = 0;
    while (done < 40) {
      const a = randomEvent();
      const b = randomEvent();
      const dt = b[0] - a[0];
      const dx: Vec3 = [b[1] - a[1], b[2] - a[2], b[3] - a[3]];
      if (Math.abs(dt) >= 0.95 * len(dx)) continue;
      done++;
      const beta = simultaneousFrame(a, b)!;
      expect(beta).not.toBeNull();
      expectVecNear(beta, times(dx, dt / dot(dx, dx)), 16 * EPS);
      expectNear(boost(a, beta)[0], boost(b, beta)[0], boostTol(beta, 40), 't′');
      // The order of the two events does not matter.
      expectVecNear(simultaneousFrame(b, a)!, beta, 16 * EPS);
    }
  });

  it('events at the same time need no motion', () => {
    expectVecNear(simultaneousFrame([2, 0, 0, 0], [2, 1, 2, 3])!, [0, 0, 0], 0);
  });

  it('is null if the events are not spacelike', () => {
    expect(simultaneousFrame([0, 0, 0, 0], [2, 1, 0, 0])).toBeNull(); // timelike
    expect(simultaneousFrame([2, 1, 0, 0], [0, 0, 0, 0])).toBeNull();
    expect(simultaneousFrame([0, 0, 0, 0], [5, 3, 4, 0])).toBeNull(); // lightlike
    expect(simultaneousFrame([0, 0, 0, 0], [-5, 3, 4, 0])).toBeNull();
    expect(simultaneousFrame([1, 2, 3, 4], [1, 2, 3, 4])).toBeNull(); // the same event
  });
});
