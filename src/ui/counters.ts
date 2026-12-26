import type { CounterSpec } from '../modes/mode';
import { h } from './dom';
import type { SliderHandle } from './slider';

/** A table of counters. Calls `commit` once per change (for undo). Fields: Enter or a click adds one, Backspace, a right click or the small minus takes one away. */
export function createCounters(c: CounterSpec, commit: (label: string) => void): SliderHandle {
  const n = c.columns.length;
  const grid = h('div.counters', { 'data-counters': c.id, role: 'group', 'aria-label': c.label });
  grid.style.setProperty('--columns', String(n));
  const heading = (text: string, span: number, color: string, kind: string): HTMLElement => {
    const el = h('span', { class: kind }, text);
    el.style.gridColumn = `span ${span}`;
    el.style.color = color;
    return el;
  };
  grid.append(h('span'));
  for (let i = 0, j; i < n; i = j) {
    for (j = i + 1; j < n && c.columns[j]!.group === c.columns[i]!.group; j++);
    grid.append(heading(c.columns[i]!.group, j - i, c.columns[i]!.color, 'cgroup'));
  }
  grid.append(h('span'), ...c.columns.map((x) => heading(x.label, 1, x.color, 'ccol')));
  const paints: (() => void)[] = [];
  c.rows.forEach((name, row) => {
    grid.append(h('span.crow', {}, name));
    c.columns.forEach((x, column) => {
      const change = (by: 1 | -1): void => {
        if (!c.add(row, column, by)) return;
        paint();
        commit(`${by > 0 ? 'Add' : 'Take away'}: ${c.describe(row, column)}`);
      };
      const count = h('span.cn');
      const field = h('button.cfield', { title: `${c.describe(row, column)}. Right click takes one away.`, onclick: () => change(1) }, count);
      const minus = h('button.cminus', { tabindex: -1, 'aria-label': `One less: ${c.describe(row, column)}`, onclick: () => change(-1) }, '−');
      field.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        change(-1);
      });
      field.addEventListener('keydown', (e) => {
        if (e.key !== 'Backspace' && e.key !== 'Delete' && e.key !== '-') return;
        e.preventDefault();
        e.stopPropagation(); // Delete is a key of the whole program
        change(-1);
      });
      const cell = h('div.ccell', { 'data-cell': `${row}-${column}` }, field, minus);
      cell.style.setProperty('--col', x.color);
      const paint = (): void => {
        const k = c.get(row, column);
        field.disabled = k === null;
        cell.classList.toggle('on', (k ?? 0) > 0);
        const text = k === null ? '' : k === 0 ? '·' : String(k);
        if (count.textContent !== text) count.textContent = text;
        field.setAttribute('aria-label', `${c.describe(row, column)}: ${k ?? 'not possible now'}`);
      };
      paints.push(paint);
      grid.append(cell);
    });
  });
  const refresh = (): void => paints.forEach((p) => p());
  refresh();
  return { el: grid, refresh };
}
