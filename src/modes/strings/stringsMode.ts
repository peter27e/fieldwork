import { MultiSceneMode } from '../multiScene';
import { MotionScene } from './motionScene';
import { MOTION_PRESETS } from './sim/motionModel';
import { VIBRATION_PRESETS } from './sim/vibrationModel';
import { VibrationScene } from './vibrationScene';

export class StringsMode extends MultiSceneMode {
  readonly note = 'String theory is a mathematical framework. No experiment has confirmed it so far.';

  constructor() {
    super('strings', 'Strings', [
      { id: 'motion', title: 'Moving string', presets: Object.keys(MOTION_PRESETS), open: (h) => new MotionScene(h) },
      { id: 'vibrations', title: 'Vibrations', presets: Object.keys(VIBRATION_PRESETS), open: (h) => new VibrationScene(h) },
    ]);
  }
}
