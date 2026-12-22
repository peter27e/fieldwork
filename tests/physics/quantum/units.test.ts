import { describe, it } from 'vitest';
import { ATOMIC_TIME_FS, BOHR_NM, GAMMA_E, HARTREE_EV, WAVE_ENERGY_EV, WAVE_TIME_FS } from '../../../src/physics/quantum/units';
import { expectRel } from '../helpers';

// CODATA 2018.
const HBAR = 1.054571817e-34; // J·s
const ME = 9.1093837015e-31; // kg
const E = 1.602176634e-19; // C, also J per eV
const MU_B = 9.2740100783e-24; // J/T
const G_E = 2.00231930436256;
const A0 = 5.29177210903e-11; // m

// CODATA 2018 and 2022 differ by at most 1.4e-9 (relative) in m_e, μ_B and a₀, and a product of them by at most
// about 3e-9. That is the freedom the contract leaves.
const REL = 3e-9;
const NM = 1e-9;

describe('wave lab units (ħ = mₑ = 1, length 1 nm)', () => {
  it('energy unit ħ²/(mₑ·nm²) in eV', () => {
    expectRel(WAVE_ENERGY_EV, (HBAR * HBAR) / (ME * NM * NM) / E, REL, 'WAVE_ENERGY_EV');
  });
  it('time unit mₑ·nm²/ħ in fs', () => {
    expectRel(WAVE_TIME_FS, ((ME * NM * NM) / HBAR) * 1e15, REL, 'WAVE_TIME_FS');
  });
});

describe('atomic units', () => {
  it('Bohr radius in nm', () => {
    expectRel(BOHR_NM, A0 / NM, REL, 'BOHR_NM');
  });
  it('Hartree energy ħ²/(mₑ·a₀²) in eV', () => {
    expectRel(HARTREE_EV, (HBAR * HBAR) / (ME * A0 * A0) / E, REL, 'HARTREE_EV');
  });
  it('atomic time mₑ·a₀²/ħ in fs', () => {
    expectRel(ATOMIC_TIME_FS, ((ME * A0 * A0) / HBAR) * 1e15, REL, 'ATOMIC_TIME_FS');
  });
});

describe('GAMMA_E', () => {
  it('is gₑ·μ_B/ħ in rad/ns per mT', () => {
    // rad/s per T → rad/ns per mT: ·1e-9 (s per ns) ·1e-3 (T per mT).
    expectRel(GAMMA_E, ((G_E * MU_B) / HBAR) * 1e-12, REL, 'GAMMA_E');
  });
});
