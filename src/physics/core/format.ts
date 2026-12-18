// Number formatting for read-outs (DIN 1302: `·` before the power of ten, true minus sign).
// Pure, so a simulation (src/modes/<mode>/sim/) words its progress the way the UI shows numbers.

/** Format a number for instrument read-outs: fixed significant digits, DIN-style exponent. */
export function fmt(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return x > 0 ? '∞' : x < 0 ? '−∞' : '—';
  if (x === 0) return '0';
  // Round first and take the exponent of the rounded value: 9.9996·10⁵ is 1.00·10⁶, not 10.00·10⁵.
  const [mant = '', exp = '0'] = x.toExponential(Math.max(0, digits - 1)).split('e');
  const e = Number(exp);
  if (e >= -3 && e < 5) return x.toFixed(Math.min(Math.max(0, digits - 1 - e), 6)).replace('-', '−');
  return `${mant.replace('-', '−')}·10${superscript(e)}`;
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

/** Pick an SI prefix so the mantissa, rounded to `digits` significant digits, lies in [1, 1000). */
export function fmtSI(x: number, unit: string, digits = 3): string {
  if (!Number.isFinite(x) || x === 0) return fmtUnit(x, unit, digits);
  const prefixes: [number, string][] = [
    [1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f'],
  ];
  // 999.6 shows as 1.00 k at three digits, but 999.99 stays 999.99 at five.
  const ax = Math.abs(Number(x.toPrecision(Math.max(1, digits))));
  for (const [f, p] of prefixes) {
    if (ax >= f) return `${fmt(x / f, digits)} ${p}${unit}`;
  }
  return fmtUnit(x, unit, digits);
}
