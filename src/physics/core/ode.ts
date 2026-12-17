/**
 * Explicit Runge–Kutta steppers for y′ = f(t, y) on Float64Array states.
 * No allocation per step: scratch buffers are module-level and grown on demand
 * (so f must not itself call rk4Step/dopri5Step).
 */
export type Deriv = (t: number, y: Float64Array, dydt: Float64Array) => void;

let scratch: Float64Array[] = [];
let scratchN = 0;

function ensure(n: number): Float64Array[] {
  if (scratchN < n) {
    scratch = [];
    for (let i = 0; i < 9; i++) scratch.push(new Float64Array(n));
    scratchN = n;
  }
  return scratch;
}

/** Classical RK4, local error O(h⁵), global O(h⁴). `out` may alias `y`. */
export function rk4Step(f: Deriv, t: number, y: Float64Array, h: number, out: Float64Array): void {
  const n = y.length;
  const [k1, k2, k3, k4, tmp] = ensure(n);
  f(t, y, k1);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + 0.5 * h * k1[i];
  f(t + 0.5 * h, tmp, k2);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + 0.5 * h * k2[i];
  f(t + 0.5 * h, tmp, k3);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + h * k3[i];
  f(t + h, tmp, k4);
  for (let i = 0; i < n; i++) out[i] = y[i] + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
}

/**
 * Dormand–Prince 5(4), 7 stages. `out` = 5th-order solution (local error O(h⁶));
 * `err` = out − (embedded 4th-order solution), O(h⁵), for step-size control.
 * `out` and `err` must not alias `y`.
 */
export function dopri5Step(
  f: Deriv,
  t: number,
  y: Float64Array,
  h: number,
  out: Float64Array,
  err: Float64Array,
): void {
  const n = y.length;
  const [k1, k2, k3, k4, k5, k6, k7, tmp] = ensure(n);
  f(t, y, k1);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + h * 0.2 * k1[i];
  f(t + 0.2 * h, tmp, k2);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + h * (3 / 40 * k1[i] + 9 / 40 * k2[i]);
  f(t + 0.3 * h, tmp, k3);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + h * (44 / 45 * k1[i] - 56 / 15 * k2[i] + 32 / 9 * k3[i]);
  f(t + 0.8 * h, tmp, k4);
  for (let i = 0; i < n; i++)
    tmp[i] = y[i] + h * (19372 / 6561 * k1[i] - 25360 / 2187 * k2[i] + 64448 / 6561 * k3[i] - 212 / 729 * k4[i]);
  f(t + (8 / 9) * h, tmp, k5);
  for (let i = 0; i < n; i++)
    tmp[i] =
      y[i] +
      h * (9017 / 3168 * k1[i] - 355 / 33 * k2[i] + 46732 / 5247 * k3[i] + 49 / 176 * k4[i] - 5103 / 18656 * k5[i]);
  f(t + h, tmp, k6);
  for (let i = 0; i < n; i++)
    out[i] =
      y[i] +
      h * (35 / 384 * k1[i] + 500 / 1113 * k3[i] + 125 / 192 * k4[i] - 2187 / 6784 * k5[i] + 11 / 84 * k6[i]);
  f(t + h, out, k7);
  for (let i = 0; i < n; i++)
    err[i] =
      h *
      (71 / 57600 * k1[i] - 71 / 16695 * k3[i] + 71 / 1920 * k4[i] - 17253 / 339200 * k5[i] + 22 / 525 * k6[i] - 1 / 40 * k7[i]);
}
