import { MultiSceneMode } from '../multiScene';
import { BodyScene } from './bodyScene';
import { BODY_PRESETS } from './sim/bodyModel';
import { STRESS_PRESETS } from './sim/stressModel';
import { SURFACE_PRESETS } from './sim/surfaceModel';
import { StressScene } from './stressScene';
import { SurfaceScene } from './surfaceScene';

export class TensorsMode extends MultiSceneMode {
  constructor() {
    super('tensors', 'Tensors', [
      { id: 'stress', title: 'Stress', presets: Object.keys(STRESS_PRESETS), open: (h) => new StressScene(h) },
      { id: 'body', title: 'Inertia', presets: Object.keys(BODY_PRESETS), open: (h) => new BodyScene(h) },
      { id: 'surface', title: 'Curved surface', presets: Object.keys(SURFACE_PRESETS), open: (h) => new SurfaceScene(h) },
    ]);
  }
}
