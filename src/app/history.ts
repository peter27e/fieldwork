interface Entry {
  label: string;
  /** The setup on the far side of this action. */
  state: string;
  /** If the action replaced the scene: the far side whole (running state included), as it was when it was left. */
  whole?: unknown;
}

/** One step through the history: the setup to go to, and the whole scene if the history holds it. */
export interface HistoryStep {
  label: string;
  state: unknown;
  whole?: unknown;
}

/** So many replaced scenes are held whole; each can be megabytes. */
const WHOLE_SCENES = 5;

/** Undo/redo over serialised setups. */
export class History {
  private past: Entry[] = [];
  private future: Entry[] = [];
  private current: string | null = null;
  limit = 200;

  /** Start a fresh history at `state`. */
  reset(state: unknown): void {
    this.past = [];
    this.future = [];
    this.current = JSON.stringify(state);
  }

  /**
   * Record that the scene is now `state`. False, and no entry, if nothing changed. An action that replaces the whole
   * scene passes what was there `before`; it is an entry even if the setups are equal, because the runs differ.
   */
  commit(label: string, state: unknown, before?: unknown): boolean {
    const s = JSON.stringify(state);
    if (s === this.current && before === undefined) return false;
    if (this.current !== null) this.past.push(entry(label, this.current, before));
    if (this.past.length > this.limit) this.past.shift();
    for (const e of this.past.filter((x) => x.whole !== undefined).slice(0, -WHOLE_SCENES)) delete e.whole;
    this.future = [];
    this.current = s;
    return true;
  }

  /** Does the next step lead to a scene that is held whole? Then pass the one it leaves as `here`, to come back to it. */
  whole(way: 'undo' | 'redo'): boolean {
    return (way === 'undo' ? this.past : this.future).at(-1)?.whole !== undefined;
  }

  undo(here?: unknown): HistoryStep | null {
    return this.go(this.past, this.future, here);
  }

  redo(here?: unknown): HistoryStep | null {
    return this.go(this.future, this.past, here);
  }

  private go(from: Entry[], to: Entry[], here: unknown): HistoryStep | null {
    const e = from.pop();
    if (!e || this.current === null) return null;
    to.push(entry(e.label, this.current, here));
    this.current = e.state;
    return { ...e, state: JSON.parse(e.state) };
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }
}

const entry = (label: string, state: string, whole: unknown): Entry => (whole === undefined ? { label, state } : { label, state, whole });
