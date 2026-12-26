/** A closed string in 26 dimensions, one of them a circle of radius R = ρ·√α′ (docs/contracts/milestone6-physics.md). */

/** n: momentum along the circle in units of 1/R, w: how often it is wound round, N and Ñ: levels of the two waves. */
export interface Wound {
  n: number;
  w: number;
  N: number;
  Nt: number;
}

export const allowed = (s: Wound): boolean => [s.n, s.w, s.N, s.Nt].every(Number.isSafeInteger) && s.N >= 0 && s.Nt >= 0 && s.N - s.Nt === s.n * s.w;

export const woundMass2 = (s: Wound, rho: number): number => (s.n / rho) ** 2 + (s.w * rho) ** 2 + 2 * (s.N + s.Nt - 2);

export const dual = (s: Wound): Wound => ({ ...s, n: s.w, w: s.n });

/** Masses closer than this are one. */
const SAME = 1e-9;

export function woundSpectrum(rho: number, most: number): { mass2: number; states: Wound[] }[] {
  if (!(rho > 0) || !Number.isFinite(rho)) throw new RangeError('a circle needs a radius');
  const all: { mass2: number; state: Wound }[] = [];
  // nothing is lighter than −4, so each of the squares is at most most + 4
  const reach = Math.sqrt(Math.max(0, most + 4));
  const [N, W] = [Math.ceil(reach * rho), Math.ceil(reach / rho)];
  for (let n = -N; n <= N; n++) {
    for (let w = -W; w <= W; w++) {
      for (let more = 0; ; more++) {
        const state = { n, w, N: Math.max(n * w, 0) + more, Nt: Math.max(-n * w, 0) + more };
        const mass2 = woundMass2(state, rho);
        if (!(mass2 <= most)) break;
        all.push({ mass2, state });
      }
    }
  }
  all.sort((a, b) => a.mass2 - b.mass2);
  const rungs: { mass2: number; states: Wound[] }[] = [];
  for (const { mass2, state } of all) {
    const last = rungs.at(-1);
    if (last && mass2 - last.mass2 <= SAME) last.states.push(state);
    else rungs.push({ mass2, states: [state] });
  }
  return rungs;
}

export function roundSpeed(s: Wound, rho: number): number {
  const p = s.n / rho;
  const energy = Math.sqrt(p * p + (s.w * rho) ** 2 + 2 * (s.N + s.Nt));
  return energy === 0 ? 0 : p / energy;
}
