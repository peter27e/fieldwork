/** Gauss–Legendre and adaptive Gauss–Kronrod quadrature on [a, b]. */

const glCache = new Map<number, { nodes: Float64Array; weights: Float64Array }>();

/**
 * n-point Gauss–Legendre rule on [−1, 1]: Newton iteration on Pₙ from the Chebyshev-like
 * initial guess; exact for degree ≤ 2n − 1. Nodes/weights are exactly symmetric. Cached.
 */
export function gaussLegendre(n: number): { nodes: Float64Array; weights: Float64Array } {
  const hit = glCache.get(n);
  if (hit) return hit;
  const nodes = new Float64Array(n);
  const weights = new Float64Array(n);
  const half = Math.floor((n + 1) / 2);
  for (let i = 0; i < half; i++) {
    let x = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let dp = 1;
    for (let it = 0; it < 100; it++) {
      let p0 = 1;
      let p1 = x;
      for (let k = 1; k < n; k++) {
        const p2 = ((2 * k + 1) * x * p1 - k * p0) / (k + 1);
        p0 = p1;
        p1 = p2;
      }
      const pn = n === 0 ? 1 : n === 1 ? x : p1;
      const pm = n === 1 ? 1 : p0;
      dp = (n * (x * pn - pm)) / (x * x - 1);
      const dx = pn / dp;
      x -= dx;
      if (Math.abs(dx) < 1e-16) break;
    }
    // recompute dp at the converged node
    let p0 = 1;
    let p1 = x;
    for (let k = 1; k < n; k++) {
      const p2 = ((2 * k + 1) * x * p1 - k * p0) / (k + 1);
      p0 = p1;
      p1 = p2;
    }
    dp = (n * (x * p1 - (n === 1 ? 1 : p0))) / (x * x - 1);
    const w = 2 / ((1 - x * x) * dp * dp);
    if (n % 2 === 1 && i === half - 1) x = 0;
    nodes[i] = -x;
    nodes[n - 1 - i] = x;
    weights[i] = w;
    weights[n - 1 - i] = w;
  }
  if (n === 1) weights[0] = 2;
  const res = { nodes, weights };
  glCache.set(n, res);
  return res;
}

/** ∫ₐᵇ f with an n-point Gauss–Legendre rule; exact for polynomials of degree ≤ 2n − 1. */
export function integrateGL(f: (x: number) => number, a: number, b: number, n: number): number {
  const { nodes, weights } = gaussLegendre(n);
  const c = 0.5 * (a + b);
  const r = 0.5 * (b - a);
  let s = 0;
  for (let i = 0; i < n; i++) s += weights[i] * f(c + r * nodes[i]);
  return s * r;
}

// Kronrod 15 nodes (positive half, descending; last is 0) and weights; Gauss 7 weights on
// nodes XGK[1], XGK[3], XGK[5], XGK[7].
const XGK = [
  0.991455371120812639206854697526329, 0.949107912342758524526189684047851,
  0.864864423359769072789712788640926, 0.741531185599394439863864773280788,
  0.58608723546769113029414483825873, 0.405845151377397166906606412076961,
  0.207784955007898467600689403773245, 0,
];
const WGK = [
  0.02293532201052922496373200805897, 0.063092092629978553290700663189204,
  0.104790010322250183839876322541518, 0.140653259715525918745189590510238,
  0.16900472663926790282658342659855, 0.190350578064785409913256402421014,
  0.204432940075298892414161999234649, 0.209482141084727828012999174891714,
];
const WG = [
  0.129484966168869693270611432679082, 0.27970539148927666790146777142378,
  0.381830050505118944950369775488975, 0.417959183673469387755102040816327,
];

let gkValue = 0;
let gkError = 0;

/** One G7/K15 panel on [a, b]; results in module-level gkValue (Kronrod) and gkError (|K − G|). */
function gk15(f: (x: number) => number, a: number, b: number): void {
  const c = 0.5 * (a + b);
  const r = 0.5 * (b - a);
  const fc = f(c);
  let k = WGK[7] * fc;
  let g = WG[3] * fc;
  for (let j = 0; j < 7; j++) {
    const dx = r * XGK[j];
    const s = f(c - dx) + f(c + dx);
    k += WGK[j] * s;
    if (j % 2 === 1) g += WG[(j - 1) / 2] * s;
  }
  gkValue = k * r;
  gkError = Math.abs((k - g) * r);
}

/**
 * Adaptive Gauss–Kronrod (G7/K15) with global bisection of the worst panel until the summed
 * error estimate |K15 − G7| ≤ tol (absolute). The estimate is conservative (the G7 error
 * dominates). Stops at 2000 panels or when panels reach round-off width.
 */
export function adaptiveGK(
  f: (x: number) => number,
  a: number,
  b: number,
  tol: number,
): { value: number; error: number; evaluations: number } {
  const lo: number[] = [];
  const hi: number[] = [];
  const val: number[] = [];
  const err: number[] = [];
  let evaluations = 0;
  const add = (x0: number, x1: number): void => {
    gk15(f, x0, x1);
    evaluations += 15;
    lo.push(x0);
    hi.push(x1);
    val.push(gkValue);
    err.push(gkError);
  };
  add(a, b);
  let totalErr = err[0];
  while (totalErr > tol && lo.length < 2000) {
    let w = 0;
    for (let i = 1; i < err.length; i++) if (err[i] > err[w]) w = i;
    const x0 = lo[w];
    const x1 = hi[w];
    const m = 0.5 * (x0 + x1);
    if (!(m > Math.min(x0, x1) && m < Math.max(x0, x1))) break;
    const oldE = err[w];
    gk15(f, x0, m);
    evaluations += 15;
    const v1 = gkValue;
    const e1 = gkError;
    gk15(f, m, x1);
    evaluations += 15;
    hi[w] = m;
    val[w] = v1;
    err[w] = e1;
    lo.push(m);
    hi.push(x1);
    val.push(gkValue);
    err.push(gkError);
    totalErr += e1 + gkError - oldE;
  }
  // Re-sum for accuracy (avoids drift from incremental updates).
  let value = 0;
  let error = 0;
  for (let i = 0; i < val.length; i++) {
    value += val[i];
    error += err[i];
  }
  return { value, error, evaluations };
}
