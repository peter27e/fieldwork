/** Colours with a fixed meaning in Matrices mode (sRGB hex), shared by the scene, the formulas and the legend. */

/** Direction of the first, second and third basis vector, and everything parallel to them. */
export const BASIS_COLORS = ['#ff8a4c', '#3ad6a4', '#7aa8ff'] as const;
/** Directions that A only stretches (real eigenvectors), and the turning plane of a complex pair. */
export const EIGEN_COLOR = '#ffe27a';
/** Singular directions vᵢ ↦ σᵢ·uᵢ. */
export const SINGULAR_COLOR = '#ff8fd0';
/** Challenge outline and marked arrow. */
export const TARGET_COLOR = '#8dffb0';
/** Just under the bloom threshold: a pure white arrow would glare. */
export const VECTOR_COLOR = '#c4d0dc';
export const CLOUD_COLOR = '#9fd8ff';
/** Objects and arrows as they were before the map. */
export const SOURCE_COLOR = '#6b7887';
