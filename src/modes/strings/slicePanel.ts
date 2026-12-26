/** Where the pieces come from: every piece takes one fifth of the plane of z₁ and one of the plane of z₂. Below, a dial for the mixture of both imaginary directions that the shadow shows. */
import { quinticPoint, type Vec4 } from '../../physics/strings/quintic';
import { FlatPanel, PANEL_SIDE, type XY } from '../../ui/flatPanel';
import { HIDDEN_COLORS, PLAIN_COLOR } from './colors';
import type { Spot } from './shapeView';
import type { ShapeSim } from './sim/shapeSim';

const HEIGHT = 226;
const DIM = '#8c96a3';
/** Middles of both planes, and pixels for one unit. */
const PLANES: readonly [XY, XY] = [[76, 74], [220, 74]];
const UNIT = 50;
const DIAL: XY = [148, 180];
const ROUND = 32;
/** The dial snaps to whole steps of 15° when it is this close (degrees). */
const SNAP = 2;
const FIVE = 5;

const part = (z: Vec4, plane: 0 | 1): XY => [z[2 * plane]!, z[2 * plane + 1]!];
const spot = (z: Vec4, plane: 0 | 1): XY => { const [x, y] = part(z, plane); return [PLANES[plane][0] + UNIT * x, PLANES[plane][1] - UNIT * y]; };
/** A complex number, with a minus that is one. */
export const complex = ([x, y]: XY): string => `${x.toFixed(2)} ${y < 0 ? '−' : '+'} ${Math.abs(y).toFixed(2)} i`.replace('-', '−');

export class SlicePanel extends FlatPanel {
  private drawn = '';

  constructor(overlay: HTMLElement, on: { drag(alpha: number): void; end(): void }) {
    super(overlay, 'Both complex planes', HEIGHT);
    const { canvas } = this;
    let held = false;
    const place = (e: PointerEvent): XY => {
      const b = canvas.getBoundingClientRect();
      return [e.clientX - b.left - DIAL[0], DIAL[1] - (e.clientY - b.top)];
    };
    const near = ([x, y]: XY): boolean => Math.hypot(x, y) < ROUND + 12;
    const turn = ([x, y]: XY): void => {
      if (Math.hypot(x, y) < 4) return;
      const a = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
      const whole = Math.round(a / 15) * 15;
      on.drag(Math.abs(a - whole) < SNAP ? whole % 360 : a);
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !near(place(e))) return;
      held = true;
      canvas.setPointerCapture(e.pointerId);
      turn(place(e));
    });
    canvas.addEventListener('pointermove', (e) => {
      canvas.style.cursor = held ? 'grabbing' : near(place(e)) ? 'grab' : '';
      if (held) turn(place(e));
    });
    const end = (): void => {
      if (held) on.end();
      held = false;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  /** The net of the k-th fifth of a plane. */
  private fifth(plane: 0 | 1, k: number, alpha: number): void {
    const at = (x: number, y: number): XY => spot(plane === 0 ? quinticPoint(x, y, k, 0) : quinticPoint(x, y, 0, k), plane);
    const fine = 24;
    for (let i = -4; i <= 4; i++) this.line(Array.from({ length: fine + 1 }, (_, m) => at(i / 4, (m / fine) * (Math.PI / 2))), PLAIN_COLOR, i === 0 || Math.abs(i) === 4 ? 1.1 : 0.7, alpha);
    for (let j = 0; j <= 4; j++) this.line(Array.from({ length: 2 * fine + 1 }, (_, m) => at(-1 + m / fine, (j / 4) * (Math.PI / 2))), PLAIN_COLOR, j % 4 === 0 ? 1.1 : 0.7, alpha);
  }

  draw(sim: ShapeSim, hover: Spot | null, part_: number): void {
    const { pieces } = sim.setup;
    const degrees = sim.angle(part_);
    const key = JSON.stringify([pieces, degrees.toFixed(1), hover]);
    if (key === this.drawn) return;
    this.drawn = key;
    const { g } = this;
    this.clear();
    const inUse = [Math.min(FIVE, pieces), Math.ceil(pieces / FIVE)] as const;
    const marked = hover ? ([hover.piece % FIVE, Math.floor(hover.piece / FIVE)] as const) : null;
    for (const plane of [0, 1] as const) {
      const [x, y] = PLANES[plane];
      this.line([[x - 66, y], [x + 66, y]], DIM, 1, 0.35);
      this.line([[x, y - 66], [x, y + 66]], DIM, 1, 0.35);
      for (let k = 0; k < FIVE; k++) this.fifth(plane, k, marked?.[plane] === k ? 0.95 : k < inUse[plane] ? 0.36 : 0.08);
      this.text(plane === 0 ? 'z₁' : 'z₂', [x - 66, 14], '#dfe6f0');
      if (hover) {
        this.dot(spot(hover.z, plane), 5, '#05070b');
        this.dot(spot(hover.z, plane), 3.6, '#ffffff');
      }
    }
    // the dial: to the right only Im z₁ is seen, upwards only Im z₂
    const [x, y] = DIAL;
    const a = (degrees * Math.PI) / 180;
    g.strokeStyle = DIM;
    g.lineWidth = 1;
    g.globalAlpha = 0.6;
    g.beginPath();
    g.arc(x, y, ROUND, 0, 2 * Math.PI);
    g.stroke();
    g.globalAlpha = 1;
    this.line([[x - ROUND, y], [x + ROUND, y]], DIM, 1, 0.3);
    this.line([[x, y - ROUND], [x, y + ROUND]], DIM, 1, 0.3);
    const tip: XY = [x + ROUND * Math.cos(a), y - ROUND * Math.sin(a)];
    // at right angles to it lies what one does not see
    this.line([[x + ROUND * Math.sin(a), y + ROUND * Math.cos(a)], [x, y]], HIDDEN_COLORS[1], 1.4, 0.8);
    this.line([[x, y], [x - ROUND * Math.sin(a), y - ROUND * Math.cos(a)]], HIDDEN_COLORS[0], 1.4, 0.8);
    this.line([[x, y], tip], '#ffffff', 2);
    this.dot(tip, 4, '#ffffff');
    this.text('Im z₁', [x + ROUND + 9, y + 3.5], DIM);
    this.text('Im z₂', [x, y - ROUND - 7], DIM, 'center');
    this.text('seen', [14, y - 6], '#ffffff');
    this.text('left out', [14, y + 9], HIDDEN_COLORS[0]);
    this.text(`α = ${Math.round(degrees) % 360}°`, [PANEL_SIDE - 14, y + 3.5], '#dfe6f0', 'right');
    if (hover) this.numbers(`z₁ = ${complex(part(hover.z, 0))}`, `z₂ = ${complex(part(hover.z, 1))}`);
    else this.numbers(`${pieces} of 25 pieces`, 'drag the dial');
  }
}
