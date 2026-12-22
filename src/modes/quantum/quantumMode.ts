import { MultiSceneMode } from '../multiScene';
import { AtomScene } from './atomScene';
import { ATOM_PRESETS } from './sim/atomModel';
import { SPIN_PRESETS } from './sim/spinModel';
import { WAVE_PRESETS } from './sim/waveModel';
import { SpinScene } from './spinScene';
import { WaveScene } from './waveScene';

export class QuantumMode extends MultiSceneMode {
  constructor() {
    super('quantum', 'Quantum', [
      { id: 'waves', title: 'Wave lab', presets: Object.keys(WAVE_PRESETS), open: (h) => new WaveScene(h) },
      { id: 'atoms', title: 'Atoms', presets: Object.keys(ATOM_PRESETS), open: (h) => new AtomScene(h) },
      { id: 'spin', title: 'Spin', presets: Object.keys(SPIN_PRESETS), open: (h) => new SpinScene(h) },
    ]);
  }
}
