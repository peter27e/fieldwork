/**
 * Units of the Quantum mode (CODATA 2018).
 * Wave lab: ħ = mₑ = 1 and lengths in nm, so energies come in ħ²/(mₑ·nm²) and times in mₑ·nm²/ħ.
 * Atoms: Hartree atomic units, ħ = mₑ = e = 4πε₀ = 1.
 */
const HBAR = 1.054571817e-34; // J·s
const E_MASS = 9.1093837015e-31; // kg
const E_CHARGE = 1.602176634e-19; // C
const BOHR_MAGNETON = 9.2740100783e-24; // J/T
const G_ELECTRON = 2.00231930436256;

/** ħ²/(mₑ·nm²) in eV. */
export const WAVE_ENERGY_EV = (HBAR * HBAR) / (E_MASS * 1e-18) / E_CHARGE;
/** mₑ·nm²/ħ in fs. */
export const WAVE_TIME_FS = ((E_MASS * 1e-18) / HBAR) * 1e15;
/** Bohr radius in nm. */
export const BOHR_NM = 0.0529177210903;
export const HARTREE_EV = 27.211386245988;
/** ħ/E_h in fs. */
export const ATOMIC_TIME_FS = 0.024188843265857;
/** |γ| of the electron, gₑ·μ_B/ħ, in rad/ns per mT. */
export const GAMMA_E = ((G_ELECTRON * BOHR_MAGNETON) / HBAR) * 1e-12;
/** Vacuum wavelength in nm of light whose photons have this energy (hartree): h·c/E, with h·c = 1239.841984 eV·nm. */
export const wavelengthNm = (hartree: number): number => 1239.841984 / (hartree * HARTREE_EV);
