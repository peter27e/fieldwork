import type { GuideAction, GuideStep, ModeId } from '../modes/mode';

/** Which steps of a "how to use" guide the user has done. Steps count in any order. */
export class GuideProgress {
  readonly done = new Set<string>();

  constructor(readonly steps: GuideStep[]) {}

  /** Something the user just did; true if it ticked a step. */
  did(action: GuideAction): boolean {
    const s = this.steps.find((x) => x.on.includes(action));
    if (!s || this.done.has(s.id)) return false;
    this.done.add(s.id);
    return true;
  }

  /** The first step still open, or null when all are done. */
  current(): string | null {
    return this.steps.find((s) => !this.done.has(s.id))?.id ?? null;
  }

  complete(): boolean {
    return this.current() === null;
  }

  restart(): void {
    this.done.clear();
  }
}

/** Split a guide text at its key marks: `Press [R].` becomes text, key, text. */
export function splitKeys(text: string): ({ text: string } | { key: string })[] {
  return text
    .split(/(\[[^\]]+\])/)
    .filter((p) => p !== '')
    .map((p) => (p.startsWith('[') ? { key: p.slice(1, -1) } : { text: p }));
}

/** Modes for which something has been seen, in the browser's storage. */
class Seen {
  constructor(private readonly key: string) {}

  private list(): string[] {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(this.key) ?? '[]');
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return []; // storage blocked or damaged: it just comes again
    }
  }

  has(id: ModeId): boolean {
    return this.list().includes(id);
  }

  mark(id: ModeId): void {
    if (this.has(id)) return;
    try {
      localStorage.setItem(this.key, JSON.stringify([...this.list(), id]));
    } catch {
      // storage blocked
    }
  }
}

/** Modes whose guide the user has closed or finished; it no longer opens by itself then. */
export const guides = new Seen('fieldwork.guide.seen');
/** Modes whose intro has run to its end or was skipped. */
export const intros = new Seen('fieldwork.intro.seen');
