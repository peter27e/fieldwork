import type { ModeContext } from '../mode';
import { MultiSceneMode } from '../multiScene';
import { CircleScene } from './circleScene';
import { Intro } from './intro/intro';
import { MotionScene } from './motionScene';
import { ShapeScene } from './shapeScene';
import { CIRCLE_PRESETS } from './sim/circleModel';
import { MOTION_PRESETS } from './sim/motionModel';
import { SHAPE_PRESETS } from './sim/shapeModel';
import { VIBRATION_PRESETS } from './sim/vibrationModel';
import { VibrationScene } from './vibrationScene';

export class StringsMode extends MultiSceneMode {
  readonly note = 'String theory is a mathematical framework. No experiment has confirmed it so far.';
  intro!: Intro;

  constructor() {
    super('strings', 'Strings', [
      { id: 'motion', title: 'Moving string', presets: Object.keys(MOTION_PRESETS), open: (h) => new MotionScene(h) },
      { id: 'vibrations', title: 'Vibrations', presets: Object.keys(VIBRATION_PRESETS), open: (h) => new VibrationScene(h) },
      { id: 'circle', title: 'Hidden circle', presets: Object.keys(CIRCLE_PRESETS), open: (h) => new CircleScene(h) },
      { id: 'shape', title: 'Hidden shape', presets: Object.keys(SHAPE_PRESETS), open: (h) => new ShapeScene(h) },
    ]);
  }

  override init(ctx: ModeContext, sceneId: string): void {
    this.intro = new Intro(ctx);
    super.init(ctx, sceneId);
  }

  override render(alpha: number): void {
    if (this.intro.playing.peek()) this.intro.render();
    else super.render(alpha);
  }

  override resize(width: number, height: number): void {
    super.resize(width, height);
    this.intro.resize(width, height);
  }

  override dispose(): void {
    this.intro.dispose();
    super.dispose();
  }
}
