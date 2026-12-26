/** Mohr's circles: every cut through the block is a point, pull or push to the right and left, shear up. */
import { fmt } from '../../physics/core/format';
import { traction } from '../../physics/tensors/stress';
import { AXIS_COLORS, EDGE_COLOR, MAIN_COLOR, OBJECT_COLOR } from './colors';
import { FlatPanel, PANEL_SIDE, type XY } from '../../ui/flatPanel';
import { AXIS_NAMES } from './axesHandle';
import { axisOf, rotated } from './sim/common';
import type { StressSim } from './sim/stressSim';

const HEIGHT = 200;

export class MohrPanel extends FlatPanel {
  constructor(overlay: HTMLElement) {
    super(overlay, 'Mohr’s circles', HEIGHT);
  }

  draw(sim: StressSim): void {
    const { g } = this;
    const [s1, s2, s3] = sim.principal().values;
    const hidden = sim.challenge === 'noshear';
    const size = Math.max(Math.abs(s1), Math.abs(s3), s1 - s3, 0.05 * sim.material.limit);
    // round scale steps, so that the picture does not breathe while the load is dragged
    const lo = Math.min(0, s3);
    const hi = Math.max(0, s1);
    const step = 10 ** Math.floor(Math.log10(size));
    const half = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * step).find((x) => 2 * x >= (hi - lo) * 1.12 && x * 1.15 >= (s1 - s3) / 2) ?? 10 * step;
    const mid = (lo + hi) / 2;
    const k = (PANEL_SIDE / 2 - 8) / half;
    const base = HEIGHT - 26;
    const px = (n: number, t: number): XY => [PANEL_SIDE / 2 + (n - mid) * k, base - t * k];
    this.clear();
    // what a cut can reach: inside the large half circle and outside the two small ones
    const half0 = (a: number, b: number): void => g.arc(px((a + b) / 2, 0)[0], base, (Math.abs(a - b) / 2) * k, Math.PI, 2 * Math.PI);
    g.fillStyle = 'rgba(255, 226, 122, 0.10)';
    g.beginPath();
    half0(s1, s3);
    g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    for (const [a, b] of [[s1, s2], [s2, s3]] as const) {
      g.beginPath();
      half0(a, b);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    for (const [a, b] of [[s1, s3], [s1, s2], [s2, s3]] as const) {
      g.strokeStyle = MAIN_COLOR;
      g.globalAlpha = 0.7;
      g.lineWidth = 1.2;
      g.beginPath();
      half0(a, b);
      g.stroke();
      g.globalAlpha = 1;
    }
    this.line([[6, base], [PANEL_SIDE - 6, base]], EDGE_COLOR, 1, 0.6);
    this.line([px(0, 0), [px(0, 0)[0], 16]], EDGE_COLOR, 1, 0.6, [3, 4]);
    this.text('0', [px(0, 0)[0], base + 13], '#9aa7b8', 'center');
    if (!hidden) for (const [i, s] of [s1, s2, s3].entries()) this.dot(px(s, 0), 2.6, MAIN_COLOR, i === 1 ? 0.6 : 1);
    if (!hidden && s1 - s3 > 0.02 * size) {
      this.text(`σ₁ ${fmt(s1, 3)}`, [Math.min(PANEL_SIDE - 4, px(s1, 0)[0] + 18), base + 13], MAIN_COLOR, 'right');
      this.text(`σ₃ ${fmt(s3, 3)}`, [Math.max(4, px(s3, 0)[0] - 18), base + 13], MAIN_COLOR);
    }
    else if (!hidden && Math.abs(s1) > 1e-9 * size) this.text(`σ₁ = σ₂ = σ₃ = ${fmt(s1, 3)}`, [Math.min(PANEL_SIDE - 150, Math.max(4, px(s1, 0)[0] - 60)), base - 14], MAIN_COLOR);
    this.text('push ← normal → pull', [PANEL_SIDE / 2, 12], '#9aa7b8', 'center');
    this.text('↑ shear', [6, 12], '#9aa7b8');
    // the cuts across the player's axes
    const R = sim.axes();
    for (let i = 0; i < 3; i++) {
      const t = traction(sim.sigma, axisOf(R, i));
      this.dot(px(t.normal, t.tau), 4, AXIS_COLORS[i]!);
      this.text(AXIS_NAMES[i]!, [px(t.normal, t.tau)[0] + 6, px(t.normal, t.tau)[1] - 5], AXIS_COLORS[i]!);
    }
    const cut = sim.cut();
    if (sim.turning === 'cut') {
      const z = axisOf(R, 2);
      const way = Array.from({ length: 91 }, (_, i) => traction(sim.sigma, rotated(cut, z, (i * Math.PI) / 90))).map((t) => px(t.normal, t.tau));
      this.line(way, OBJECT_COLOR, 1, 0.5, [2, 4]);
    }
    const t = sim.traction(cut);
    const p = px(t.normal, t.tau);
    this.line([[p[0], base], p], OBJECT_COLOR, 1, 0.4);
    this.dot(p, 5.5, OBJECT_COLOR);
    // what is left of a zero after rounding is 0
    const shown = (x: number): string => fmt(Math.abs(x) < 1e-9 * sim.material.limit ? 0 : Math.abs(x), 3);
    this.numbers(`cut: ${t.normal >= 0 ? 'pull' : 'push'} ${shown(t.normal)}`, `shear ${shown(t.tau)}`, 'MPa');
  }
}
