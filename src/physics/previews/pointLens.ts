/** Weak-field deflection α = 4M/b (G = c = 1); first order in M/b. */
export function deflectionAngle(M: number, b: number): number {
  return (4 * M) / b;
}

/** Einstein angle θ_E = √(4M·D_ls/(D_l·D_s)). */
export function einsteinRadius(M: number, Dl: number, Ds: number, Dls: number): number {
  return Math.sqrt((4 * M * Dls) / (Dl * Ds));
}

/** Lens equation β = θ − θ_E²·θ/|θ|² (2D angles). Singular at θ = 0 (returns NaN there). */
export function lensMap(theta: [number, number], thetaE: number): [number, number] {
  const f = (thetaE * thetaE) / (theta[0] * theta[0] + theta[1] * theta[1]);
  return [theta[0] - f * theta[0], theta[1] - f * theta[1]];
}

/**
 * Image positions along the source direction, θ± = (β ± √(β² + 4θ_E²))/2. The inner image is
 * computed as −θ_E²/θ₊ (Vieta), which avoids cancellation for large β.
 */
export function imagePositions(beta: number, thetaE: number): [number, number] {
  const root = Math.sqrt(beta * beta + 4 * thetaE * thetaE);
  // Pick the sign that avoids cancellation in the outer root.
  const outer = beta >= 0 ? 0.5 * (beta + root) : 0.5 * (beta - root);
  const inner = -(thetaE * thetaE) / outer;
  return beta >= 0 ? [outer, inner] : [inner, outer];
}
