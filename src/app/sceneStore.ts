import type { ModeId } from '../modes/mode';
import type { SavedScene } from './sceneFile';

/** The last state of a scene, kept in the browser. */
export interface KeptScene extends SavedScene {
  /** ms since 1970. */
  savedAt: number;
}

export interface SceneDb {
  all(): Promise<unknown[]>;
  put(key: string, s: KeptScene): Promise<void>;
  /** Calls `heard` for every scene another tab keeps. */
  onOther?(heard: (s: unknown) => void): void;
}

/**
 * The last state of every scene. All of it is read once at the start, so that opening a mode need not wait. Without a
 * database (blocked in some private windows) it remembers for the visit only.
 */
export class SceneStore {
  private kept = new Map<string, KeptScene>();
  /** Another tab kept this scene: it is the newest now. */
  onOther: (s: KeptScene) => void = () => undefined;

  private constructor(private readonly db: SceneDb | null) {}

  static async open(openDb: () => Promise<SceneDb> = browserDb, timeout = 2000): Promise<SceneStore> {
    let db: SceneDb | null = null;
    let rows: unknown[] = [];
    const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('no answer')), timeout));
    try {
      const opened = await Promise.race([openDb(), late]);
      rows = await Promise.race([opened.all(), late]);
      db = opened;
    } catch {
      // the app works without it
    }
    const store = new SceneStore(db);
    for (const r of rows) if (isKept(r)) store.kept.set(`${r.mode}/${r.scene}`, r);
    db?.onOther?.((s) => {
      if (!isKept(s)) return;
      store.kept.set(`${s.mode}/${s.scene}`, s);
      store.onOther(s);
    });
    return store;
  }

  /** A copy of the kept state of `scene`, or of the mode's most recent scene. */
  last(mode: ModeId, scene: string | null = null): KeptScene | null {
    let best: KeptScene | null = null;
    for (const s of this.kept.values()) {
      if (s.mode === mode && (scene === null || s.scene === scene) && (!best || s.savedAt > best.savedAt)) best = s;
    }
    return best && structuredClone(best);
  }

  /** Rejects if the browser could not store it; it is still kept for the visit then. */
  async put(s: SavedScene, now = Date.now()): Promise<void> {
    const kept = { ...s, savedAt: now };
    const key = `${s.mode}/${s.scene}`;
    this.kept.set(key, kept);
    await this.db?.put(key, kept);
  }
}

function isKept(r: unknown): r is KeptScene {
  const s = r as Partial<KeptScene> | null;
  return s?.app === 'fieldwork' && s.version === 2 && typeof s.mode === 'string' && typeof s.scene === 'string' && typeof s.savedAt === 'number';
}

const TABLE = 'scenes';

/** IndexedDB stores typed arrays and NaN as they are. */
async function browserDb(): Promise<SceneDb> {
  const opening = indexedDB.open('fieldwork', 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(TABLE);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error ?? new Error('IndexedDB'));
  });
  // a later version of the app in another tab may need to change the database
  db.onversionchange = () => db.close();
  const tabs = new BroadcastChannel('fieldwork.scenes');
  return {
    all: () =>
      new Promise((resolve, reject) => {
        const r = db.transaction(TABLE).objectStore(TABLE).getAll();
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error ?? new Error('IndexedDB'));
      }),
    onOther: (heard) => {
      tabs.onmessage = (e) => heard(e.data);
    },
    put: (key, s) =>
      new Promise((resolve, reject) => {
        tabs.postMessage(s); // before the write: this tab may be closing
        const t = db.transaction(TABLE, 'readwrite');
        t.objectStore(TABLE).put(s, key);
        t.oncomplete = () => resolve();
        t.onabort = () => reject(t.error ?? new Error('IndexedDB'));
        t.commit(); // otherwise it waits for an event in this page, and the browser drops it if the page is gone by then
      }),
  };
}
