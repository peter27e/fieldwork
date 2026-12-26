/** The ladder of masses: a rung for every level, on it a dot for every spin there is, and a star for the state one has built. A press on a dot builds a state that belongs there. */
import { fmt } from '../../physics/core/format';
import { FlatPanel, PANEL_SIDE, type XY } from '../../ui/flatPanel';
import { LEFT_COLOR, MASSLESS_COLOR, RIGHT_COLOR, SPIN_COLOR, STATE_COLOR } from './colors';
import { CRITICAL } from './sim/vibrationModel';
import type { Rung, VibrationSim } from './sim/vibrationSim';

const HEIGHT = 238;
const MIDDLE = 142;
const DIM = '#8c96a3';
const FAINT = '#5f6a78';
const WARN = '#ff8a7a';

/** 24, 104 976, 1.15·10¹² */
export const many = (n: number): string => (n < 1e7 ? String(n).replace(/\B(?=(\d{3})+$)/g, ' ') : fmt(n, 3));

/** A whole number as such, any other with `digits` decimals. */
export const neat = (x: number, digits = 2): string => (Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : x.toFixed(digits)).replace('-', '−');

const row = (level: number): number => HEIGHT - 30 - 29 * level;

export class LadderPanel extends FlatPanel {
  private pointer: XY | null = null;
  private hover: { level: number; spin: number } | null = null;
  /** Where the star is on its way to the state. */
  private star: XY | null = null;
  private clock = 0;
  private drawn = '';

  constructor(overlay: HTMLElement, private readonly on: { pick(level: number, spin: number): void }) {
    super(overlay, 'Ladder of masses', HEIGHT);
    const place = (e: PointerEvent): XY => {
      const c = this.canvas.getBoundingClientRect();
      return [e.clientX - c.left, e.clientY - c.top];
    };
    this.canvas.addEventListener('pointermove', (e) => (this.pointer = place(e)));
    this.canvas.addEventListener('pointerleave', () => (this.pointer = null));
    this.canvas.addEventListener('click', (e) => {
      const d = this.dotAt(place(e as PointerEvent));
      if (d) this.on.pick(d.level, d.spin);
    });
  }

  private rungs: readonly Rung[] = [];
  private gap = 7;

  private dotAt([x, y]: XY): { level: number; spin: number } | null {
    let best: { level: number; spin: number } | null = null;
    let near = 11;
    for (const r of this.rungs) {
      const most = (r.spins.length - 1) / 2;
      r.spins.forEach((n, i) => {
        const off = Math.hypot(x - (MIDDLE + (i - most) * this.gap), y - row(r.level));
        if (n > 0 && off < near) [best, near] = [{ level: r.level, spin: i - most }, off];
      });
    }
    return best;
  }

  /** True once the star has arrived. */
  get settled(): boolean {
    return this.drawn !== '' && !this.drawn.includes('moving');
  }

  draw(sim: VibrationSim): void {
    const { setup } = sim;
    const [N, Nt] = sim.levels();
    const spin = sim.spin();
    this.rungs = sim.ladder();
    this.gap = setup.open ? 13 : 7.4;
    // the ladder can also change under a pointer that rests
    this.hover = this.pointer && this.dotAt(this.pointer);
    this.canvas.style.cursor = this.hover ? 'pointer' : '';
    const time = performance.now();
    const dt = Math.min(0.05, (time - this.clock) / 1000);
    this.clock = time;
    const to: XY = [MIDDLE + spin * this.gap, row(N)];
    if (!this.star || !sim.matched()) this.star = to;
    const f = 1 - Math.exp(-11 * dt);
    const next: XY = [this.star[0] + f * (to[0] - this.star[0]), this.star[1] + f * (to[1] - this.star[1])];
    this.star = Math.hypot(next[0] - to[0], next[1] - to[1]) < 0.2 ? to : next;
    const key = JSON.stringify([setup, this.hover, this.star, this.star === to ? 0 : 'moving']);
    if (key === this.drawn) return;
    this.drawn = key;
    this.paint(sim, N, Nt);
  }

  private paint(sim: VibrationSim, N: number, Nt: number): void {
    const { g } = this;
    const { dimensions, open } = sim.setup;
    this.clear();
    this.text('α′M²', [8, 13], DIM);
    this.text('spin', [MIDDLE, 13], DIM, 'center');
    this.text('states', [PANEL_SIDE - 8, 13], DIM, 'right');
    const [from, to] = [52, PANEL_SIDE - 66];
    const most = Math.log(this.rungs.at(-1)!.states);
    for (const r of this.rungs) {
      const y = row(r.level);
      const here = sim.matched() && r.level === N;
      const wrong = r.level === 1 && dimensions !== CRITICAL;
      this.line([[from, y], [to, y]], here ? STATE_COLOR : '#6f7dff', 1, here ? 0.5 : 0.28);
      this.text(neat(r.mass2), [46, y + 3.5], here ? '#ffffff' : wrong ? WARN : DIM, 'right');
      this.text(many(r.states), [PANEL_SIDE - 8, y + 3.5], here ? '#ffffff' : wrong ? WARN : FAINT, 'right');
      const top = (r.spins.length - 1) / 2;
      r.spins.forEach((n, i) => {
        if (n === 0) return;
        const share = Math.log(n) / most;
        this.dot([MIDDLE + (i - top) * this.gap, y], 1.4 + 2 * share, wrong ? WARN : '#a9b4ff', 0.4 + 0.5 * share);
      });
    }
    // where a particle has no mass: on a rung only in 26 dimensions
    const zero = row((dimensions - 2) / 24);
    this.line([[from, zero], [to, zero]], MASSLESS_COLOR, 1, 0.75, [2, 4]);
    this.text('no mass', [from + 2, zero + (dimensions > CRITICAL ? -5 : 11)], MASSLESS_COLOR);
    if (this.hover) {
      g.strokeStyle = SPIN_COLOR;
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(MIDDLE + this.hover.spin * this.gap, row(this.hover.level), 6.5, 0, 2 * Math.PI);
      g.stroke();
    }
    if (sim.matched()) {
      const [x, y] = this.star!;
      const glow = g.createRadialGradient(x, y, 0, x, y, 15);
      glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      glow.addColorStop(0.22, 'rgba(255, 214, 240, 0.6)');
      glow.addColorStop(1, 'rgba(255, 122, 224, 0)');
      g.fillStyle = glow;
      g.beginPath();
      g.arc(x, y, 15, 0, 2 * Math.PI);
      g.fill();
    } else {
      // two waves on two rungs: no state
      const [a, b]: [XY, XY] = [[MIDDLE - 16, row(N)], [MIDDLE + 16, row(Nt)]];
      this.line([a, b], WARN, 1, 0.8, [3, 4]);
      this.dot(a, 4.5, LEFT_COLOR);
      this.dot(b, 4.5, RIGHT_COLOR);
    }
    const h = this.hover;
    if (h) {
      const n = this.rungs[h.level]!;
      const own = n.spins[h.spin + (n.spins.length - 1) / 2]!;
      this.numbers(`level ${h.level}, spin ${signed(h.spin)}`, `${many(own)} state${own === 1 ? '' : 's'}`);
    } else if (sim.matched()) this.numbers(open ? `level ${N}` : `levels ${N} and ${Nt}`, `spin ${signed(sim.spin())}`, `1 of ${many(sim.states()!)}`);
    else this.numbers(`left ${N}, right ${Nt}`, 'they have to be equal');
  }
}

export const signed = (n: number): string => (n < 0 ? `−${-n}` : String(n));
