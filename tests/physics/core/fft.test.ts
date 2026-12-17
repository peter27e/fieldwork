import { describe, expect, it } from 'vitest';
import { fft, fftWavenumbers } from '../../../src/physics/core/fft';
import { EPS, expectNear, expectRel, mulberry32 } from '../helpers';

/** Naive O(n²) DFT with sign −1 (forward) as in the contract; twiddle angles reduced mod n. */
function naiveDFT(re: Float64Array, im: Float64Array): { re: Float64Array; im: Float64Array } {
  const n = re.length;
  const R = new Float64Array(n);
  const I = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let sr = 0;
    let si = 0;
    for (let j = 0; j < n; j++) {
      const ang = (-2 * Math.PI * ((j * k) % n)) / n;
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      sr += re[j] * c - im[j] * s;
      si += re[j] * s + im[j] * c;
    }
    R[k] = sr;
    I[k] = si;
  }
  return { re: R, im: I };
}

function randomSignal(n: number, seed: number) {
  const rand = mulberry32(seed);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    re[i] = rand() * 2 - 1;
    im[i] = rand() * 2 - 1;
  }
  return { re, im };
}

const maxDiff = (a: Float64Array, b: Float64Array) => {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
};

describe('fft', () => {
  for (const n of [1, 2, 4, 8, 64, 256]) {
    it(`matches the naive DFT on random complex data, n = ${n}`, () => {
      const { re, im } = randomSignal(n, 100 + n);
      const ref = naiveDFT(re, im);
      fft(re, im);
      // Entries |x| ≤ 1. Both the naive n-term sums and the FFT carry round-off ≲ c·n·ε per
      // coefficient (c ~ 10–50, between random-walk and worst-case growth): budget 45·ε·n.
      const tol = 1e-14 * Math.max(n, 1);
      expect(maxDiff(re, ref.re)).toBeLessThanOrEqual(tol);
      expect(maxDiff(im, ref.im)).toBeLessThanOrEqual(tol);
    });
  }

  it('uses the forward sign e^(−2πi·jk/n): a pure mode e^(+2πi·mj/n) lands in bin m with height n', () => {
    const n = 16;
    for (const m of [3, 13]) {
      const re = new Float64Array(n);
      const im = new Float64Array(n);
      for (let j = 0; j < n; j++) {
        re[j] = Math.cos((2 * Math.PI * m * j) / n);
        im[j] = Math.sin((2 * Math.PI * m * j) / n);
      }
      fft(re, im);
      for (let k = 0; k < n; k++) {
        // Round-off of 16 unit-size terms.
        expectNear(re[k], k === m ? n : 0, 1e-13, `Re X_${k}`);
        expectNear(im[k], 0, 1e-13, `Im X_${k}`);
      }
    }
  });

  it('transforms a shifted delta into e^(−2πi·k/n)', () => {
    const n = 8;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    re[1] = 1;
    fft(re, im);
    for (let k = 0; k < n; k++) {
      expectNear(re[k], Math.cos((2 * Math.PI * k) / n), 8 * EPS, `Re X_${k}`);
      expectNear(im[k], -Math.sin((2 * Math.PI * k) / n), 8 * EPS, `Im X_${k}`);
    }
  });

  it('inverse is scaled by 1/n: inverse of all ones is a unit delta', () => {
    const n = 32;
    const re = new Float64Array(n).fill(1);
    const im = new Float64Array(n);
    fft(re, im, true);
    for (let j = 0; j < n; j++) {
      expectNear(re[j], j === 0 ? 1 : 0, 16 * EPS, `x_${j}`);
      expectNear(im[j], 0, 16 * EPS, `x_${j}`);
    }
  });

  for (const n of [2, 64, 1024]) {
    it(`inverse ∘ forward is the identity, n = ${n}`, () => {
      const { re, im } = randomSignal(n, 7 * n);
      const re0 = re.slice();
      const im0 = im.slice();
      fft(re, im);
      fft(re, im, true);
      // log₂(n) butterfly levels each way, each adding ~ε relative error.
      const tol = 4 * EPS * (2 * Math.log2(n) + 2);
      expect(maxDiff(re, re0)).toBeLessThanOrEqual(tol);
      expect(maxDiff(im, im0)).toBeLessThanOrEqual(tol);
    });
  }

  it('satisfies Parseval: Σ|x|² = (1/n)·Σ|X|²', () => {
    const n = 512;
    const { re, im } = randomSignal(n, 99);
    let ex = 0;
    for (let i = 0; i < n; i++) ex += re[i] ** 2 + im[i] ** 2;
    fft(re, im);
    let eX = 0;
    for (let i = 0; i < n; i++) eX += re[i] ** 2 + im[i] ** 2;
    // Relative round-off of a length-n sum of positive terms plus the FFT's log₂(n)·ε.
    expectRel(eX / n, ex, 1e-13, 'Parseval');
  });

  it('gives Hermitian symmetry X_(n−k) = conj(X_k) for real input', () => {
    const n = 64;
    const { re } = randomSignal(n, 5);
    const im = new Float64Array(n);
    fft(re, im);
    for (let k = 1; k < n; k++) {
      expectNear(re[n - k], re[k], 1e-13, 'Re symmetry');
      expectNear(im[n - k], -im[k], 1e-13, 'Im antisymmetry');
    }
    expectNear(im[0], 0, 1e-13, 'Im X_0');
    expectNear(im[n / 2], 0, 1e-13, 'Im X_(n/2)');
  });
});

describe('fftWavenumbers', () => {
  it('lists 2π·j/L for j < n/2 and 2π·(j − n)/L for j > n/2 (FFT order)', () => {
    const n = 8;
    const L = 6 * Math.PI; // 2π/L = 1/3
    const k = fftWavenumbers(n, L);
    expect(k.length).toBe(n);
    const expected = [0, 1 / 3, 2 / 3, 1, NaN, -1, -2 / 3, -1 / 3];
    for (let j = 0; j < n; j++) {
      if (j === n / 2) continue;
      expectNear(k[j], expected[j], 4 * EPS, `k_${j}`);
    }
    // The Nyquist entry may be stored as +π·n/L or −π·n/L; its magnitude is fixed.
    expectNear(Math.abs(k[n / 2]), 4 / 3, 4 * EPS, '|k_Nyquist|');
  });

  it('gives exact spectral derivatives together with fft (same sign and ordering conventions)', () => {
    const n = 64;
    const L = 5;
    const w = (2 * Math.PI) / L;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    const dExact = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      const x = -L / 2 + (j * L) / n;
      re[j] = Math.exp(Math.sin(w * x));
      dExact[j] = w * Math.cos(w * x) * re[j];
    }
    const k = fftWavenumbers(n, L);
    fft(re, im);
    // Multiply by i·k.
    for (let j = 0; j < n; j++) {
      const r = re[j];
      re[j] = -k[j] * im[j];
      im[j] = k[j] * r;
    }
    fft(re, im, true);
    // Fourier coefficients of e^(sin) decay like 1/(2^m·m!), negligible at m = 32: error is
    // round-off amplified by k_max = π·n/L ≈ 40.
    for (let j = 0; j < n; j++) {
      expectNear(re[j], dExact[j], 1e-11, `f′(x_${j})`);
      expectNear(im[j], 0, 1e-11, `Im f′(x_${j})`);
    }
  });
});
