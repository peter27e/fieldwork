/** Transmission through a rectangular wall, exact for plane waves (ħ = m = 1). */

/** T(E) for a wall of height V0 and width a: [1 + V₀²·sinh²(κa)/(4E(V₀ − E))]⁻¹ below the top, with sin instead of sinh above it. */
export function barrierTransmission(E: number, V0: number, a: number): number {
  if (!(E > 0)) return V0 === 0 || a === 0 ? 1 : 0;
  if (V0 === 0 || a === 0) return 1;
  const q = 2 * (V0 - E) * a * a; // (κa)², negative above the top
  // sinh²(√q)/q → 1 for q → 0, so nothing is singular at E = V₀
  const s = Math.abs(q) < 1e-8 ? 1 + q / 3 : q > 0 ? Math.sinh(Math.sqrt(q)) ** 2 / q : Math.sin(Math.sqrt(-q)) ** 2 / -q;
  return 1 / (1 + (V0 * V0 * a * a * s) / (2 * E));
}

/** T averaged over the momenta of a packet with mean k across the wall and position spread sigma; the part moving away counts as 0. */
export function packetTransmission(k: number, sigma: number, V0: number, a: number): number {
  const sk = 1 / (2 * sigma);
  const n = 400;
  let sum = 0;
  let weight = 0;
  for (let i = 0; i <= n; i++) {
    const z = -6 + (12 * i) / n;
    const w = Math.exp(-0.5 * z * z) * (i === 0 || i === n ? 0.5 : 1);
    const q = k + sk * z;
    weight += w;
    if (q > 0) sum += w * barrierTransmission(0.5 * q * q, V0, a);
  }
  return sum / weight;
}

/**
 * P(½|k|² > E) for a packet with mean momentum (kx, ky) and position spread sigma: |k| is the length of a 2D normal vector, so in polar
 * coordinates about 0 the probability inside a circle is an integral of a smooth periodic function over the angle.
 */
export function shareAbove(E: number, kx: number, ky: number, sigma: number): number {
  if (E <= 0) return 1;
  const s = 1 / (2 * sigma);
  const m = Math.hypot(kx, ky) / s;
  const R = Math.sqrt(2 * E) / s;
  const nr = 400;
  // around the ring the density is a bump of width 1/√(r·m); the sum over the angle is exact to 1e-13 once a step is shorter than 0.8 of that
  const na = Math.max(256, Math.ceil(8 * Math.sqrt(R * m)));
  let inside = 0;
  for (let i = 0; i < nr; i++) {
    const r = ((i + 0.5) * R) / nr;
    if (Math.abs(r - m) > 9) continue;
    let ring = 0;
    for (let j = 0; j < na; j++) ring += Math.exp(-0.5 * (r * r + m * m - 2 * r * m * Math.cos((2 * Math.PI * j) / na)));
    inside += (ring / na) * r;
  }
  return Math.min(1, Math.max(0, 1 - (inside * R) / nr));
}
