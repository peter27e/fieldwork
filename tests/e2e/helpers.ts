import type { Page } from '@playwright/test';

export interface FW {
  memory(): { geometries: number; textures: number; programs: number; buffers: number };
  /** Destroys the GPU device, as a driver reset would. */
  loseDevice(): void;
  state(): string;
  mode(): string | null;
  modes(): { id: string; built: boolean }[];
  enter(id: string): void;
  home(): void;
  preset(id: string): void;
  challenge(id: string | null): void;
  challengeStatus(): { active: string | null; passed: string[]; progress: string } | null;
  serialize(): unknown;
  /** The setup with camera and running state. */
  capture(): Promise<unknown>;
  deserialize(s: unknown): void;
  diagnostics(): { id: string; label: string; value: string; drift?: number; limit?: number }[];
  ui: { info(b?: boolean): void; formula(b?: boolean): void; collapse(b: boolean): void };
  clock: { paused: { value: boolean }; speedIndex: { value: number }; reverse: { value: boolean }; singleStep(): void };
  /** No queued steps and no unfinished work in the mode (field worker, throttled overlays, GPU steps). */
  settled(): boolean;
  /** The film that opens Strings. `seek` holds it at a moment (s). */
  intro: { playing(): boolean; play(): void; seek(seconds: number): void; end(): void };
  quality(p: 'auto' | 'low' | 'medium' | 'high' | 'ultra'): void;
  /** Camera at `position` looking at `target` (world units), closer than orbiting allows. */
  camera(position: [number, number, number], target: [number, number, number]): void;
}

/** Collects console errors, graphics warnings (three.js, WebGPU validation) and uncaught exceptions. */
export function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error') problems.push(`console.error: ${t}`);
    else if (m.type() === 'warning' && /webgpu|wgsl|shader|pipeline|GPU|THREE|TSL/i.test(t)) problems.push(`warning: ${t}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

/** Open the app as someone who has closed the guides, so they cover nothing; `newUser` leaves them on. The intro of Strings has been seen, too, unless `intro` asks for it. */
export async function open(page: Page, hash = '', { newUser = false, intro = false } = {}): Promise<void> {
  if (!intro) await page.addInitScript(() => localStorage.setItem('fieldwork.intro.seen', '["strings"]'));
  if (!newUser) await page.addInitScript(() => localStorage.setItem('fieldwork.guide.seen', '["vectors","matrices","quantum","relativity","tensors","strings"]'));
  await page.goto(`/${hash}`);
  await page.waitForFunction(() => !!(window as unknown as { __fieldwork?: unknown }).__fieldwork);
}

export async function waitState(page: Page, state: string, timeout = 15_000): Promise<void> {
  await page.waitForFunction((s) => (window as unknown as { __fieldwork?: FW }).__fieldwork?.state() === s, state, { timeout }); // no app yet during a reload
}

export async function fw<T>(page: Page, fn: (f: FW) => T): Promise<T> {
  return page.evaluate(`(${fn.toString()})(window.__fieldwork)`) as Promise<T>;
}

export async function enterMode(page: Page, id: string): Promise<void> {
  await page.evaluate((m) => (window as unknown as { __fieldwork: FW }).__fieldwork.enter(m), id);
  await waitState(page, 'mode');
}

export const enterVectors = (page: Page): Promise<void> => enterMode(page, 'vectors');

/** Take `n` exact simulation steps (pauses the clock), in batches so that no frame has to take them all. */
export async function stepBy(page: Page, n: number, batch = 400): Promise<void> {
  for (let done = 0; done < n; done += batch) {
    await page.evaluate((k) => {
      const c = (window as unknown as { __fieldwork: FW }).__fieldwork.clock;
      c.paused.value = true;
      for (let i = 0; i < k; i++) c.singleStep();
      return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }, Math.min(batch, n - done));
  }
}

/** Encode a state with the app's own share-link encoder (loaded through the dev server). */
export async function encoded(page: Page, state: unknown): Promise<string> {
  return (await page.evaluate(`(async () => {
    const { encodeState } = await import('/src/app/router.ts');
    return encodeState(${JSON.stringify(state)});
  })()`)) as string;
}
