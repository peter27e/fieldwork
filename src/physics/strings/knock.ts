/**
 * A short blow on a string (docs/contracts/milestone6-physics.md). It adds the momentum j(σ) per length; along itself a string cannot be pushed, so only the part j⊥ across it counts.
 * The energy per old length becomes ε = |l + j⊥| = |r + j⊥|, and l* = (l + j⊥)/ε, r* = (r + j⊥)/ε are unit vectors again: a free string once more.
 */
import { gaussLegendre } from '../core/quadrature';
import { add, addScaled, dot, norm, normalize, normSq, scale, sub, type Vec3 } from '../core/vec3';
import { closedStrand, lengthOf, openStrand, position, type Strand } from './strand';
import { apart, arcFor, arcsWith, fitted, inStep, slice, Turn, Wave, type Arc, type Stretch } from './wave';

export interface Blow {
  sigma: number;
  impulse: Vec3;
  width: number;
}

/** With so many arcs in both waves the cusps are found in about 15 ms. After more blows the waves are drawn a little more coarsely instead of getting more of them. */
const ENOUGH = 900;
/** More than this, which only a string with very many corners can have: finding the cusps would hold up the picture. */
export const MOST_ARCS = 2000;

/** ∫₀ˣ (1 − x²)³. */
const bellSum = (x: number): number => x * (1 - x * x * (1 - x * x * (3 / 5 - (x * x) / 7)));

/** Halvings of a stretch between two joins at most: to 1e-7 of it. */
const DEPTH = 24;
/**
 * Sums over a piece and over its two halves have to agree to this share. Those over the halves, which are used, are then better by a factor of 2¹² (6 Gauss points).
 * This also finds the spots next to a cusp, where the direction of the string turns round within a very short stretch.
 */
const SUMS = 1e-7;
/** So many pieces make a blow at most, about 0.3 s of work. A string that has been hit again and again on one spot can need more, and the next one more still. */
export const MOST_PIECES = 20_000;
/**
 * Every blow makes X′ shorter by 1/ε. Shorter than this, l − r is only what the arcs were rounded off by, and has no direction any more: then all of the blow counts, as it does for a single point that moves at c.
 */
const FOLDED = 1e-11;

/** Between two joins: both waves are one arc each. */
interface Between {
  /** σ where it begins. */
  from: number;
  left: Turn;
  right: Turn;
}

export function knock(s: Strand, t: number, blow: Blow): { strand: Strand; taken: Vec3 } | null {
  const { impulse } = blow;
  if (!Number.isFinite(blow.sigma) || !impulse.every(Number.isFinite) || !(blow.width > 0 && blow.width < Infinity)) throw new RangeError('a blow needs a place, a momentum and a width');
  const L = lengthOf(s);
  const width = s.open ? blow.width : Math.min(blow.width, L / 2);
  const middle = s.open ? Math.min(L, Math.max(0, blow.sigma)) : blow.sigma - L * Math.floor(blow.sigma / L);
  // on a closed string the stretch may reach over σ = 0
  const middles = (s.open ? [middle] : [middle - L, middle, middle + L]).filter((m) => m + width > 0 && m - width < L);
  const offered = s.open ? bellSum(Math.min(1, (L - middle) / width)) - bellSum(Math.max(-1, -middle / width)) : 2 * bellSum(1);
  const strongest = scale(impulse, 1 / (offered * width));
  /** j at σ. */
  const push = (sigma: number): Vec3 => {
    const x = Math.min(...middles.map((m) => Math.abs(sigma - m))) / width;
    return x < 1 ? scale(strongest, (1 - x * x) ** 3) : [0, 0, 0];
  };

  const left: Arc[] = [];
  const right: Arc[] = [];
  let taken: Vec3 = [0, 0, 0];
  const edges = [0, L, ...middles.flatMap((m) => [m - width, m + width])].filter((x) => x >= 0 && x <= L).sort((a, b) => a - b);
  for (let i = 1; i < edges.length; i++) {
    const [a, b] = [edges[i - 1]!, edges[i]!];
    if (b - a <= 1e-12 * L) continue;
    const l = slice(s.left, a + t, b + t);
    const r = slice(s.right, a - t, b - t);
    if (!middles.some((m) => Math.abs((a + b) / 2 - m) < width)) {
      left.push(...l);
      right.push(...r);
      continue;
    }
    const hit = struck(between(l, r, a), push, 1e-14 * L);
    if (!hit) return null;
    left.push(...hit.left);
    right.push(...hit.right);
    taken = add(taken, hit.taken);
  }
  const at = position(s, t, 0);
  // the wave of an open string holds both; its second half is what runs the other way, seen from the far end
  const back = (): Arc[] => right.reverse().map((x) => ({ from: x.to, to: x.from, length: x.length }));
  const waves = (s.open ? [[...left, ...back()]] : [left, right]).map((arcs) => fitted(arcs, ENOUGH));
  if (waves.some((arcs) => arcs.length > MOST_ARCS)) return null;
  const [l, r] = waves.map((arcs) => new Wave(arcs));
  return { strand: r ? closedStrand(l!, r, at) : openStrand(l!, at), taken };
}

function cut(a: Arc, x: number): [Arc, Arc] {
  const mid = new Turn(a).value(x);
  return [{ from: a.from, to: mid, length: x }, { from: mid, to: a.to, length: a.length - x }];
}

