/**
 * Which strings there are at which time. Between events every string is an exact solution. An event ends one string and begins others in its place: a knock one, a cut (later) two.
 * So time can run backwards through events, and nothing has to be stored but the strings.
 */
import type { Strand } from '../../../physics/strings/strand';

/** One step in metres on the way of light (c = 1). A power of two, so that all times are exact. */
export const DT = 1 / 128;

export interface Life {
  /** Its place in the film, given in the order in which strings begin. */
  readonly id: number;
  readonly strand: Strand;
  /** There in all steps with from ≤ step < to; ±Infinity: always. */
  readonly from: number;
  readonly to: number;
  /** What its own clock shows at step 0. */
  readonly clock: number;
}

export class Film {
  private lives: Life[];

  constructor(first: readonly { strand: Strand; clock: number }[]) {
    this.lives = first.map(({ strand, clock }, id) => ({ id, strand, clock, from: -Infinity, to: Infinity }));
  }

  alive(step: number): Life[] {
    return this.lives.filter((l) => l.from <= step && step < l.to);
  }

  /** Every string that is there at some time between these steps, both included. */
  between(first: number, last: number): Life[] {
    return this.lives.filter((l) => l.from < l.to && l.from <= last && first < l.to);
  }

  /** The time a string's own clock shows, `part` of a step further on. */
  own(life: Life, step: number, part = 0): number {
    return life.clock + (step + part) * DT;
  }

  /** In this step the string `id` ends and these begin, each on a clock of its own that starts now. What was to come later is forgotten. */
  event(step: number, id: number, made: readonly Strand[]): void {
    const ends = this.lives[id];
    if (!ends || !(ends.from <= step && step < ends.to)) throw new RangeError('this string is not there now');
    // strings are kept in the order in which they begin, so the ones to forget are the last ones
    const kept = this.lives.filter((l) => l.from <= step).map((l) => (l.id === id ? { ...l, to: step } : l.to > step ? { ...l, to: Infinity } : l));
    this.lives = [...kept, ...made.map((strand, i) => ({ id: kept.length + i, strand, clock: -step * DT, from: step, to: Infinity }))];
  }
}
