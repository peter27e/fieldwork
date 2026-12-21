import { h } from './dom';
import type { Demo, P2 } from './learnTypes';
import { createSlider } from './slider';
import { renderRichText } from './tex';

/** Colours shared by the demos; the same meaning as in the scenes. */
export const DEMO = {
  positive: '#ffd58a',
  negative: '#8fe3ff',
  line: '#c0476f',
  faint: '#2a3542',
  axis: '#46525f',
  text: '#c9d1da',
  dim: '#8c96a3',
} as const;

/** Draws in a demo's units (y upwards) on a canvas; widths and radii of dots are in CSS pixels. */
export class Painter {
  constructor(
    private c: CanvasRenderingContext2D,
    private scale: number,
    readonly w: number,
    readonly hgt: number,
  ) {}

  /** Half-extent of the visible area in demo units. */
  get half(): P2 {
    return [this.w / 2 / this.scale, this.hgt / 2 / this.scale];
  }

  px(p: P2): P2 {
    return [this.w / 2 + p[0] * this.scale, this.hgt / 2 - p[1] * this.scale];
  }

  line(points: P2[], color: string, width = 1.5, opts: { dash?: number[]; close?: boolean; fill?: string } = {}): void {
    const { c } = this;
    c.beginPath();
    points.forEach((p, i) => {
      const [x, y] = this.px(p);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    });
    if (opts.close) c.closePath();
    if (opts.fill) {
      c.fillStyle = opts.fill;
      c.fill();
    }
    c.setLineDash(opts.dash ?? []);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
    c.setLineDash([]);
  }

  arrow(from: P2, to: P2, color: string, width = 3): void {
    const { c } = this;
    const [x0, y0] = this.px(from);
    const [x1, y1] = this.px(to);
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1) return;
    const head = Math.min(4 * width, 0.6 * len);
    const ux = (x1 - x0) / len;
    const uy = (y1 - y0) / len;
    c.strokeStyle = c.fillStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x1 - ux * head * 0.8, y1 - uy * head * 0.8);
    c.stroke();
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x1 - ux * head - uy * head * 0.45, y1 - uy * head + ux * head * 0.45);
    c.lineTo(x1 - ux * head + uy * head * 0.45, y1 - uy * head - ux * head * 0.45);
    c.fill();
  }

  circle(centre: P2, r: number, color: string, width = 1.5, opts: { dash?: number[]; fill?: string } = {}): void {
    const { c } = this;
    const [x, y] = this.px(centre);
    c.beginPath();
    c.arc(x, y, r * this.scale, 0, 2 * Math.PI);
    if (opts.fill) {
      c.fillStyle = opts.fill;
      c.fill();
    }
    c.setLineDash(opts.dash ?? []);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
    c.setLineDash([]);
  }

  dot(p: P2, radiusPx: number, color: string): void {
    const [x, y] = this.px(p);
    this.c.beginPath();
    this.c.arc(x, y, radiusPx, 0, 2 * Math.PI);
    this.c.fillStyle = color;
    this.c.fill();
  }

  text(s: string, p: P2, color: string = DEMO.text, opts: { dx?: number; dy?: number; size?: number; align?: CanvasTextAlign; rim?: boolean } = {}): void {
    const { c } = this;
    const [x, y] = this.px(p);
    c.font = `${opts.size ?? 13}px 'IBM Plex Mono', monospace`;
    c.textAlign = opts.align ?? 'center';
    c.textBaseline = 'middle';
    // a dark rim keeps the text readable on top of lines
    if (opts.rim) {
      c.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      c.lineWidth = 5;
      c.lineJoin = 'round';
      c.strokeText(s, x + (opts.dx ?? 0), y + (opts.dy ?? 0));
    }
    c.fillStyle = color;
    c.fillText(s, x + (opts.dx ?? 0), y + (opts.dy ?? 0));
  }

  /** A charge: a ball with its sign. */
  charge(p: P2, q: number, label = ''): void {
    this.dot(p, 13, q > 0 ? DEMO.positive : DEMO.negative);
    this.text(q > 0 ? '+' : '−', p, '#000', { size: 18, dy: 1 });
    if (label) this.text(label, p, DEMO.text, { dy: 26, rim: true });
  }
}

