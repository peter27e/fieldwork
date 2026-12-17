import { describe, expect, it } from 'vitest';
import { PARTICLES, UNITS, fromSI, toSI } from '../../../src/physics/vectors/units';
import { OUR_UNIVERSE, mu0 } from '../../../src/physics/vectors/types';
import { EPS, expectRel, mulberry32 } from '../helpers';

// CODATA 2022 values as fixed in the contract.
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

// Derived quantities involve a handful of multiplications and divisions: ≲ 10 ε relative.
const REL = 16 * EPS;

describe('UNITS', () => {
  it('has the base units of the contract (1 cm, 1 nC, 1 cm/c) and CODATA 2022 constants', () => {
    expectRel(UNITS.L0_m, L0, REL, 'L0');
    expectRel(UNITS.Q0_C, Q0, REL, 'Q0');
    expectRel(UNITS.T0_s, T0, REL, 'T0');
    expectRel(UNITS.T0_s, 3.3356409519815204e-11, 1e-12, 'T0 ≈ 33.36 ps');
    expectRel(UNITS.c_m_per_s, c, 0, 'c');
    expectRel(UNITS.eps0_SI, eps0, 0, 'ε₀');
    expectRel(UNITS.e_C, e, 0, 'e');
  });

  it('derives μ₀ = 1/(ε₀·c²), consistent with CODATA 2022 μ₀ = 1.25663706127e-6 H/m', () => {
    expectRel(UNITS.mu0_SI, 1 / (eps0 * c * c), REL, 'μ₀');
    // CODATA quotes ε₀ and μ₀ to 11–12 digits; they agree with μ₀·ε₀·c² = 1 to ~1e-11.
    expectRel(UNITS.mu0_SI, 1.25663706127e-6, 1e-10, 'μ₀ vs CODATA');
  });

  it('derives M₀, E₀, B₀, I₀, φ₀, W₀ as in the contract', () => {
    expectRel(UNITS.M0_kg, M0, REL, 'M0');
    // M₀ = Q₀²·T₀²/(ε₀·L₀³) = μ₀·Q₀²/L₀
    expectRel(UNITS.M0_kg, (UNITS.mu0_SI * Q0 * Q0) / L0, REL, 'M0 = μ₀Q₀²/L₀');
    expectRel(UNITS.E0_V_per_m, E0, REL, 'E0');
    expectRel(UNITS.B0_T, B0, REL, 'B0');
    expectRel(UNITS.I0_A, I0, REL, 'I0');
    expectRel(UNITS.PHI0_V, PHI0, REL, 'φ0');
    expectRel(UNITS.W0_J, W0, REL, 'W0');
    // The rounded values quoted in the contract (4 significant digits).
    expectRel(UNITS.M0_kg, 1.2566e-22, 1e-4, 'M0 ≈ 1.2566e-22 kg');
    expectRel(UNITS.E0_V_per_m, 1.1294e6, 1e-4, 'E0 ≈ 1.1294e6 V/m');
    expectRel(UNITS.B0_T, 3.767e-3, 1e-3, 'B0 ≈ 3.767e-3 T');
    expectRel(UNITS.I0_A, 29.98, 1e-3, 'I0 ≈ 29.98 A');
    expectRel(UNITS.PHI0_V, 11294, 1e-4, 'φ0 ≈ 11 294 V');
  });

  it('makes M₀·c² = W₀, so natural energy m·c² converts consistently', () => {
    expectRel(UNITS.M0_kg * c * c, UNITS.W0_J, REL, 'M0·c² = W0');
  });
});

