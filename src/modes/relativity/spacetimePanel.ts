/** The flight as a picture of space and time: along the course to the right, time (times c) up, so light always runs at 45°. Drawn on a 2D canvas above the scene. */
import { betaOf, boost } from '../../physics/relativity/lorentz';
import { fmt } from '../../physics/core/format';
import { h } from '../../ui/dom';
import { FLASH_COLORS, HOME_COLOR, LIGHT_COLOR, PILOT_COLOR } from './colors';
import { SAME } from './sim/flightModel';
import type { FlightSim } from './sim/flightSim';

export type Frame = 'home' | 'pilot';

type Grab = 'speed' | 0 | 1;
/** Place and c·time, metres, from the epoch. */
type Point = [x: number, w: number];

const SIDE = 296;
const GRAB_PX = 14;

export interface PanelEvents {
  /** Speed (units of c) dragged on the diagram. */
  speed(beta: number): void;
  flash(i: 0 | 1, t: number, x: number): void;
  released(what: 'speed' | 'flash'): void;
}

export class SpacetimePanel {
  readonly root: HTMLElement;
  private readonly canvas = h('canvas', { style: `width:${SIDE}px;height:${SIDE}px` });
  private readonly read = h('div.st-read.mono');
  private readonly title = h('span.label', {}, '');
  private frame: Frame = 'home';
  private grabbed: Grab | null = null;
  private spots: { what: Grab; at: [number, number] }[] = [];
  /** Middle of the picture and half its side, metres, in the drawn frame. */
  private mid: Point = [0, 0];
  private half = 60;
  /** The flashes are too long ago to be in the picture. */
  private lost = false;
  private readonly off: (() => void)[] = [];

  constructor(overlay: HTMLElement, private readonly sim: FlightSim, private readonly events: PanelEvents) {
    this.root = h('div.panel.spacetime.ui-region', {}, h('div.panel-head', {}, this.title), this.canvas, this.read);
    overlay.append(this.root);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.canvas.height = Math.round(SIDE * dpr);
    this.canvas.getContext('2d')!.scale(dpr, dpr);
    const at = (e: PointerEvent): [number, number] => {
      const r = this.canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const near = (p: [number, number]): Grab | null => {
      const best = this.spots.map((s) => ({ what: s.what, d: Math.hypot(s.at[0] - p[0], s.at[1] - p[1]) })).sort((a, b) => a.d - b.d)[0];
      return best && best.d < GRAB_PX ? best.what : null;
    };
    const down = (e: PointerEvent): void => {
      e.stopPropagation();
      if (e.button !== 0) return;
      this.grabbed = near(at(e));
      if (this.grabbed !== null) this.canvas.style.cursor = 'grabbing';
    };
    const move = (e: PointerEvent): void => {
      if (this.grabbed === null) {
        if (e.target === this.canvas) this.canvas.style.cursor = near(at(e)) === null ? '' : 'grab';
        return;
      }
      this.drag(at(e));
    };
    const up = (): void => {
      if (this.grabbed === null) return;
      const what = this.grabbed === 'speed' ? 'speed' : 'flash';
      this.grabbed = null;
      this.canvas.style.cursor = '';
      this.events.released(what);
    };
    this.canvas.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    this.off.push(() => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    });
  }

  get dragging(): boolean {
    return this.grabbed !== null;
  }

  private beta(): number {
    return betaOf(this.sim.pilot.u)[0];
  }

  /** From home coordinates (counted from the epoch) to the drawn frame. */
  private show(p: Point): Point {
    if (this.frame === 'home') return p;
    const e = boost([p[1], p[0], 0, 0], [this.beta(), 0, 0]);
    return [e[1], e[0]];
  }

  private px(p: Point): [number, number] {
    const k = SIDE / 2 / this.half;
    return [SIDE / 2 + (p[0] - this.mid[0]) * k, SIDE / 2 - (p[1] - this.mid[1]) * k];
  }

