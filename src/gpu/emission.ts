/**
 * Deterministic emission schedule of GpuSwarm (pure TypeScript, mirrored by the compute shader in gpuSwarm.ts).
 *
 * Slot i belongs to gun g = i mod G. The gun's slots k = ⌊i/G⌋ = 0 … n_g − 1 are born at the evenly
 * spaced phases φ = (k + ½)/n_g · L of a repeating cycle of length L (the maximum age), so each gun
 * emits n_g/L particles per unit time. A particle lives until its slot's next birth, unless it leaves
 * the workspace first; then the slot waits, dead, for that birth.
 */
export function gunOfSlot(slot: number, gunCount: number): number {
  return slot % gunCount;
}

export function slotsOfGun(gun: number, slotCount: number, gunCount: number): number {
  return Math.floor((slotCount - gun + gunCount - 1) / gunCount);
}

export function birthPhase(slot: number, slotCount: number, gunCount: number, cycle: number): number {
  const g = gunOfSlot(slot, gunCount);
  const k = Math.floor(slot / gunCount);
  return ((k + 0.5) / slotsOfGun(g, slotCount, gunCount)) * cycle;
}
