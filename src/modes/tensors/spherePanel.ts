/**
 * The angular momentum as the body sees it. Its size never changes without a torque, so its tip moves on a sphere, and the energy never changes either, so it stays on one
 * of the lines drawn there. The lines around the middle axis lead from one end to the other: that is the flip.
 */
import { fmt } from '../../physics/core/format';
import { cross, dot, norm, normalize, type Vec3 } from '../../physics/core/vec3';
import { EDGE_COLOR, L_COLOR, PIVOT_COLOR } from './colors';
import { FlatPanel, PANEL_SIDE, type XY } from '../../ui/flatPanel';
import type { BodySim } from './sim/bodySim';

const HEIGHT = 230;
const R = 88;
/** Looks at the end of the middle axis from a little above, with the axis of the largest moment up. */
const EYE = normalize([0.38, 0.86, 0.34]);
const RIGHT = normalize([0.86, -0.38, 0]);
const UP = cross(RIGHT, EYE);

export class SpherePanel extends FlatPanel {
  /** Lines of equal energy for these moments of inertia, in main axes. */
  private lines: { of: string; near: Vec3[][]; edge: Vec3[][] } = { of: '', near: [], edge: [] };

  constructor(overlay: HTMLElement) {
    super(overlay, 'L, seen from the body', HEIGHT);
  }

  private at(p: Vec3): { p: XY; front: boolean } {
    // main axes 1, 2, 3 (largest moment first) → up, towards the eye, right. This order mirrors, and so do RIGHT and UP: together nothing is mirrored
    const w: Vec3 = [p[2], p[1], p[0]];
    return { p: [PANEL_SIDE / 2 + R * dot(w, RIGHT), HEIGHT / 2 + 2 - R * dot(w, UP)], front: dot(w, EYE) >= 0 };
  }

  /** A curve on the sphere: its front bright, its back faint. */
  private curve(points: readonly Vec3[], color: string, width: number, alpha: number, back = 0.25): void {
    let run: XY[] = [];
    let front = true;
    const flush = (): void => this.line(run, color, width, front ? alpha : alpha * back);
    points.forEach((q, i) => {
      const a = this.at(q);
      if (i > 0 && a.front !== front) {
        run.push(a.p);
        flush();
        run = [];
      }
      front = a.front;
      run.push(a.p);
    });
    flush();
  }

  private energyLines([I1, I2, I3]: Vec3): void {
    const of = `${I1} ${I2} ${I3}`;
    if (this.lines.of === of) return;
    const [a, b, c] = [1 / I1, 1 / I2, 1 / I3]; // a ≤ b ≤ c: twice the energy for |L| = 1 along the main axes
    const near: Vec3[][] = [];
    const edge: Vec3[][] = [];
    const ring = (f: (t: number) => Vec3): Vec3[] => Array.from({ length: 73 }, (_, i) => f((i * Math.PI) / 36));
    // around axis 1 (energy e between a and b) and around axis 3 (between b and c)
    const about = (e: number, i: 0 | 2): Vec3[][] => {
      const [low, x, y] = i === 0 ? [e - a, b - a, c - a] : [c - e, c - b, c - a];
      const [p, q] = [Math.sqrt(Math.min(1, low / x)), Math.sqrt(low / y)];
      return [1, -1].map((s) => ring((t) => {
        const [u, v] = [p * Math.cos(t), q * Math.sin(t)];
        const w = s * Math.sqrt(Math.max(0, 1 - u * u - v * v));
        return i === 0 ? [w, u, v] : [v, u, w];
      }));
    };
    const span = c - a;
    if (span > 1e-6 * c) {
      for (const f of [0.12, 0.4, 0.75]) {
        if (b - a > 1e-3 * span) near.push(...about(a + f * (b - a), 0));
        if (c - b > 1e-3 * span) near.push(...about(c - f * (c - b), 2));
      }
      if (b - a > 1e-3 * span && c - b > 1e-3 * span) {
        // the edge between the two families: two great circles through the middle axis
        const [x, z] = [Math.sqrt((c - b) / span), Math.sqrt((b - a) / span)];
        for (const s of [1, -1]) edge.push(ring((t) => [x * Math.sin(t), Math.cos(t), s * z * Math.sin(t)]));
      }
    }
    this.lines = { of, near, edge };
  }

  draw(sim: BodySim): void {
    const { values, axes } = sim.top.principal;
    this.energyLines(values);
    this.clear();
    const { g } = this;
    g.strokeStyle = EDGE_COLOR;
    g.fillStyle = 'rgba(125, 140, 160, 0.06)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(PANEL_SIDE / 2, HEIGHT / 2 + 2, R, 0, 2 * Math.PI);
    g.fill();
    g.stroke();
    const free = !sim.weighs() && sim.torque === 0;
    if (free) {
      for (const l of this.lines.near) this.curve(l, EDGE_COLOR, 1, 0.75);
      for (const l of this.lines.edge) this.curve(l, PIVOT_COLOR, 1.4, 0.95);
    }
    const inMain = (v: Vec3): Vec3 => [0, 1, 2].map((i) => axes[3 * i]! * v[0] + axes[3 * i + 1]! * v[1] + axes[3 * i + 2]! * v[2]) as Vec3;
    const alike = values[0] - values[2] < 1e-6 * values[0];
    ['1', '2', '3'].forEach((name, i) => {
      for (const s of [1, -1]) {
        const e: Vec3 = [0, 0, 0];
        e[i] = s;
        const a = this.at(e);
        this.dot(a.p, 2.4, '#9aa7b8', a.front ? 1 : 0.35);
        const [x, y] = [a.p[0] - PANEL_SIDE / 2, a.p[1] - HEIGHT / 2 - 2];
        const l = Math.hypot(x, y);
        const k = l > 60 ? (l + 13) / l : 1;
        if (a.front && !alike) this.text(`I${'₁₂₃'[i]} ${name === '1' ? 'largest' : name === '2' ? 'middle' : 'smallest'}`, [PANEL_SIDE / 2 + k * x + (l > 60 ? 0 : 7), HEIGHT / 2 + 5 + k * y - (l > 60 ? 0 : 6)], '#9aa7b8', l > 60 ? 'center' : 'left');
      }
    });
    const path: Vec3[] = [];
    for (let i = Math.max(0, sim.trail.length - 6 * 500); i < sim.trail.length; i += 6) {
      const L = [sim.trail[i + 3]!, sim.trail[i + 4]!, sim.trail[i + 5]!] as Vec3;
      if (norm(L) > 1e-9) path.push(normalize(inMain(L)));
    }
    if (norm(sim.state.L) > 1e-9) {
      const now = normalize(inMain(sim.state.L));
      this.curve([...path, now], L_COLOR, 2, 1, 0.4);
      const a = this.at(now);
      this.dot(a.p, 5, L_COLOR, a.front ? 1 : 0.5);
    }
    this.numbers(...values.map((I, i) => `I${'₁₂₃'[i]} ${fmt(I, 3)}`), 'kg·m²');
  }
}