  private drag(q: [number, number]): void {
    const k = this.half / (SIDE / 2);
    let p: Point = [this.mid[0] + (q[0] - SIDE / 2) * k, this.mid[1] - (q[1] - SIDE / 2) * k];
    const now = this.now();
    if (this.grabbed === 'speed') {
      if (this.frame === 'pilot') return;
      const dx = p[0] - now[0];
      const dw = Math.max(0.02 * this.half, p[1] - now[1]);
      this.events.speed(Math.max(-0.99, Math.min(0.99, dx / dw)));
      return;
    }
    if (this.frame === 'pilot') {
      const e = boost([p[1], p[0], 0, 0], [-this.beta(), 0, 0]);
      p = [e[1], e[0]];
    }
    this.events.flash(this.grabbed as 0 | 1, p[1] / this.sim.c, p[0]);
  }

  private now(): Point {
    const { pilot, epoch, c } = this.sim;
    return [pilot.x[0] - epoch.x, c * (pilot.t - epoch.t)];
  }

  draw(frame: Frame): void {
    this.frame = frame;
    const { sim } = this;
    const { c, epoch } = sim;
    const g = this.canvas.getContext('2d')!;
    const b = this.beta();
    const now = this.now();
    const here = this.show(now);
    if (this.grabbed === null) this.fit(here);
    g.clearRect(0, 0, SIDE, SIDE);
    g.lineCap = 'round';
    const line = (p: Point, q: Point, color: string, width = 1, alpha = 1, dash: number[] = []): void => {
      const [x1, y1] = this.px(p);
      const [x2, y2] = this.px(q);
      g.globalAlpha = alpha;
      g.strokeStyle = color;
      g.lineWidth = width;
      g.setLineDash(dash);
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
    };
    const text = (s: string, p: [number, number], color: string, align: CanvasTextAlign = 'left'): void => {
      g.font = '10px "IBM Plex Mono", ui-monospace, monospace';
      g.textAlign = align;
      g.lineWidth = 3;
      g.strokeStyle = '#05070b';
      g.strokeText(s, ...p);
      g.fillStyle = color;
      g.fillText(s, ...p);
    };
    // the grid of the home frame: as many metres across as of light time
    const cell = this.half > 200 ? 100 : this.half > 90 ? 40 : 20;
    const far = 2.2 * this.half * (frame === 'home' ? 1 : sim.gamma() * (1 + Math.abs(b)));
    const lines = Math.min(60, Math.ceil(far / cell));
    const x0 = Math.round(now[0] / cell);
    const w0 = Math.round(now[1] / cell);
    for (let i = -lines; i <= lines; i++) {
      const x = (x0 + i) * cell;
      const w = (w0 + i) * cell;
      line(this.show([x, now[1] - far]), this.show([x, now[1] + far]), HOME_COLOR, 1, x === 0 ? 0.6 : 0.16);
      line(this.show([now[0] - far, w]), this.show([now[0] + far, w]), HOME_COLOR, 1, w === 0 ? 0.4 : 0.16);
    }
    if (sim.course.beacon !== null) line(this.show([sim.course.beacon - epoch.x, now[1] - far]), this.show([sim.course.beacon - epoch.x, now[1] + far]), '#9fdcff', 1.2, 0.8, [2, 4]);
    // light through here and now
    const L = 3 * this.half;
    for (const s of [1, -1]) line([here[0] - s * L, here[1] - L], [here[0] + s * L, here[1] + L], LIGHT_COLOR, 1, 0.55);
    // the way flown
    g.strokeStyle = PILOT_COLOR;
    g.lineWidth = 2;
    g.beginPath();
    const { trail } = sim;
    for (let i = 0; i < trail.length; i += 2) {
      const q = this.px(this.show([trail[i + 1]! - epoch.x, c * (trail[i]! - epoch.t)]));
      if (i === 0) g.moveTo(...q);
      else g.lineTo(...q);
    }
    g.lineTo(...this.px(here));
    g.stroke();
    // the pilot's axes: own time, and "now" for the pilot
    const timeAxis = (s: number): Point => this.show([now[0] + b * s, now[1] + s]);
    const spaceAxis = (s: number): Point => this.show([now[0] + s, now[1] + b * s]);
    line(timeAxis(-far), timeAxis(far), PILOT_COLOR, 1, 0.5, [5, 4]);
    line(spaceAxis(-far), spaceAxis(far), PILOT_COLOR, 1, 0.5, [5, 4]);
    this.spots = [];
    if (frame === 'home') {
      const reach = (0.62 * this.half) / Math.hypot(1, b);
      const tip = this.px([now[0] + b * reach, now[1] + reach]);
      line(now, [now[0] + b * reach, now[1] + reach], PILOT_COLOR, 2);
      g.fillStyle = '#05070b';
      g.strokeStyle = PILOT_COLOR;
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(...tip, 5, 0, 2 * Math.PI);
      g.fill();
      g.stroke();
      this.spots.push({ what: 'speed', at: tip });
    }
    g.fillStyle = PILOT_COLOR;
    g.beginPath();
    g.arc(...this.px(here), 4, 0, 2 * Math.PI);
    g.fill();
    const flashes = sim.flashes;
    if (flashes) {
      flashes.forEach((f, i) => {
        const p: Point = [f.x, c * f.t];
        const q = this.px(this.show(p));
        // everything at the same moment for the pilot
        line(this.show([p[0] - far, p[1] - b * far]), this.show([p[0] + far, p[1] + b * far]), FLASH_COLORS[i]!, 1, 0.45);
        g.fillStyle = FLASH_COLORS[i]!;
        g.beginPath();
        g.arc(...q, 5.5, 0, 2 * Math.PI);
        g.fill();
        text(i === 0 ? 'A' : 'B', [q[0] + 9, q[1] - 7], FLASH_COLORS[i]!);
        this.spots.push({ what: i as 0 | 1, at: q });
      });
    }
    text(frame === 'home' ? 'x' : "x'", [SIDE - 6, SIDE - 6], '#9aa7b8', 'right');
    text(frame === 'home' ? 'c·t' : "c·t'", [6, 13], '#9aa7b8');
    text(`${cell} m per square`, [6, SIDE - 6], '#9aa7b8');
    if (flashes && this.lost) text('the flashes are long ago · T: flash again', [SIDE / 2, SIDE - 24], '#e8edf4', 'center');
    this.title.textContent = frame === 'home' ? 'Spacetime · home frame' : 'Spacetime · your frame';
    const gap = sim.flashGap();
    const html = `<span>${fmt(Math.abs(sim.along()), 4)} c</span><span>γ ${fmt(sim.gamma(), 3)}</span>` + (gap === null
      ? `<span>you ${sim.pilot.tau.toFixed(1)} s</span><span>home ${sim.pilot.t.toFixed(1)} s</span>`
      : `<span>A → B: ${Math.abs(gap) < SAME ? '0' : fmt(gap, 3)} s for you</span>`);
    if (this.read.innerHTML !== html) this.read.innerHTML = html;
  }

