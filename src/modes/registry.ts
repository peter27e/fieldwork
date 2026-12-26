import { QUANTUM_CHAPTER } from './quantum/learn';
import { QuantumMode } from './quantum/quantumMode';
import { RelativityMode } from './relativity/relativityMode';
import { RELATIVITY_CHAPTER } from './relativity/learn/learn';
import { TENSORS_CHAPTER } from './tensors/learn/learn';
import { TensorsMode } from './tensors/tensorsMode';
import type { Mode, ModeId } from './mode';
import { STRINGS_CHAPTER } from './strings/learn/learn';
import { StringsMode } from './strings/stringsMode';
import { VectorsMode } from './vectors/vectorsMode';
import { MatricesMode } from './matrices/matricesMode';
import { VECTORS_CHAPTER } from './vectors/learn';
import { MATRICES_CHAPTER } from './matrices/learn';
import type { LearnChapter } from '../ui/learnTypes';

export interface ModeEntry {
  id: ModeId;
  title: string;
  tagline: string;
  built: boolean;
  create?: () => Mode;
  /** The subject's pages in the Learn reader; every built mode has some. */
  learn?: LearnChapter;
}

export const MODES: ModeEntry[] = [
  { id: 'vectors', title: 'VECTORS', tagline: 'fields and forces', built: true, create: () => new VectorsMode(), learn: VECTORS_CHAPTER },
  { id: 'matrices', title: 'MATRICES', tagline: 'space as clay', built: true, create: () => new MatricesMode(), learn: MATRICES_CHAPTER },
  { id: 'tensors', title: 'TENSORS', tagline: 'what does not depend on your axes', built: true, create: () => new TensorsMode(), learn: TENSORS_CHAPTER },
  { id: 'relativity', title: 'RELATIVITY', tagline: 'light, clocks and curved paths', built: true, create: () => new RelativityMode(), learn: RELATIVITY_CHAPTER },
  { id: 'quantum', title: 'QUANTUM', tagline: 'waves of probability', built: true, create: () => new QuantumMode(), learn: QUANTUM_CHAPTER },
  { id: 'strings', title: 'STRINGS', tagline: 'an unconfirmed framework', built: true, create: () => new StringsMode(), learn: STRINGS_CHAPTER },
];

export const modeEntry = (id: ModeId): ModeEntry => {
  const e = MODES.find((m) => m.id === id);
  if (!e) throw new Error(`unknown mode ${id}`);
  return e;
};