/**
 * Puts a demo on the page: canvas, handles, sliders, buttons, values and goals. `achieved` lists the goals
 * reached on an earlier visit, `onTask` reports new ones. Returns the function that takes it down.
 */
export function mountDemo(host: HTMLElement, demo: Demo, achieved: (task: string) => boolean, onTask: (task: string) => void): () => void {
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const stage = h('div.dstage', {}, canvas);
  const values = h('div.dvalues', { 'aria-live': 'polite' });
  const goals = h('ol.dtasks');
  const met = new Set<string>();
  const items = new Map<string, HTMLElement>();
  for (const t of demo.tasks) {
    const text = h('div');
    renderRichText(text, t.text);
    const li = h('li', { class: achieved(t.id) ? 'done' : '', 'data-task': t.id }, h('span.dtick', {}, '✓'), text);
    items.set(t.id, li);
    goals.append(li);
  }

  let scale = 1;
  const draw = (): void => {
    const w = stage.clientWidth;
    if (!w) return;
    const hgt = Math.round((w * 9) / 16);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hgt * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(hgt * dpr);
    }
    const c = canvas.getContext('2d');
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, hgt);
    scale = w / demo.width;
    const painter = new Painter(c, scale, w, hgt);
    demo.draw(painter);
    for (const { spec, el } of handles) {
      const [x, y] = painter.px(spec.get());
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      if (spec.reach) el.style.setProperty('--r', `${spec.reach * scale}px`);
    }
  };
  const judge = (): void => {
    for (const t of demo.tasks) {
      if (met.has(t.id) || !t.met()) continue;
      met.add(t.id);
      items.get(t.id)!.classList.add('done');
      demo.solved?.(t.id);
      onTask(t.id);
    }
  };
  let shown = '';
  const showValues = (): void => {
    const rows = demo.readout();
    const key = JSON.stringify(rows);
    if (key === shown) return;
    shown = key;
    values.replaceChildren(...rows.map(([k, v]) => h('div', {}, h('span', {}, k), h('b', {}, v))));
    for (const s of sliders) s.refresh();
    for (const b of buttons) b.el.textContent = b.spec.label();
  };
  const changed = (): void => {
    judge();
    showValues();
    draw();
  };

  const handles = (demo.handles ?? []).map((spec) => {
    const el = h('button.dhandle', { 'aria-label': `${spec.label}: drag it or use the arrow keys`, title: spec.label, style: `--c:${spec.color}` });
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.focus();
      el.setPointerCapture(e.pointerId);
      // keep the distance between the pointer and the point, so that it does not jump on grabbing
      const r = el.getBoundingClientRect();
      const off = [e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)] as const;
      const move = (ev: PointerEvent): void => {
        const s = stage.getBoundingClientRect();
        spec.set([(ev.clientX - off[0] - s.left - s.width / 2) / scale, -(ev.clientY - off[1] - s.top - s.height / 2) / scale]);
        changed();
      };
      const up = (): void => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
    el.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!d) return;
      e.preventDefault();
      e.stopPropagation(); // the reader turns pages with the arrow keys
      const [x, y] = spec.get();
      spec.set([x + 0.1 * d[0]!, y + 0.1 * d[1]!]);
      changed();
    });
    stage.append(el);
    return { spec, el };
  });
  const sliders = (demo.params ?? []).map((p) => createSlider({ ...p, set: (v) => { p.set(v); changed(); } }, () => undefined));
  const buttons = (demo.buttons ?? []).map((spec) => ({ spec, el: h('button.small-btn', { 'data-demo-button': spec.id, onclick: () => { spec.run(); changed(); } }, spec.label()) }));

  host.append(
    stage,
    h('div.dside', {}, goals, ...sliders.map((s) => s.el), buttons.length ? h('div.actions', {}, ...buttons.map((b) => b.el)) : null, values, h('p.dnote', {}, demo.note)),
  );
  changed();
  const seen = new ResizeObserver(() => draw());
  seen.observe(stage);
  let frame = 0;
  if (demo.tick) {
    let last = performance.now();
    const loop = (now: number): void => {
      demo.tick!(Math.min(0.1, Math.max(0, (now - last) / 1000)));
      last = now;
      changed();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
  }
  return () => {
    cancelAnimationFrame(frame);
    seen.disconnect();
  };
}
