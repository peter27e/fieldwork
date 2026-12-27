/** What stands beside the picture of the film: the text, the scale of sizes with the part that nobody has seen, the powers of ten on the rings, and the way out. */
import { h } from '../../../ui/dom';
import { DARK, LANDMARKS, SIZES, captionAt } from './journey';

const TOP = Math.log10(SIZES.stone);
const BOTTOM = Math.log10(SIZES.string);
const EDGE = Math.round(Math.log10(DARK.from));
/** Share of the scale above this size. */
const down = (power: number): number => Math.min(1, Math.max(0, (TOP - power) / (TOP - BOTTOM)));
/** What fills the picture well is smaller than the picture, by so many powers of ten. */
const WITHIN = 0.33;

/** 10⁻¹⁹ m, with an exponent large enough to read. */
class Power {
  readonly root: HTMLElement;
  private readonly raised = h('sup');
  private shown = NaN;

  constructor(spec: 'span' | 'span.film-ring', power = NaN) {
    this.root = h(spec, {}, '10', this.raised, ' m');
    this.set(power);
  }

  set(power: number): void {
    if (power === this.shown) return;
    this.shown = power;
    this.raised.textContent = `−${Math.abs(power)}`;
  }
}

export class IntroPanel {
  readonly root: HTMLElement;
  private readonly text = h('p.film-text', { 'aria-live': 'polite' });
  private readonly size = new Power('span');
  private readonly here = h('div.here', {}, this.size.root);
  private readonly scale: HTMLElement;
  private readonly rings = [0, 1, 2].map(() => new Power('span.film-ring'));

  constructor(host: HTMLElement, skip: () => void) {
    const marks = LANDMARKS.map((l) => h('div.mark', { style: `top: ${(100 * down(l.power)).toFixed(2)}%` }, new Power('span', Math.round(l.power)).root, l.text));
    const edge = 100 * down(EDGE);
    this.scale = h('div.film-scale', { 'aria-hidden': 'true' }, h('div.seen', { style: `height: ${edge.toFixed(2)}%` }), h('div.unseen', { style: `top: ${edge.toFixed(2)}%` }), ...marks, this.here);
    this.root = h(
      'div.film', {},
      ...this.rings.map((r) => r.root), this.scale, this.text,
      h('div.film-foot', {}, h('span.badge.ILLUSTRATION', {}, 'ILLUSTRATION'), 'Sizes are real, but that of a string is a guess. The looks are made up.'),
      h('p.film-held', {}, 'Paused, ', h('kbd', {}, 'Space'), ' goes on'),
      h('button.film-skip', { onclick: skip }, 'Skip ', h('kbd', {}, 'Esc')),
    );
    host.append(this.root);
  }

  /** The moment t with a picture 10^z m high, `height` pixels; the rings that stand in it. */
  draw(t: number, z: number, height: number, rings: { power: number; radius: number; light: number }[]): void {
    const { caption, light } = captionAt(t);
    if (caption && this.text.textContent !== caption.text) this.text.textContent = caption.text;
    this.text.style.opacity = light.toFixed(3);
    this.scale.style.opacity = Math.min(1, Math.max(0, (t - 1) / 1.2, 0)).toFixed(3);
    const size = z - WITHIN;
    this.here.style.top = `${(100 * down(size)).toFixed(2)}%`;
    this.here.classList.toggle('dark', size < EDGE);
    this.size.set(Math.round(Math.max(BOTTOM, size)));
    for (const own of this.rings) own.root.style.opacity = '0';
    for (const r of rings) {
      const own = this.rings[Math.abs(r.power) % this.rings.length]!;
      const el = own.root;
      const at = r.radius * height * Math.SQRT1_2;
      // small rings have no room for a number
      const on = r.light * Math.min(1, Math.max(0, (r.radius - 0.06) / 0.06));
      if (on === 0) continue;
      el.style.opacity = on.toFixed(3);
      el.classList.toggle('dark', r.power < EDGE);
      el.classList.toggle('edge', r.power === EDGE);
      el.style.transform = `translate(${at.toFixed(1)}px, ${(-at).toFixed(1)}px)`;
      own.set(r.power);
    }
  }

  /** The film stands still, because the user wants it to. */
  hold(on: boolean): void {
    this.root.classList.toggle('held', on);
  }

  dispose(): void {
    this.root.remove();
  }
}
