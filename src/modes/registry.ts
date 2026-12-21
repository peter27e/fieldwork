import type { Mode, ModeId } from './mode';
import { VectorsMode } from './vectors/vectorsMode';
import { MatricesMode } from './matrices/matricesMode';

export interface ModeEntry {
  id: ModeId;
  title: string;
  tagline: string;
  built: boolean;
  create?: () => Mode;
}

export const MODES: ModeEntry[] = [
  { id: 'vectors', title: 'VECTORS', tagline: 'fields and forces', built: true, create: () => new VectorsMode() },
  { id: 'matrices', title: 'MATRICES', tagline: 'space as clay', built: true, create: () => new MatricesMode() },
  { id: 'tensors', title: 'TENSORS', tagline: 'what does not depend on your axes', built: false },
  { id: 'relativity', title: 'RELATIVITY', tagline: 'light, clocks and curved paths', built: false },
  { id: 'quantum', title: 'QUANTUM', tagline: 'waves of probability', built: false },
  { id: 'strings', title: 'STRINGS', tagline: 'an unconfirmed framework', built: false },
];

export const modeEntry = (id: ModeId): ModeEntry => {
  const e = MODES.find((m) => m.id === id);
  if (!e) throw new Error(`unknown mode ${id}`);
  return e;
};
