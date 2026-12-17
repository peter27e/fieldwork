/** Row-major 2×2 matrix [a, b, c, d]. */
export type Mat2 = [number, number, number, number];

// Scratch result of coefficients(): e^(A·t) = P·I + Q·B with B := A − (tr A / 2)·I.
let cP = 1;
let cQ = 0;

/**
 * With μ := tr A/2 and B := A − μ·I (traceless), B² = δ²·I where δ² := ((a − d)/2)² + b·c, so
 * e^(At) = e^(μt)·[cosh(δt)·I + sinh(δt)/δ·B] (real δ), the same with cos/sin (imaginary δ), or
 * e^(μt)·[I + t·B] (δ = 0). For |δ²t²| < 0.1 the even power series of cosh(x)/sinh(x)/x in
 * x := δ²t² is used, so nearly defective matrices keep full accuracy; for large real δ·t the
 * factors e^((μ ± δ)t) are formed directly, so stable matrices underflow to 0 instead of NaN.
 */
function coefficients(A: Mat2, t: number): void {
  const mu = 0.5 * (A[0] + A[3]);
  const h = 0.5 * (A[0] - A[3]);
  const d2 = h * h + A[1] * A[2];
  const x = d2 * t * t;
  if (Math.abs(x) < 0.1) {
    // C = Σ xᵏ/(2k)!, S/t = Σ xᵏ/(2k+1)!
    let c = 1;
    let s = 1;
    let term = 1;
    for (let k = 1; k < 9; k++) {
      term *= x / ((2 * k - 1) * (2 * k));
      c += term;
      s += term / (2 * k + 1);
    }
    const e = Math.exp(mu * t);
    cP = e * c;
    cQ = e * s * t;
  } else if (x > 0) {
    const d = Math.sqrt(d2);
    const ep = Math.exp((mu + d) * t);
    const em = Math.exp((mu - d) * t);
    cP = 0.5 * (ep + em);
    cQ = (0.5 * (ep - em)) / d;
  } else {
    const w = Math.sqrt(-d2);
    const e = Math.exp(mu * t);
    cP = e * Math.cos(w * t);
    cQ = (e * Math.sin(w * t)) / w;
  }
}

/** e^(A·t) by the closed form above, all eigenvalue cases; error a few ε·e^(‖A‖·|t|). */
export function expm2(A: Mat2, t: number): Mat2 {
  coefficients(A, t);
  const h = 0.5 * (A[0] - A[3]);
  return [cP + cQ * h, cQ * A[1], cQ * A[2], cP - cQ * h];
}

/** e^(A·t)·x₀ (same method and error as expm2). */
export function flow2(A: Mat2, x0: [number, number], t: number): [number, number] {
  coefficients(A, t);
  const h = 0.5 * (A[0] - A[3]);
  const p = cP;
  const q = cQ;
  return [
    (p + q * h) * x0[0] + q * A[1] * x0[1],
    q * A[2] * x0[0] + (p - q * h) * x0[1],
  ];
}
