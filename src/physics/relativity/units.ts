/** Constants for the relativity scenes (docs/contracts/milestone4-physics.md). */
export const C_SI = 299792458; // m/s, exact
export const GM_SUN = 1.32712440018e20; // m³/s²
export const AU_M = 1.495978707e11; // m, exact
/** GM/c² of the sun in metres. */
export const SUN_LENGTH_M = GM_SUN / (C_SI * C_SI);
/** GM/c³ of the sun in seconds. */
export const SUN_TIME_S = SUN_LENGTH_M / C_SI;
