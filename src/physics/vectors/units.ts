/**
 * Natural units of Vectors mode: ε₀ = c = 1, L₀ = 1 cm, Q₀ = 1 nC, T₀ = L₀/c.
 * SI constants are CODATA 2022.
 */
const c = 299_792_458;
const eps0 = 8.8541878188e-12;
const e = 1.602176634e-19;
const me = 9.1093837139e-31;
const mp = 1.67262192595e-27;
const ma = 6.644657345e-27;

const L0 = 0.01;
const Q0 = 1e-9;
const T0 = L0 / c;
const M0 = (Q0 * Q0 * T0 * T0) / (eps0 * L0 ** 3);
const E0 = Q0 / (eps0 * L0 * L0);
const B0 = E0 / c;
const I0 = Q0 / T0;
const PHI0 = E0 * L0;
const W0 = Q0 * PHI0;

export const UNITS = {
  L0_m: L0,
  T0_s: T0,
  Q0_C: Q0,
  M0_kg: M0,
  E0_V_per_m: E0,
  B0_T: B0,
  I0_A: I0,
  PHI0_V: PHI0,
  W0_J: W0,
  c_m_per_s: c,
  eps0_SI: eps0,
  mu0_SI: 1 / (eps0 * c * c),
  e_C: e,
};

export type ParticleKind = 'electron' | 'positron' | 'proton' | 'alpha';

/** Charge and mass of the standard test particles in natural units. */
export const PARTICLES: Record<ParticleKind, { q: number; m: number; label: string }> = {
  electron: { q: -e / Q0, m: me / M0, label: 'electron' },
  positron: { q: e / Q0, m: me / M0, label: 'positron' },
  proton: { q: e / Q0, m: mp / M0, label: 'proton' },
  alpha: { q: (2 * e) / Q0, m: ma / M0, label: 'α particle' },
};

/** Natural → SI. energyEV gives electronvolts. */
export const toSI = {
  length: (x: number): number => x * L0,
  time: (x: number): number => x * T0,
  charge: (x: number): number => x * Q0,
  mass: (x: number): number => x * M0,
  efield: (x: number): number => x * E0,
  bfield: (x: number): number => x * B0,
  current: (x: number): number => x * I0,
  potential: (x: number): number => x * PHI0,
  energy: (x: number): number => x * W0,
  energyEV: (x: number): number => (x * W0) / e,
};

/** SI → natural (inverse of toSI; energyEV takes eV). */
export const fromSI = {
  length: (x: number): number => x / L0,
  time: (x: number): number => x / T0,
  charge: (x: number): number => x / Q0,
  mass: (x: number): number => x / M0,
  efield: (x: number): number => x / E0,
  bfield: (x: number): number => x / B0,
  current: (x: number): number => x / I0,
  potential: (x: number): number => x / PHI0,
  energy: (x: number): number => x / W0,
  energyEV: (x: number): number => (x * e) / W0,
};
