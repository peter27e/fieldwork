/**
 * In-place iterative radix-2 complex FFT (Cooley–Tukey, decimation in time).
 * Twiddle factors come from a per-size table of directly evaluated cos/sin, so the
 * round-off is O(ε·log₂ n) relative to the RMS of the data (no recurrence drift).
 */

interface Table {
  cos: Float64Array;
  sin: Float64Array;
  rev: Uint32Array;
}

const tables = new Map<number, Table>();

function getTable(n: number): Table {
  let t = tables.get(n);
  if (t) return t;
  const half = n >> 1;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  for (let k = 0; k < half; k++) {
    const a = (2 * Math.PI * k) / n;
    cos[k] = Math.cos(a);
    sin[k] = Math.sin(a);
  }
  const rev = new Uint32Array(n);
  let bits = 0;
  while (1 << bits < n) bits++;
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
    rev[i] = r;
  }
  t = { cos, sin, rev };
  tables.set(n, t);
  return t;
}

/**
 * In-place radix-2 complex FFT, n a power of two. Forward: X_k = Σ x_j·e^(−2πi·jk/n), unscaled.
 * Inverse (inverse = true): x_j = (1/n)·Σ X_k·e^(+2πi·jk/n). Error O(ε·log₂ n).
 */
export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (n !== im.length) throw new Error('fft: re and im must have equal length');
  if (n < 1 || (n & (n - 1)) !== 0) throw new Error('fft: length must be a power of two');
  if (n === 1) return;
  const { cos, sin, rev } = getTable(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  const sgn = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1;
    const step = n / len;
    for (let s = 0; s < n; s += len) {
      for (let k = 0; k < h; k++) {
        const wr = cos[k * step];
        const wi = sgn * sin[k * step];
        const a = s + k;
        const b = a + h;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
  if (inverse) {
    const inv = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= inv;
      im[i] *= inv;
    }
  }
}

/**
 * Angular wavenumbers 2π·j/L (j < n/2) and 2π·(j − n)/L (j ≥ n/2) in FFT order.
 * The Nyquist entry is stored negative. Exact to one rounding per entry.
 */
export function fftWavenumbers(n: number, L: number): Float64Array {
  const k = new Float64Array(n);
  const w = (2 * Math.PI) / L;
  for (let j = 0; j < n; j++) k[j] = w * (j < n / 2 ? j : j - n);
  return k;
}
