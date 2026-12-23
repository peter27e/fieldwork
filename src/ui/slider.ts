import type { ParamSpec } from '../modes/mode';
import { h } from './dom';
import { fmt } from '../physics/core/format';
import { renderTex } from './tex';

export interface SliderHandle {
  el: HTMLElement;
  refresh(): void;
}

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

/**
 * The number typed into a slider's value field, accepting the DIN minus (−) and a decimal comma.
 * Null for an empty or non-numeric field, which leaves the value unchanged: Number('') is 0.
 */
export function parseTypedValue(text: string): number | null {
  const t = text.trim().replace(/−/g, '-').replace(',', '.');
  if (t === '') return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** The number with the fewest digits between lo and hi. */
export function roundest(lo: number, hi: number): number {
  if (!(lo < hi)) return lo;
  if (lo <= 0 && hi >= 0) return 0;
  for (let e = Math.ceil(Math.log10(Math.max(Math.abs(lo), Math.abs(hi)))); ; e--) {
    const step = 10 ** e;
    const v = Math.round((lo + hi) / 2 / step) * step;
    if (v >= lo && v <= hi) return Number(v.toPrecision(12));
    for (const w of [Math.ceil(lo / step) * step, Math.floor(hi / step) * step]) if (w >= lo && w <= hi) return Number(w.toPrecision(12));
  }
}

/**
 * A precise instrument slider: drag the track, use arrow keys (Shift = fine), Home and End,
 * or click the value to type it. Calls `commit` once per finished change (for undo).
 */
export function createSlider(p: ParamSpec, commit: (label: string) => void): SliderHandle {
  const log = p.scale === 'log' && p.min > 0;
  const toT = (v: number): number =>
    log ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min);
  const fromT = (t: number): number => {
    const tt = clamp(t, 0, 1);
    let v = log ? p.min * (p.max / p.min) ** tt : p.min + tt * (p.max - p.min);
    if (p.step && !log) v = Math.round(v / p.step) * p.step;
    return clamp(v, p.min, p.max);
  };

  const sym = h('span.sym');
  renderTex(sym, p.symbol);
  const val = h('span.val', { title: 'Click to type a value' });
  const unit = h('span.unit', {}, p.unit);
  const fill = h('div.fill');
  const thumb = h('div.thumb');
  const track = h('div.track', {
    tabindex: 0,
    role: 'slider',
    'aria-label': p.label,
    'aria-valuemin': p.min,
    'aria-valuemax': p.max,
  });
  if (!log && p.min < 0 && p.max > 0) track.append(h('div.zero', { style: `left:${toT(0) * 100}%` }));
  if (p.ourValue !== undefined) {
    track.append(h('div.our', { style: `left:${toT(p.ourValue) * 100}%`, title: 'Value in our universe' }));
  }
  track.append(fill, thumb);
  const el = h(
    'div.slider',
    { title: p.hint ?? '' },
    h('div.row', {}, h('span.name', {}, p.label), sym, val, unit),
    track,
  );

  let dragging = false;
  let editing = false;
  let last = NaN;

  const paint = (v: number): void => {
    const t = clamp(toT(v), 0, 1);
    thumb.style.left = `${t * 100}%`;
    const base = !log && p.min < 0 && p.max > 0 ? toT(0) : 0;
    fill.style.left = `${Math.min(t, base) * 100}%`;
    fill.style.width = `${Math.abs(t - base) * 100}%`;
    const text = fmt(v, typeof p.digits === 'function' ? p.digits(v) : (p.digits ?? 3));
    track.setAttribute('aria-valuenow', String(v));
    track.setAttribute('aria-valuetext', p.unit ? `${text} ${p.unit}` : text);
    if (!editing) val.textContent = text;
  };

  const setFromEvent = (e: PointerEvent): void => {
    const r = track.getBoundingClientRect();
    const at = (px: number): number => fromT((e.clientX - r.left + px) / r.width);
    // without a step: of all numbers this pixel stands for, the roundest, so that a value like 3 can be met with the mouse
    p.set(p.step && !log ? at(0) : roundest(at(-0.5), at(0.5)));
    paint(p.get());
  };

  track.addEventListener('pointerdown', (e) => {
    dragging = true;
    el.classList.add('drag');
    track.setPointerCapture(e.pointerId);
    setFromEvent(e);
  });
  track.addEventListener('pointermove', (e) => {
    if (dragging) setFromEvent(e);
  });
  const end = (): void => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('drag');
    commit(`Change ${p.label}`);
  };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);

  track.addEventListener('keydown', (e) => {
    const end = { Home: p.min, End: p.max }[e.key];
    if (end === undefined && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    if (end !== undefined) {
      p.set(end);
      paint(p.get());
      commit(`Change ${p.label}`);
      return;
    }
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const frac = e.shiftKey ? 0.002 : 0.02;
    const cur = p.get();
    let v = fromT(toT(cur) + dir * frac);
    // With a step coarser than the 2 % nudge, rounding would put the value back where it was
    // (line density: 8 + 0.44 → 8), so a key press always moves at least one step.
    // (Compared with a margin: 3 · 0.1 is not exactly 0.3.)
    if (p.step && !log && Math.abs(v - cur) < p.step / 2) v = clamp((Math.round(cur / p.step) + dir) * p.step, p.min, p.max);
    p.set(v);
    paint(p.get());
    commit(`Change ${p.label}`);
  });

  val.addEventListener('click', () => {
    if (editing) return;
    editing = true;
    const input = h('input', { type: 'text', value: String(+p.get().toPrecision(6)) });
    val.textContent = '';
    val.append(input);
    input.focus();
    input.select();
    const finish = (apply: boolean): void => {
      if (!editing) return;
      editing = false;
      const v = parseTypedValue(input.value);
      input.remove();
      if (apply && v !== null) {
        p.set(clamp(v, p.min, p.max));
        commit(`Set ${p.label}`);
      }
      paint(p.get());
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  });

  const refresh = (): void => {
    if (dragging) return;
    const v = p.get();
    if (v !== last) {
      last = v;
      paint(v);
    }
  };
  refresh();
  return { el, refresh };
}