describe('toSI / fromSI', () => {
  const keys = [
    'length',
    'time',
    'charge',
    'mass',
    'efield',
    'bfield',
    'current',
    'potential',
    'energy',
    'energyEV',
  ] as const;
  const scale: Record<(typeof keys)[number], number> = {
    length: L0,
    time: T0,
    charge: Q0,
    mass: M0,
    efield: E0,
    bfield: B0,
    current: I0,
    potential: PHI0,
    energy: W0,
    energyEV: W0 / e,
  };

  for (const k of keys) {
    it(`${k}: toSI multiplies by the unit, fromSI inverts it`, () => {
      const rand = mulberry32(k.length * 31);
      for (let i = 0; i < 20; i++) {
        const x = (rand() * 2 - 1) * 10 ** (rand() * 12 - 6);
        expectRel(toSI[k](x), x * scale[k], REL, `toSI.${k}`);
        // Round trip: one multiplication and one division.
        expectRel(fromSI[k](toSI[k](x)), x, 4 * EPS, `round trip ${k}`);
      }
    });
  }

  it('1 nC at 1 cm gives E = 1/(4π·ε₀)·1e-9/1e-4 = 8.98755178617e4 V/m', () => {
    const natural = 1 / (4 * Math.PI * OUR_UNIVERSE.eps0 * 1 * 1); // q = 1, r = 1, ε₀ = 1
    expectRel(toSI.efield(natural), 1e-9 / (4 * Math.PI * eps0 * 1e-4), REL, 'Coulomb in SI');
    // The pre-2019 exact value (μ₀ = 4π·1e-7) is 8.9875517873681764e4; CODATA 2022 ε₀ differs
    // from it by 1.3e-10 relative, so agreement is to ~2e-10, not to round-off.
    expectRel(toSI.efield(natural), 8.9875517873681764e4, 2e-10, 'Coulomb vs k = 8.98755e9');
  });

  it('1 natural current unit through a wire at 1 cm gives the SI μ₀·I/(2π·ρ)', () => {
    const Bnat = mu0(OUR_UNIVERSE) * 1 / (2 * Math.PI * 1);
    const Bsi = (UNITS.mu0_SI * toSI.current(1)) / (2 * Math.PI * toSI.length(1));
    expectRel(toSI.bfield(Bnat), Bsi, REL, 'wire field in SI');
  });

  it('kinetic energy ½·m·v² converts like ½·m_SI·(v·c)² (v in units of c)', () => {
    const m = 3.7;
    const v = 0.01;
    expectRel(toSI.energy(0.5 * m * v * v), 0.5 * toSI.mass(m) * (v * c) ** 2, REL, '½mv²');
  });

  it('potential q/(4π·ε₀·r) converts like the SI Coulomb potential', () => {
    const q = 2.5;
    const r = 3;
    const phi = q / (4 * Math.PI * r);
    expectRel(toSI.potential(phi), toSI.charge(q) / (4 * Math.PI * eps0 * toSI.length(r)), REL, 'φ');
  });
});

describe('PARTICLES', () => {
  it('electron, positron, proton, alpha have CODATA charges and masses in natural units', () => {
    const expected = {
      electron: { q: -e / Q0, m: me / M0 },
      positron: { q: e / Q0, m: me / M0 },
      proton: { q: e / Q0, m: mp / M0 },
      alpha: { q: (2 * e) / Q0, m: ma / M0 },
    } as const;
    for (const [kind, ex] of Object.entries(expected)) {
      const p = PARTICLES[kind as keyof typeof expected];
      expectRel(p.q, ex.q, REL, `${kind} q`);
      expectRel(p.m, ex.m, REL, `${kind} m`);
      expect(typeof p.label).toBe('string');
      expect(p.label.length).toBeGreaterThan(0);
    }
  });

  it('rest energies m·c² are 0.51099895069 MeV (e), 938.27208943 MeV (p), 3727.3794118 MeV (α)', () => {
    // c = 1 in natural units, so m·c² = m. CODATA quotes these to 11 digits.
    expectRel(toSI.energyEV(PARTICLES.electron.m), 510998.95069, 1e-10, 'mₑc²');
    expectRel(toSI.energyEV(PARTICLES.proton.m), 938.27208943e6, 1e-10, 'mₚc²');
    expectRel(toSI.energyEV(PARTICLES.alpha.m), 3727.3794118e6, 1e-10, 'm_αc²');
  });

  it('electron cyclotron angular frequency in 1 mT is e·B/mₑ = 1.75882000838e8 rad/s', () => {
    const p = PARTICLES.electron;
    const B = fromSI.bfield(1e-3);
    const omegaNatural = (Math.abs(p.q) * B) / p.m; // per natural time unit
    const omegaSI = omegaNatural / UNITS.T0_s;
    expectRel(omegaSI, (e * 1e-3) / me, 32 * EPS, 'ω_c from natural units');
    expectRel(omegaSI, 1.75882000838e8, 1e-10, 'ω_c vs CODATA e/mₑ · 1 mT (11 digits)');
  });
});
