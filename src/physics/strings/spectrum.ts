/** Masses and numbers of states of the bosonic string (docs/contracts/milestone6-physics.md). Masses squared in units of 1/α′. */

/** Every direction adds −1/24 to the level: what is left of ½·Σn, the energy of all overtones at rest. */
export const openMass2 = (N: number, D = 26): number => N - (D - 2) / 24;

export const closedMass2 = (N: number, Nt: number, D = 26): number => 2 * (N + Nt) - (D - 2) / 6;

function whole(N: number, d: number, least: number): void {
  if (!Number.isSafeInteger(N) || N < 0 || !Number.isSafeInteger(d) || d < least) throw new RangeError(`no level ${N} in ${d} directions`);
}
function exact(x: number): number {
  if (x > Number.MAX_SAFE_INTEGER) throw new RangeError('more states than can be counted exactly');
  return x;
}

export function statesAt(N: number, d: number): number {
  whole(N, d, 0);
  const p = new Array<number>(N + 1).fill(0);
  p[0] = 1;
  // each factor 1/(1 − qⁿ): any number of quanta of one overtone in one direction
  for (let n = 1; n <= N; n++) for (let i = 0; i < d; i++) for (let m = n; m <= N; m++) p[m] = exact(p[m]! + p[m - n]!);
  return p[N]!;
}

export function statesBySpin(N: number, d: number): number[] {
  whole(N, d, 2);
  const wide = 2 * N + 1;
  /** By level and by J + N. */
  const p = Array.from({ length: N + 1 }, () => new Array<number>(wide).fill(0));
  p[0]![N] = 1;
  const factor = (n: number, turn: number): void => {
    for (let m = n; m <= N; m++) for (let j = 0; j < wide; j++) p[m]![j] = exact(p[m]![j]! + (p[m - n]![j - turn] ?? 0));
  };
  for (let n = 1; n <= N; n++) {
    factor(n, 1);
    factor(n, -1);
    for (let i = 2; i < d; i++) factor(n, 0);
  }
  return p[N]!;
}
