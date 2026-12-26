/** The same surface as a map in the coordinates u and v. Straightest paths look bent here; the colours show the curvature without light and shadow. */
import type { Vec3 } from '../../physics/core/vec3';
import { fmt } from '../../physics/core/format';
import { colormapLUT } from '../../render/colormapTexture';
import { CARRY_COLOR, LOOP_COLOR, PATH_COLOR, TARGET_COLOR, TRAIL_COLOR } from './colors';
import { FlatPanel, PANEL_SIDE, type XY } from '../../ui/flatPanel';
import { MARK, type SurfaceSim } from './sim/surfaceSim';
import { tint } from './surfaceMesh';
import { degrees } from './surfaceView';

const HEIGHT = 178;
/** Points of the picture of K. */
const NU = 96;
const NV = 64;
/** Points of paths drawn at most. */
const MOST = 5000;

export class MapPanel extends FlatPanel {
  private readonly picture = document.createElement('canvas');
  private of = -1;

  constructor(overlay: HTMLElement) {
    super(overlay, 'Map in u and v', HEIGHT);
    this.picture.width = NU;
    this.picture.height = NV;
  }

  /** Half the range of u and v, and of the picture in pixels. */
  private frame(sim: SurfaceSim): { u: number; v: number; w: number; h: number } {
    const { shape } = sim.surface;
    if (shape.kind === 'sphere') return { u: Math.PI, v: Math.PI / 2, w: 140, h: 70 };
    if (shape.kind === 'torus') return { u: Math.PI, v: Math.PI, w: 140, h: 78 };
    return { u: shape.half, v: shape.half, w: 82, h: 82 };
  }

  private paint(sim: SurfaceSim): void {
    if (this.of === sim.ground) return;
    this.of = sim.ground;
    const f = this.frame(sim);
    const lut = colormapLUT('diverging');
    const n = lut.length / 3 - 1;
    const g = this.picture.getContext('2d')!;
    const image = g.createImageData(NU, NV);
    for (let k = 0; k < NV; k++) for (let i = 0; i < NU; i++) {
      const { K } = sim.surface.jet(sim.bare.fromCoords(((2 * i + 1) / NU - 1) * f.u, (1 - (2 * k + 1) / NV) * f.v));
      const c = 3 * Math.round(tint(K) * n);
      image.data.set([255 * lut[c]!, 255 * lut[c + 1]!, 255 * lut[c + 2]!, 255], 4 * (k * NU + i));
    }
    g.putImageData(image, 0, 0);
  }

  draw(sim: SurfaceSim, o: { turned: boolean; axes: boolean }): void {
    this.paint(sim);
    this.clear();
    const { g } = this;
    const f = this.frame(sim);
    const [cx, cy] = [PANEL_SIDE / 2, HEIGHT / 2];
    const round = sim.surface.shape.kind === 'sphere' || sim.surface.shape.kind === 'torus';
    const at = (b: Vec3): XY => {
      const [u, v] = sim.bare.coords(b);
      return [cx + (u / f.u) * f.w, cy - (v / f.v) * f.h];
    };
    g.drawImage(this.picture, cx - f.w, cy - f.h, 2 * f.w, 2 * f.h);
    g.save();
    g.beginPath();
    g.rect(cx - f.w, cy - f.h, 2 * f.w, 2 * f.h);
    g.clip();
    // the same lines as on the ground: every half metre, or every second one of those 15° apart
    const step = round ? Math.PI / 6 : 0.5;
    for (let i = -Math.ceil(f.u / step) + 1; i * step < f.u - 1e-9; i++) {
      const x = cx + ((i * step) / f.u) * f.w;
      this.line([[x, cy - f.h], [x, cy + f.h]], '#aebccb', 1, 0.13);
    }
    for (let i = -Math.ceil(f.v / step) + 1; i * step < f.v - 1e-9; i++) {
      const y = cy - ((i * step) / f.v) * f.h;
      this.line([[cx - f.w, y], [cx + f.w, y]], '#aebccb', 1, 0.13);
    }
    /** A curve, cut where it leaves the map on one side and comes back on the other. */
    const curve = (points: Iterable<Vec3>, color: string, width: number, alpha = 1): void => {
      let run: XY[] = [];
      for (const b of points) {
        const p = at(b);
        const last = run.at(-1);
        if (last && round && (Math.abs(p[0] - last[0]) > f.w || Math.abs(p[1] - last[1]) > f.h)) {
          this.line(run, color, width, alpha);
          run = [];
        }
        run.push(p);
      }
      this.line(run, color, width, alpha);
    };
    const total = sim.rays.reduce((s, r) => s + r.marks.length / MARK, 0);
    const every = Math.max(1, Math.ceil(total / MOST));
    for (const r of sim.rays) {
      const points: Vec3[] = [];
      for (let i = 0; i < r.marks.length; i += MARK * every) points.push([r.marks[i]!, r.marks[i + 1]!, r.marks[i + 2]!]);
      points.push(r.now.b);
      curve(points, PATH_COLOR, 1.3, 0.9);
    }
    const loop = sim.carried();
    if (loop) {
      curve(loop.points, LOOP_COLOR, 1.2, 0.7);
      this.dot(at(loop.points[Math.round(sim.progress() * (loop.points.length - 1))]!), 3.4, CARRY_COLOR);
    }
    const flag = sim.flag();
    if (flag) this.dot(at(flag), 4, TARGET_COLOR);
    if (sim.trail.length > 3) {
      const way: Vec3[] = [];
      for (let i = 0; i < sim.trail.length; i += 3) way.push([sim.trail[i]!, sim.trail[i + 1]!, sim.trail[i + 2]!]);
      curve(way, TRAIL_COLOR, 1.6);
    }
    if (o.axes) this.dot(at(sim.place), 2.6, '#ffffff');
    if (sim.me) {
      const j = sim.surface.jet(sim.me.b);
      const d = sim.surface.pull(j, sim.me.look);
      const [p, q] = [at(sim.me.b), at(sim.bare.onBase([sim.me.b[0] + 0.02 * d[0], sim.me.b[1] + 0.02 * d[1], sim.me.b[2] + 0.02 * d[2]]))];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      this.line([p, [p[0] + (11 * (q[0] - p[0])) / l, p[1] + (11 * (q[1] - p[1])) / l]], TRAIL_COLOR, 2);
      this.dot(p, 4, TRAIL_COLOR);
    }
    g.restore();
    this.text('u →', [cx + f.w - 22, cy + f.h - 5], '#c3ced9');
    this.text('v ↑', [cx - f.w + 4, cy - f.h + 11], '#c3ced9');
    const b = sim.me?.b ?? sim.place;
    const [u, v] = sim.bare.coords(b);
    const deg = (x: number): string => (round ? `${((x * 180) / Math.PI).toFixed(0)}°` : fmt(x, 2));
    const angle = o.turned ? sim.turned() : null;
    const where = sim.me ? ['you', `u ${deg(u)}`, `v ${deg(v)}`] : o.axes ? ['axes', `u ${deg(u)}`, `v ${deg(v)}`] : [];
    this.numbers(...where, ...(angle === null ? [] : [`loop ${degrees(angle)}`]));
  }
}
