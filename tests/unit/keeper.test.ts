import { describe, expect, it } from 'vitest';
import { Keeper } from '../../src/app/keeper';
import type { SavedScene } from '../../src/app/sceneFile';

const scene = (state: unknown, mode: SavedScene['mode'] = 'vectors'): SavedScene => ({ app: 'fieldwork', version: 2, mode, scene: 'sandbox', state });
const settle = (): Promise<void> => new Promise((r) => setTimeout(r));

function setup() {
  const put: unknown[] = [];
  let n = 0;
  const keeper = new Keeper(() => Promise.resolve(scene(++n)), (s) => (put.push(s.state), Promise.resolve()));
  return { keeper, put };
}

describe('when the open scene is kept', () => {
  it('one second after an edit, however many edits follow', async () => {
    const { keeper, put } = setup();
    keeper.start(true);
    for (let t = 0; t < 1000; t += 100) {
      keeper.edited(t);
      keeper.tick(t);
    }
    await settle();
    expect(put).toEqual([]);
    keeper.tick(1000);
    keeper.tick(1016);
    await settle();
    expect(put).toEqual([1]);
  });

  it('about every ten seconds while it runs, and not while nothing happens', async () => {
    const { keeper, put } = setup();
    keeper.start(true);
    for (let t = 0; t <= 40_000; t += 100) {
      keeper.ran(t);
      keeper.tick(t);
      await settle();
    }
    expect(put).toHaveLength(3); // at the first reading after 10 s, 21 s and 32 s
    keeper.start(true);
    for (let t = 50_000; t < 100_000; t += 1000) keeper.tick(t);
    await settle();
    expect(put).toHaveLength(3);
  });

  it('a closing page writes the latest reading at once: the GPU may not answer any more', async () => {
    const put: unknown[] = [];
    let n = 0;
    const keeper = new Keeper(() => (++n <= 3 ? Promise.resolve(scene(n)) : new Promise(() => undefined)), (s) => (put.push(s.state), Promise.resolve()));
    keeper.start(true);
    for (let t = 0; t <= 3400; t += 100) {
      keeper.ran(t);
      keeper.tick(t);
      await settle();
    }
    expect(put, 'read three times, not written yet').toEqual([]);
    void keeper.keep(); // never answered
    keeper.flush();
    expect(put, 'during the call').toEqual([3]);
    keeper.flush();
    expect(put, 'once').toEqual([3]);
  });

  it('a reading from before another scene was opened is not written over it', async () => {
    const { keeper, put } = setup();
    keeper.start(true);
    keeper.ran(0);
    keeper.tick(1000);
    await settle();
    keeper.start(false); // a link: what was open before has been kept already
    keeper.flush();
    expect(put).toEqual([]);
  });

  it('a scene that is not the user\'s own only once it is changed', async () => {
    const { keeper, put } = setup();
    keeper.start(false);
    keeper.ran(0);
    keeper.tick(60_000);
    await keeper.keep();
    expect(put).toEqual([]);
    keeper.edited(60_000);
    keeper.tick(61_000);
    await settle();
    expect(put).toEqual([1]);
  });

  it('an older capture that arrives late does not replace a newer one of the same scene', async () => {
    const waiting: ((s: SavedScene) => void)[] = [];
    const put: unknown[] = [];
    const keeper = new Keeper(() => new Promise((r) => waiting.push(r)), (s) => (put.push([s.mode, s.state]), Promise.resolve()));
    keeper.start(true);
    void keeper.keep();
    void keeper.keep();
    void keeper.keep();
    waiting[1]!(scene('new'));
    await settle();
    waiting[0]!(scene('old'));
    waiting[2]!(scene('other mode', 'matrices'));
    await settle();
    expect(put).toEqual([['vectors', 'new'], ['matrices', 'other mode']]);
  });

  it('a capture that fails is quiet, and the next change tries again', async () => {
    let fail = true;
    const put: unknown[] = [];
    const keeper = new Keeper(() => (fail ? Promise.reject(new Error('GPU gone')) : Promise.resolve(scene(1))), (s) => (put.push(s.state), Promise.resolve()));
    keeper.start(true);
    await keeper.keep();
    fail = false;
    keeper.edited(0);
    keeper.tick(1000);
    await settle();
    expect(put).toEqual([1]);
  });
});
