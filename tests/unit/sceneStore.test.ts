import { describe, expect, it } from 'vitest';
import { SceneStore, type KeptScene, type SceneDb } from '../../src/app/sceneStore';
import type { SavedScene } from '../../src/app/sceneFile';

const scene = (id: string, state: unknown): SavedScene => ({ app: 'fieldwork', version: 2, mode: 'quantum', scene: id, state });

function memoryDb(rows: unknown[] = []): SceneDb & { rows: Map<string, unknown> } {
  const map = new Map(rows.map((r, i) => [String(i), r] as const)) as Map<string, unknown>;
  return { rows: map, all: () => Promise.resolve([...map.values()] as KeptScene[]), put: (k, s) => (map.set(k, structuredClone(s)), Promise.resolve()) };
}

describe('kept scenes', () => {
  it('one per scene of a mode; the mode opens with the latest', async () => {
    const db = memoryDb();
    const store = await SceneStore.open(() => Promise.resolve(db));
    expect(store.last('quantum')).toBeNull();
    await store.put(scene('waves', { w: new Float32Array([1, 2]) }), 100);
    await store.put(scene('spin', 1), 200);
    await store.put(scene('spin', 2), 300);
    expect(store.last('quantum')!.state).toBe(2);
    expect(store.last('quantum', 'waves')!.state).toEqual({ w: new Float32Array([1, 2]) });
    expect(store.last('quantum', 'atoms')).toBeNull();
    expect(store.last('vectors')).toBeNull();
    expect(db.rows.size).toBe(2);
    const later = await SceneStore.open(() => Promise.resolve(db));
    expect(later.last('quantum')!.scene).toBe('spin');
  });

  it('hands out copies: a running sim cannot change what is kept', async () => {
    const store = await SceneStore.open(() => Promise.resolve(memoryDb()));
    await store.put(scene('waves', { list: [1] }), 1);
    (store.last('quantum')!.state as { list: number[] }).list.push(2);
    expect(store.last('quantum')!.state).toEqual({ list: [1] });
  });

  it('works for the visit without a database, or with one that never answers', async () => {
    for (const db of [() => Promise.reject(new Error('blocked')), () => new Promise<SceneDb>(() => undefined)]) {
      const store = await SceneStore.open(db, 20);
      await store.put(scene('waves', 7), 1);
      expect(store.last('quantum')!.state).toBe(7);
    }
  });

  it('a full disk is reported, and the scene is still there for the visit', async () => {
    const db: SceneDb = { all: () => Promise.resolve([]), put: () => Promise.reject(new Error('QuotaExceededError')) };
    const store = await SceneStore.open(() => Promise.resolve(db));
    await expect(store.put(scene('waves', 7), 1)).rejects.toThrow('Quota');
    expect(store.last('quantum')!.state).toBe(7);
  });

  it('hears of a scene kept in another tab, and opens the mode with it from then on', async () => {
    let tell: (s: unknown) => void = () => undefined;
    const store = await SceneStore.open(() => Promise.resolve({ ...memoryDb(), onOther: (heard) => (tell = heard) }));
    const heard: string[] = [];
    store.onOther = (s) => heard.push(`${s.mode}/${s.scene}`);
    await store.put(scene('waves', 'mine'), 1);
    expect(heard).toEqual([]);
    tell({ ...scene('waves', 'from the other tab'), savedAt: 2 });
    tell('nonsense');
    expect(heard).toEqual(['quantum/waves']);
    expect(store.last('quantum')!.state).toBe('from the other tab');
  });

  it('skips records it does not know', async () => {
    const store = await SceneStore.open(() => Promise.resolve(memoryDb([null, 5, { ...scene('waves', 1), version: 9, savedAt: 1 }, { ...scene('spin', 2), savedAt: 1 }])));
    expect(store.last('quantum', 'waves')).toBeNull();
    expect(store.last('quantum', 'spin')!.state).toBe(2);
  });
});
