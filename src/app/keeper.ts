import type { SavedScene } from './sceneFile';

/** An edit is kept after this long (ms); edits in quick succession are kept together. */
const AFTER_EDIT = 1000;
/** A running simulation is read into memory this often (ms), so that a closing page has something recent to write. */
const READ_EVERY = 1000;
/** It is written this often (ms): at most this much is lost if the browser crashes. */
const WRITE_EVERY = 10_000;

/** Decides when the open scene is kept, so that it is still there after leaving the mode or closing the page. Times in ms. */
export class Keeper {
  /** Is the open scene the user's latest? One from a link or from Learn is not, until it is changed. */
  private mine = false;
  private readDue = Infinity;
  private writeDue = Infinity;
  private started = 0;
  /** The latest reading, while it is not written. */
  private latest: { n: number; scene: SavedScene } | null = null;
  /** Per scene: number of the newest reading written. */
  private written = new Map<string, number>();

  constructor(
    /** Reads the scene during the call; the result may arrive later. */
    private readonly capture: () => Promise<SavedScene | null>,
    private readonly put: (s: SavedScene) => Promise<void>,
  ) {}

  /** Another scene is open now. */
  start(mine: boolean): void {
    this.mine = mine;
    this.latest = null;
    this.readDue = this.writeDue = Infinity;
  }

  /** The user changed the scene: from here on it is theirs. */
  edited(now: number): void {
    this.mine = true;
    this.readDue = Math.min(this.readDue, now + AFTER_EDIT);
    this.writeDue = Math.min(this.writeDue, now + AFTER_EDIT);
  }

  /** The simulation took steps. */
  ran(now: number): void {
    if (!this.mine) return;
    this.readDue = Math.min(this.readDue, now + READ_EVERY);
    this.writeDue = Math.min(this.writeDue, now + WRITE_EVERY);
  }

  /** Once per frame. */
  tick(now: number): void {
    if (now >= this.readDue) void this.read(now >= this.writeDue);
  }

  /** Keep the scene as it is now: before leaving it. */
  keep(): Promise<void> {
    return this.read(true);
  }

  /** Write the latest reading at once, without waiting for the GPU: the page may be gone in a moment. */
  flush(): void {
    if (this.latest) void this.write(this.latest.n, this.latest.scene);
  }

  private async read(write: boolean): Promise<void> {
    if (!this.mine) return;
    this.readDue = Infinity;
    if (write) this.writeDue = Infinity;
    const n = ++this.started;
    const scene = await this.capture().catch(() => null); // the GPU went away: what was kept stays, the next change tries again
    if (!scene) return;
    if (write) await this.write(n, scene);
    else if (this.mine && n > (this.latest?.n ?? 0)) this.latest = { n, scene };
  }

  private async write(n: number, scene: SavedScene): Promise<void> {
    if (this.latest && this.latest.n <= n) this.latest = null;
    const key = `${scene.mode}/${scene.scene}`;
    if ((this.written.get(key) ?? 0) >= n) return;
    this.written.set(key, n);
    await this.put(scene);
  }
}
