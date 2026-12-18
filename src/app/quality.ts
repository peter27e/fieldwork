import { signal, type Signal } from '../ui/signals';

export type QualityPreset = 'auto' | 'low' | 'medium' | 'high' | 'ultra';

export interface QualityState {
  preset: QualityPreset;
  /** Upper bound on the device pixel ratio used for rendering. */
  dprCap: number;
  /** Fraction of the capped resolution actually rendered (auto-scaled). */
  renderScale: number;
  /** Multiplier for simulation resolution (particle counts, grid sizes). */
  simScale: number;
  bloom: boolean;
}

const PRESETS: Record<Exclude<QualityPreset, 'auto'>, Omit<QualityState, 'preset' | 'renderScale'>> = {
  low: { dprCap: 1, simScale: 0.5, bloom: false },
  medium: { dprCap: 1.25, simScale: 0.75, bloom: true },
  high: { dprCap: 1.5, simScale: 1, bloom: true },
  ultra: { dprCap: 2, simScale: 2, bloom: true },
};

export const QUALITY_PRESETS: QualityPreset[] = ['auto', 'low', 'medium', 'high', 'ultra'];

function presetState(preset: QualityPreset): QualityState {
  const base = PRESETS[preset === 'auto' ? 'high' : preset];
  return { preset, renderScale: 1, ...base };
}

/**
 * Quality settings plus automatic resolution scaling. In 'auto', the render scale follows
 * the measured frame time: it drops when frames take longer than ~18 ms and recovers
 * slowly when there is headroom. Fixed presets keep the render scale at 1.
 */
export class QualityManager {
  readonly state: Signal<QualityState>;
  private ema = 16.7;
  private slowFor = 0;
  private fastFor = 0;

  constructor(initial: QualityPreset = 'auto') {
    this.state = signal(presetState(initial));
  }

  setPreset(p: QualityPreset): void {
    this.state.value = presetState(p);
  }

  /** Feed the duration of the last frame in milliseconds. */
  /** Smoothed frame rate (exponential moving average of the frame time, ~20 frames). */
  fps(): number {
    return 1000 / this.ema;
  }

  frame(ms: number): void {
    if (!(ms > 0 && ms < 250)) return;
    this.ema += (ms - this.ema) * 0.05;
    const s = this.state.peek();
    if (s.preset !== 'auto') return;
    if (this.ema > 18.5) {
      this.slowFor += ms;
      this.fastFor = 0;
    } else if (this.ema < 13) {
      this.fastFor += ms;
      this.slowFor = 0;
    } else {
      this.slowFor = 0;
      this.fastFor = 0;
    }
    if (this.slowFor > 800 && s.renderScale > 0.5) {
      this.state.value = { ...s, renderScale: Math.max(0.5, +(s.renderScale - 0.1).toFixed(2)) };
      this.slowFor = 0;
    } else if (this.fastFor > 3000 && s.renderScale < 1) {
      this.state.value = { ...s, renderScale: Math.min(1, +(s.renderScale + 0.05).toFixed(2)) };
      this.fastFor = 0;
    }
  }

  get frameMs(): number {
    return this.ema;
  }
}
