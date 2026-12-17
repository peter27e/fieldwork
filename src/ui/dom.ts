type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | EventListener | null | undefined>;

/** Create an element: h('div.panel#id', { title: 'x', onclick: fn }, child, …). */
export function h<K extends keyof HTMLElementTagNameMap>(
  spec: K | `${K}.${string}` | `${K}#${string}`,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const m = /^([a-z0-9]+)((?:[.#][\w-]+)*)$/i.exec(spec);
  const tag = (m?.[1] ?? 'div') as K;
  const el = document.createElement(tag);
  for (const part of (m?.[2] ?? '').match(/[.#][\w-]+/g) ?? []) {
    if (part.startsWith('.')) el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else if (k === 'class') {
      for (const c of String(v).split(/\s+/).filter(Boolean)) el.classList.add(c);
    } else if (k === 'html') {
      el.innerHTML = String(v);
    } else if (v === true) {
      el.setAttribute(k, '');
    } else {
      el.setAttribute(k, String(v));
    }
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export function clear(el: Element): void {
  while (el.firstChild) el.firstChild.remove();
}

/** Format a number for instrument read-outs: fixed significant digits, DIN-style exponent. */
export function fmt(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return x > 0 ? '∞' : x < 0 ? '−∞' : '—';
  if (x === 0) return '0';
  const ax = Math.abs(x);
  if (ax >= 1e-3 && ax < 1e5) {
    const decimals = Math.max(0, digits - 1 - Math.floor(Math.log10(ax)));
    return x.toFixed(Math.min(decimals, 6)).replace('-', '−');
  }
  const e = Math.floor(Math.log10(ax));
  const mant = x / 10 ** e;
  return `${mant.toFixed(Math.max(0, digits - 1)).replace('-', '−')}·10${superscript(e)}`;
}

const SUP: Record<string, string> = {
  '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
};

export function superscript(n: number): string {
  return String(n)
    .split('')
    .map((c) => SUP[c] ?? c)
    .join('');
}

/** Number with unit, e.g. "3.20 nC". */
export function fmtUnit(x: number, unit: string, digits = 3): string {
  return unit ? `${fmt(x, digits)} ${unit}` : fmt(x, digits);
}

/** Pick an SI prefix so the mantissa lies in [1, 1000). */
export function fmtSI(x: number, unit: string, digits = 3): string {
  if (!Number.isFinite(x) || x === 0) return fmtUnit(x, unit, digits);
  const prefixes: [number, string][] = [
    [1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f'],
  ];
  const ax = Math.abs(x);
  for (const [f, p] of prefixes) {
    if (ax >= f * 0.9995) return `${fmt(x / f, digits)} ${p}${unit}`;
  }
  return fmtUnit(x, unit, digits);
}
