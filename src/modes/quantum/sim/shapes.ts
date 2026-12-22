/**
 * What is painted on the sheet: an ordered list of shapes, later ones cover earlier ones. The list is the setup (undo, links, files);
 * the potential on the grid follows from it. Lengths in nm, energies in ħ²/(mₑ·nm²).
 */

export type Shape =
  /** A brush stroke through the points x₀, y₀, x₁, y₁, … Value 0 is the eraser. */
  | { kind: 'stroke'; points: number[]; radius: number; value: number }
  /** Cells whose centre lies in [x0, x1) × [y0, y1): sharp, so a wall is a whole number of cells wide. */
  | { kind: 'rect'; x0: number; y0: number; x1: number; y1: number; value: number }
  /** A round well V = −depth·(1 − r²/R²): inside it the force pulls to the middle like a spring, ω = √(2·depth)/R. */
  | { kind: 'bowl'; x: number; y: number; radius: number; depth: number };

export type Stroke = Extract<Shape, { kind: 'stroke' }>;

/** Highest wall and deepest well (about 10 eV): with the wave lab's time step the splitting stays accurate up to here. */
export const MAX_ENERGY = 130;
export const MAX_SHAPES = 200;
export const MAX_POINTS = 4000;

export class Potential {
  readonly V: Float64Array;
  /** V below the open stroke, and how much of each cell the stroke covers. */
  private readonly base: Float64Array;
  private readonly cover: Float64Array;
  private readonly dx: number;

  constructor(readonly n: number, readonly L: number) {
    this.V = new Float64Array(n * n);
    this.base = new Float64Array(n * n);
    this.cover = new Float64Array(n * n);
    this.dx = L / n;
  }

  rebuild(shapes: readonly Shape[]): void {
    this.V.fill(0);
    for (const s of shapes) this.add(s);
  }

  add(s: Shape): void {
    if (s.kind === 'stroke') {
      this.begin();
      for (let i = 0; i < s.points.length; i += 2) this.extend(s, i);
      return;
    }
    const { n, dx, V } = this;
    for (let j = 0; j < n * n; j++) {
      const x = ((j % n) - n / 2) * dx;
      const y = (Math.floor(j / n) - n / 2) * dx;
      if (s.kind === 'rect') {
        if (x >= s.x0 && x < s.x1 && y >= s.y0 && y < s.y1) V[j] = s.value;
      } else {
        const q = ((x - s.x) ** 2 + (y - s.y) ** 2) / s.radius ** 2;
        if (q < 1) V[j] = -s.depth * (1 - q);
      }
    }
  }

  /** Start a stroke on top of what is there. */
  begin(): void {
    this.base.set(this.V);
    this.cover.fill(0);
  }

  /**
   * Paint the piece of the stroke that ends in point `i` (index of its x). The edge is soft over three cells. Cover is the largest over all
   * pieces, so a stroke painted while drawing equals the finished one from the setup. Returns the rows that changed.
   */
  extend(s: Stroke, i: number): [number, number] | null {
    const { n, dx } = this;
    const bx = s.points[i]!;
    const by = s.points[i + 1]!;
    const ax = i > 0 ? s.points[i - 2]! : bx;
    const ay = i > 0 ? s.points[i - 1]! : by;
    const soft = 1.5 * dx;
    const reach = s.radius + soft;
    const index = (c: number): number => Math.min(n - 1, Math.max(0, Math.round(c / dx + n / 2)));
    const [y0, y1] = [index(Math.min(ay, by) - reach), index(Math.max(ay, by) + reach)];
    const [x0, x1] = [index(Math.min(ax, bx) - reach), index(Math.max(ax, bx) + reach)];
    const ux = bx - ax;
    const uy = by - ay;
    const len2 = ux * ux + uy * uy;
    let changed = false;
    for (let iy = y0; iy <= y1; iy++) {
      for (let ix = x0; ix <= x1; ix++) {
        const px = (ix - n / 2) * dx - ax;
        const py = (iy - n / 2) * dx - ay;
        const t = len2 > 0 ? Math.min(1, Math.max(0, (px * ux + py * uy) / len2)) : 0;
        const d = Math.hypot(px - t * ux, py - t * uy);
        const q = Math.min(1, Math.max(0, (s.radius + soft - d) / (2 * soft)));
        const c = q * q * (3 - 2 * q);
        const j = iy * n + ix;
        if (c <= this.cover[j]!) continue;
        this.cover[j] = c;
        this.V[j] = this.base[j]! * (1 - c) + s.value * c;
        changed = true;
      }
    }
    return changed ? [y0, y1] : null;
  }
}

const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Shapes from a save, or null if they are not valid. */
export function shapesFrom(x: unknown): Shape[] | null {
  if (!Array.isArray(x) || x.length > MAX_SHAPES) return null;
  const energy = (v: unknown): boolean => isNumber(v) && Math.abs(v) <= MAX_ENERGY;
  for (const s of x as Record<string, unknown>[]) {
    if (!s || typeof s !== 'object') return null;
    const ok =
      s.kind === 'stroke' ? Array.isArray(s.points) && s.points.length >= 2 && s.points.length % 2 === 0 && s.points.length <= 2 * MAX_POINTS && s.points.every(isNumber) && isNumber(s.radius) && s.radius > 0 && energy(s.value) :
      s.kind === 'rect' ? [s.x0, s.y0, s.x1, s.y1].every(isNumber) && energy(s.value) :
      s.kind === 'bowl' ? isNumber(s.x) && isNumber(s.y) && isNumber(s.radius) && s.radius > 0 && energy(s.depth) :
      false;
    if (!ok) return null;
  }
  return structuredClone(x) as Shape[];
}

/**
 * The lowest wall that a path from cell `from` to any cell with x ≥ `right` has to climb: the smallest possible maximum of V along a path
 * (steps to the four neighbours). A classical particle with less energy than this cannot get there.
 */
export function lowestPass(V: Float64Array, n: number, from: number, right: number): number {
  // Dijkstra with the maximum instead of the sum; a binary heap of (height, cell)
  const best = new Float64Array(n * n).fill(Infinity);
  const heap: number[] = [];
  const height: number[] = [];
  const push = (h: number, j: number): void => {
    let i = heap.length;
    heap.push(j);
    height.push(h);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (height[p]! <= h) break;
      heap[i] = heap[p]!;
      height[i] = height[p]!;
      i = p;
    }
    heap[i] = j;
    height[i] = h;
  };
  const pop = (): [number, number] => {
    const top: [number, number] = [height[0]!, heap[0]!];
    const h = height.pop()!;
    const j = heap.pop()!;
    if (heap.length > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && height[c + 1]! < height[c]!) c++;
        if (height[c]! >= h) break;
        heap[i] = heap[c]!;
        height[i] = height[c]!;
        i = c;
      }
      heap[i] = j;
      height[i] = h;
    }
    return top;
  };
  best[from] = V[from]!;
  push(V[from]!, from);
  while (heap.length > 0) {
    const [h, j] = pop();
    if (h > best[j]!) continue;
    const ix = j % n;
    if (ix >= right) return h;
    const iy = (j - ix) / n;
    for (const [k, inside] of [[j - 1, ix > 0], [j + 1, ix < n - 1], [j - n, iy > 0], [j + n, iy < n - 1]] as const) {
      if (!inside) continue;
      const m = Math.max(h, V[k]!);
      if (m < best[k]!) {
        best[k] = m;
        push(m, k);
      }
    }
  }
  return Infinity;
}
