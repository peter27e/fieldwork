/** All masses at every radius: one line per state. Mirrored at R = √α′ and with its two colours exchanged, the picture stays the same. Dragging in it changes the radius. */
import { dual, woundMass2, type Wound } from '../../physics/strings/circle';
import { FlatPanel, PANEL_SIDE, type XY } from '../../ui/flatPanel';
import { MASSLESS_COLOR, PUSH_COLOR, STATE_COLOR, WINDING_COLOR } from './colors';
import { neat } from './ladderPanel';
import { RHO, TOP } from './sim/circleModel';
import type { CircleSim } from './sim/circleSim';

const HEIGHT = 226;
const [LEFT, RIGHT, UPPER, LOWER] = [30, PANEL_SIDE - 10, 20, HEIGHT - 24];
const LOWEST = -4;
const DIM = '#8c96a3';
/** Points of a line. */
const STEPS = 72;
/** A drag snaps to R = √α′ within so many pixels. */
const SNAP = 4;

const xOf = (rho: number): number => LEFT + ((RIGHT - LEFT) * Math.log(rho / RHO[0])) / Math.log(RHO[1] / RHO[0]);
const yOf = (mass2: number): number => LOWER - ((LOWER - UPPER) * (mass2 - LOWEST)) / (TOP - LOWEST);
const rhoAt = (x: number): number => {
  if (Math.abs(x - xOf(1)) < SNAP) return 1;
  const f = Math.min(1, Math.max(0, (x - LEFT) / (RIGHT - LEFT)));
  return Number((RHO[0] * (RHO[1] / RHO[0]) ** f).toPrecision(3));
};

export class MassPanel extends FlatPanel {
  /** The lines of all states, painted once. */
  private readonly picture = document.createElement('canvas');
  private drawn = '';

  constructor(overlay: HTMLElement, on: { drag(rho: number): void; end(): void }) {
    super(overlay, 'Masses at every radius', HEIGHT);
    const { canvas } = this;
    canvas.style.cursor = 'ew-resize';
    let held = false;
    const move = (e: PointerEvent): void => on.drag(rhoAt(e.clientX - canvas.getBoundingClientRect().left));
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      held = true;
      canvas.setPointerCapture(e.pointerId);
      move(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (held) move(e);
    });
    const end = (): void => {
      if (held) on.end();
      held = false;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    this.paintLines();
  }

  private curve(s: Wound, color: string, width: number, alpha: number, dash: number[] = []): void {
    const points = Array.from({ length: STEPS + 1 }, (_, i): XY => {
      const rho = RHO[0] * (RHO[1] / RHO[0]) ** (i / STEPS);
      return [xOf(rho), yOf(woundMass2(s, rho))];
    });
    this.line(points, color, width, alpha, dash);
  }

  /** Everything that does not change: only once, for it is more than a hundred lines. */
  private paintLines(): void {
    const { g, canvas } = this;
    this.clear();
    g.save();
    g.beginPath();
    g.rect(LEFT, UPPER, RIGHT - LEFT, LOWER - UPPER);
    g.clip();
    const most = Math.ceil(4 * RHO[1]);
    for (let more = 0; more <= 4; more++) {
      const alpha = more === 0 ? 0.34 : 0.2;
      this.curve({ n: 0, w: 0, N: more, Nt: more }, '#dfe8ff', 1, 0.4);
      for (let k = 1; k <= most; k++) {
        this.curve({ n: k, w: 0, N: more, Nt: more }, PUSH_COLOR, 1, alpha);
        this.curve({ n: 0, w: k, N: more, Nt: more }, WINDING_COLOR, 1, alpha);
      }
      // with both: at least 4·n·w above the lowest
      for (let n = 1; n <= 4; n++) for (let w = 1; n * w + more <= 4; w++) this.curve({ n, w, N: n * w + more, Nt: more }, '#a8c4dc', 1, alpha);
    }
    g.restore();
    this.line([[LEFT, yOf(0)], [RIGHT, yOf(0)]], MASSLESS_COLOR, 1, 0.8, [2, 4]);
    for (let m = LOWEST; m <= TOP; m += 4) this.text(neat(m), [LEFT - 6, yOf(m) + 3.5], m === 0 ? MASSLESS_COLOR : DIM, 'right');
    for (const rho of [0.2, 0.5, 1, 2, 5]) {
      this.text(rho === 0.2 ? '1/5' : rho === 0.5 ? '1/2' : String(rho), [xOf(rho), HEIGHT - 9], DIM, 'center');
      this.line([[xOf(rho), LOWER], [xOf(rho), LOWER + 3]], DIM);
    }
    this.text('α′M²', [LEFT, UPPER - 8], DIM);
    this.text('R/√α′', [RIGHT - 24, HEIGHT - 9], DIM, 'right');
    this.picture.width = canvas.width;
    this.picture.height = canvas.height;
    this.picture.getContext('2d')!.drawImage(canvas, 0, 0);
  }

  draw(sim: CircleSim): void {
    const { rho, n, w, more } = sim.setup;
    const key = [rho, n, w, more].join();
    if (key === this.drawn) return;
    this.drawn = key;
    const { g } = this;
    this.clear();
    g.drawImage(this.picture, 0, 0, PANEL_SIDE, HEIGHT);
    const s = sim.state(0);
    const mass2 = sim.mass2();
    const [a, b] = [xOf(rho), xOf(1 / rho)];
    this.line([[b, UPPER], [b, LOWER]], STATE_COLOR, 1, 0.45, [3, 4]);
    this.line([[a, UPPER], [a, LOWER]], STATE_COLOR, 1.2, 0.9);
    g.save();
    g.beginPath();
    g.rect(LEFT, UPPER - 4, RIGHT - LEFT, LOWER - UPPER + 8);
    g.clip();
    this.curve(dual(s), STATE_COLOR, 1.2, 0.7, [4, 4]);
    this.curve(s, STATE_COLOR, 1.8, 1);
    const y = yOf(mass2);
    this.line([[a, y], [b, y]], STATE_COLOR, 1, 0.6, [2, 3]);
    this.dot([b, y], 3.2, '#05070b');
    this.dot([b, y], 2.4, STATE_COLOR, 0.8);
    this.dot([a, y], 4.4, STATE_COLOR);
    g.restore();
    this.numbers(`R = ${neat(rho)}`, `partner ${neat(1 / rho)}`, `α′M² = ${neat(mass2)}`);
  }
}
