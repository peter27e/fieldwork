/** The film that opens Strings on the first visit, and whenever one asks for it: about half a minute from a diamond down to a string. It has a clock of its own; the scene waits behind it. */
import { h } from '../../../ui/dom';
import { signal } from '../../../ui/signals';
import type { ModeContext, ModeIntro } from '../../mode';
import { IntroPanel } from './introPanel';
import { IntroView } from './introView';
import { END, heightAt, stillAt } from './journey';

/** Seconds in which the scene comes out of the dark after it. */
const LIFT = 0.9;
/** Light that flies past leaves a trail this long, s. */
const SHUTTER = 1 / 50;

export class Intro implements ModeIntro {
  readonly playing = signal(false);
  private view: IntroView | null = null;
  private panel: IntroPanel | null = null;
  private t = 0;
  private held = false;
  /** For people who have asked their system for less motion: pictures instead of a dive. */
  private still = false;
  private size: [number, number] = [1, 1];

  constructor(private readonly ctx: ModeContext) {}

  play(): void {
    this.t = 0;
    this.held = false;
    if (this.playing.peek()) return;
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.view = new IntroView(this.ctx.post);
    this.view.resize(...this.size);
    this.panel = new IntroPanel(this.ctx.overlay, () => this.end());
    this.ctx.overlay.classList.add('filming');
    this.ctx.canvas.style.cursor = '';
    this.playing.value = true;
  }

  advance(seconds: number): void {
    // a page that was asleep, or a slow first picture, does not jump ahead
    if (!this.held) this.t += Math.min(seconds, 0.1);
    if (this.t >= END) this.end();
  }

  seek(seconds: number): void {
    this.t = Math.min(END - 1e-3, Math.max(0, seconds));
    this.held = true;
  }

  render(): void {
    const { t, view } = this;
    if (!view) return;
    const { height, light } = this.still ? stillAt(t) : { height: heightAt(t), light: Math.min(1, (END - t) / 0.5) };
    view.draw(t, height, light, this.still ? 0 : heightAt(t - SHUTTER) - height);
    this.panel!.draw(t, height, this.size[1], view.marks(height));
  }

  end(): void {
    if (!this.playing.peek()) return;
    this.close();
    const dark = h('div.film-dark', { style: `animation-duration: ${LIFT}s` });
    dark.addEventListener('animationend', () => dark.remove());
    this.ctx.overlay.append(dark);
    this.playing.value = false;
  }

  onKey(e: KeyboardEvent): boolean {
    if (e.key === 'Escape' || e.key === 'Enter') this.end();
    else if (e.key === ' ') this.panel!.hold((this.held = !this.held));
    else return false;
    return true;
  }

  resize(width: number, height: number): void {
    this.size = [width, height];
    this.view?.resize(width, height);
  }

  private close(): void {
    this.view?.dispose();
    this.panel?.dispose();
    this.view = null;
    this.panel = null;
    this.ctx.overlay.classList.remove('filming');
  }

  dispose(): void {
    this.close();
  }
}
