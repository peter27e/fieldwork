/** Colours with a fixed meaning in Tensors mode (sRGB hex), shared by the scenes, the formulas and the legends. */

/** The player's three axes; on a surface the first two. */
export const AXIS_COLORS = ['#ff8a4c', '#3ad6a4', '#7aa8ff'] as const;
/** The object itself, which does not care about axes: the force on the cut, an arrow on the surface. */
export const OBJECT_COLOR = '#e8eef5';
/** The part of a force straight out of the cut: the scale of pull and push at 72 % on either side. */
export const PULL_COLOR = '#cd9f56';
export const PUSH_COLOR = '#47b9d2';
/** The part of a force along the cut. */
export const SHEAR_COLOR = '#d79bff';
/** Main directions. */
export const MAIN_COLOR = '#ffe27a';
/** The material gives way. */
export const YIELD_COLOR = '#ff5a4d';
export const EDGE_COLOR = '#7c8ba0';

/** Angular momentum, angular velocity, and the way of the spin axis. */
export const L_COLOR = '#ffe27a';
export const OMEGA_COLOR = '#7ee0ff';
export const TRACE_COLOR = '#c4b0ff';
export const POKE_COLOR = '#ff6fb5';
export const PIVOT_COLOR = '#ff8f7a';
export const STUFF_COLOR: Record<string, string> = { wood: '#b98a5a', aluminium: '#c3ccd6', steel: '#71859c', lead: '#6d72a3' };

/** Straightest paths, a carried arrow and its loop, what a challenge marks, and the way walked. */
export const PATH_COLOR = '#ffe27a';
export const CARRY_COLOR = '#ff8fd0';
export const LOOP_COLOR = '#e8eef5';
export const TARGET_COLOR = '#8dffb0';
export const TRAIL_COLOR = '#ff9d5c';
