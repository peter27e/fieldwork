import type { MatrixSpec, ParamSpec } from '../modes/mode';
import { h } from './dom';
import { fmt } from '../physics/core/format';
import { parseTypedValue, type SliderHandle } from './slider';

/** Pixels of sideways drag per step. */
const PX_PER_STEP = 8;

/**
 * The cell's number after some steps from `from`: a fine step is the spec's `step`, a normal one ten of them. It stays on the grid of fine steps, so 0.1 + 0.2 reads 0.3, and within the limits;
 * a number typed beyond them can come back step by step, but not go further out.
 */
export function nudged(p: Pick<ParamSpec, 'min' | 'max' | 'step' | 'get'>, from: number, steps: number, fine: boolean): number {
  const { step = 0.01 } = p;
  const to = Number((Math.round((from + steps * step * (fine ? 1 : 10)) / step) * step).toPrecision(12));
  return Math.min(Math.max(p.max, from), Math.max(Math.min(p.min, from), to));
}

/** A 3 × 3 grid of number cells. Commits once per finished change (for undo). */
export function createMatrixInput(m: MatrixSpec, commit: (label: string) => void): SliderHandle {
  const grid = h('div.mgrid');
  for (const c of m.columns) grid.append(h('span.mcol', { style: `color:${c.color}` }, c.label));
  const cells = m.entries.map((p, k) => {
    const row = Math.floor(k / 3) + 1;
    const col = (k % 3) + 1;
    const input = h('input.mcell', {
      type: 'text',
      inputmode: 'decimal',
      'aria-label': `${m.label}, row ${row}, column ${col}`,
      title: 'Type a number, drag sideways, or press ↑ ↓ (Shift = fine)',
    });
    input.style.setProperty('--col', m.columns[k % 3]!.color);
    let typed = false;
    const paint = (): void => {
      if (typed) return;
      const text = fmt(p.get(), 3);
      if (input.value !== text) input.value = text;
    };
    const apply = (): void => {
      if (!typed) return;
      typed = false;
      const before = p.get();
      p.set(parseTypedValue(input.value) ?? Number.NaN);
      if (p.get() !== before) commit(`Set ${p.label}`);
      paint();
    };
    input.addEventListener('input', () => {
      typed = true;
    });
    input.addEventListener('focus', () => input.select());
    input.addEventListener('blur', apply);
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        apply();
        input.select();
      } else if (e.key === 'Escape') {
        typed = false;
        paint();
        input.blur();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        typed = false;
        p.set(nudged(p, p.get(), e.key === 'ArrowUp' ? 1 : -1, e.shiftKey));
        paint();
        commit(`Change ${p.label}`);
      }
    });
    input.addEventListener('pointerdown', (e) => {
      if (document.activeElement === input) return; // editing: the pointer places the caret
      const x0 = e.clientX;
      const v0 = p.get();
      let scrubbing = false;
      input.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent): void => {
        const dx = ev.clientX - x0;
        if (!scrubbing && Math.abs(dx) < 3) return;
        if (!scrubbing) {
          scrubbing = true;
          input.blur();
          input.classList.add('drag');
        }
        p.set(nudged(p, v0, Math.round(dx / PX_PER_STEP), ev.shiftKey));
        paint();
      };
      const up = (): void => {
        input.removeEventListener('pointermove', move);
        input.removeEventListener('pointerup', up);
        input.removeEventListener('pointercancel', up);
        input.classList.remove('drag');
        if (scrubbing && p.get() !== v0) commit(`Change ${p.label}`);
      };
      input.addEventListener('pointermove', move);
      input.addEventListener('pointerup', up);
      input.addEventListener('pointercancel', up);
    });
    grid.append(input);
    return paint;
  });
  const refresh = (): void => cells.forEach((paint) => paint());
  refresh();
  return { el: h('div.matrix', { 'data-matrix': m.id }, h('span.mname', {}, m.label), grid), refresh };
}
