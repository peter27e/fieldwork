/** Undo/redo over serialised scene snapshots. */
export class History {
  private past: { label: string; state: string }[] = [];
  private future: { label: string; state: string }[] = [];
  private current: string | null = null;
  limit = 200;

  /** Start a fresh history at `state`. */
  reset(state: unknown): void {
    this.past = [];
    this.future = [];
    this.current = JSON.stringify(state);
  }

  /** Record that the scene is now `state`; no-op if nothing changed. */
  commit(label: string, state: unknown): void {
    const s = JSON.stringify(state);
    if (s === this.current) return;
    if (this.current !== null) this.past.push({ label, state: this.current });
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    this.current = s;
  }

  undo(): { label: string; state: unknown } | null {
    const prev = this.past.pop();
    if (!prev || this.current === null) return null;
    this.future.push({ label: prev.label, state: this.current });
    this.current = prev.state;
    return { label: prev.label, state: JSON.parse(prev.state) };
  }

  redo(): { label: string; state: unknown } | null {
    const next = this.future.pop();
    if (!next || this.current === null) return null;
    this.past.push({ label: next.label, state: this.current });
    this.current = next.state;
    return { label: next.label, state: JSON.parse(next.state) };
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }
}
