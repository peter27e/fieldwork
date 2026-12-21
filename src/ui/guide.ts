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

const SEEN_KEY = 'fieldwork.guide.seen';

function seen(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return []; // storage blocked or damaged: the guide just opens again
  }
}

/** True once the user has closed or finished this mode's guide; it no longer opens by itself then. */
export const guideSeen = (id: ModeId): boolean => seen().includes(id);

export function markGuideSeen(id: ModeId): void {
  if (guideSeen(id)) return;
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen(), id]));
  } catch {
    // storage blocked
  }
}