  /** Where the picture is centred: the flashes and the twins' course stand still, elsewhere it moves along. */
  private fit(here: Point): void {
    const { sim } = this;
    if (sim.flashes) {
      // the flashes, the pilot and the ring at the end of the arrow all stay in the picture, which covers more and more; at 6 times the start it moves on without the flashes
      const at = sim.flashes.map((f) => this.show([f.x, sim.c * f.t]));
      const base = Math.max(45, ...sim.flashes.map((f) => 1.3 * Math.max(Math.abs(f.x), Math.abs(sim.c * f.t))));
      const [xs, ws] = [0, 1].map((k) => [...at.map((p) => p[k]!), here[k]!]) as [number[], number[]];
      const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ws), Math.max(...ws)];
      const need = Math.max((right - left) / 1.7, (high - low) / 1.7, (here[1] - low) / 1.2);
      this.half = Math.min(6 * base, Math.max(base, need));
      this.lost = need > this.half;
      this.mid = this.lost ? here : [(left + right) / 2, Math.max(low + 0.85 * this.half, here[1] - 0.35 * this.half)];
      return;
    }
    if (sim.course.beacon !== null && this.frame === 'home') {
      this.half = 90;
      const x = 0.5 * sim.course.beacon;
      const slack = 0.85 * this.half;
      this.mid = [Math.min(here[0] + slack, Math.max(here[0] - slack, x)), Math.max(0.8 * this.half, here[1])];
      return;
    }
    this.half = 60;
    this.mid = here;
  }

  set visible(v: boolean) {
    this.root.style.display = v ? '' : 'none';
  }

  dispose(): void {
    for (const f of this.off) f();
    this.root.remove();
  }
}