/** Both waves cut where either of them has a join. */
function between(l: Arc[], r: Arc[], from: number): Between[] {
  const out: Between[] = [];
  const [ls, rs] = [[...l].reverse(), [...r].reverse()];
  const tiny = 1e-13 * l.reduce((sum, a) => sum + a.length, 0);
  while (ls.length > 0 && rs.length > 0) {
    let [a, b] = [ls.pop()!, rs.pop()!];
    // joins closer together than rounding are one
    if (a.length > b.length + tiny) {
      const [first, rest] = cut(a, b.length);
      ls.push(rest);
      a = first;
    } else if (b.length > a.length + tiny) {
      const [first, rest] = cut(b, a.length);
      rs.push(rest);
      b = first;
    }
    out.push({ from, left: new Turn(a), right: new Turn({ ...b, length: a.length }) });
    from += a.length;
  }
  return out;
}

const { nodes, weights } = gaussLegendre(6);

/** The new arcs of a stretch that is hit, or null if that takes too many pieces. What keeps less energy than `nothing` is left out: it would be lost in the sums over the arcs. */
function struck(parts: Between[], push: (sigma: number) => Vec3, nothing: number): { left: Arc[]; right: Arc[]; taken: Vec3 } | null {
  const left: Arc[] = [];
  const right: Arc[] = [];
  let taken: Vec3 = [0, 0, 0];
  let pieces = 0;

  for (const { from, left: l, right: r } of parts) {
    const whole = l.length;
    /** X′ without its factor ½. */
    const along = (x: number): Vec3 => apart(l, r, x);
    const longest = Math.max(...[0, 0.5, 1].map((k) => norm(along(k * whole))));
    /** j⊥ at x. In a cusp X′ is zero but its direction has a limit: that of a little further inside. */
    const across = (x: number): Vec3 => {
      const j = push(from + x);
      if (longest < FOLDED) return j;
      let d = along(x);
      if (norm(d) < 1e-9 * longest) d = along(x + 1e-4 * (x < whole / 2 ? whole : -whole));
      return addScaled(j, d, -dot(j, d) / normSq(d));
    };
    /** ε. Both are the same but for rounding; as √(1 + 2Ẋ·j⊥ + j⊥²) half of the digits would be lost where the blow brings a piece to rest. */
    const energy = (x: number, j: Vec3): number => Math.max(norm(add(l.value(x), j)), norm(add(r.value(x), j)));
    /** Both new waves at x. Without any energy left the direction does not matter. */
    const values = (x: number): Vec3[] => {
      const j = across(x);
      return [l.value(x), r.value(x)].map((v) => (norm(add(v, j)) < 1e-12 ? v : normalize(add(v, j))));
    };
    const sums = (a: number, b: number): { j: Vec3; length: number } => {
      const h = (b - a) / 2;
      let j: Vec3 = [0, 0, 0];
      let length = 0;
      for (let k = 0; k < nodes.length; k++) {
        const x = a + h * (1 + nodes[k]!);
        const here = across(x);
        j = addScaled(j, here, h * weights[k]!);
        length += h * weights[k]! * energy(x, here);
      }
      return { j, length };
    };
    const piece = (a: number, b: number, depth: number): void => {
      if (++pieces > MOST_PIECES) return;
      const mid = (a + b) / 2;
      const [rough, one, two] = [sums(a, b), sums(a, mid), sums(mid, b)];
      const j = add(one.j, two.j);
      const [il, ir] = [add(l.over(a, b), j), add(r.over(a, b), j)];
      // summed over the same points as j, so |il| and |ir| are never larger than this, however rough the sums are
      const length = one.length + two.length;
      if (length < nothing) {
        taken = add(taken, j);
        return;
      }
      const [first, half, last] = [values(a), values(mid), values(b)];
      const stretch = (k: 0 | 1, integral: Vec3): Stretch => ({ first: first[k]!, mid: half[k]!, last: last[k]!, share: one.length / length, integral, length });
      const [sl, sr] = [stretch(0, il), stretch(1, ir)];
      const settled = Math.abs(rough.length - length) <= SUMS * length && norm(sub(rough.j, j)) <= SUMS * length;
      const [al, ar] = settled || depth === 0 ? [arcFor(sl), arcFor(sr)] : [null, null];
      if ((al && ar) || depth === 0) {
        let [ls, rs] = [al ? [al] : arcsWith(il, length, sub(sl.last, sl.first)), ar ? [ar] : arcsWith(ir, length, sub(sr.last, sr.first))];
        // where only one of the waves jumps, the other one is cut as well
        if (ls.length > rs.length) rs = cut(rs[0]!, ls[0]!.length);
        else if (rs.length > ls.length) ls = cut(ls[0]!, rs[0]!.length);
        left.push(...ls);
        right.push(...rs);
        taken = add(taken, j);
        return;
      }
      piece(a, mid, depth - 1);
      piece(mid, b, depth - 1);
    };
    piece(0, whole, DEPTH);
    if (pieces > MOST_PIECES) return null;
  }
  // Both waves have been cut at each other's joins: without this, every blow on the same spot would double the number of arcs. In step, because X′ is their difference
  const [l, r] = inStep([left, right]);
  return { left: l!, right: r!, taken };
}
