import type { Page } from '@playwright/test';

export interface FW {
  memory(): { geometries: number; textures: number; programs: number };
  state(): string;
  mode(): string | null;
  enter(id: string): void;
  home(): void;
  preset(id: string): void;
  challenge(id: string | null): void;
  challengeStatus(): { active: string | null; passed: string[]; progress: string } | null;
  serialize(): unknown;
  deserialize(s: unknown): void;
  diagnostics(): { id: string; label: string; value: string; drift?: number; limit?: number }[];
  ui: { info(b?: boolean): void; formula(b?: boolean): void; collapse(b: boolean): void };
  clock: { paused: { value: boolean }; speedIndex: { value: number }; reverse: { value: boolean }; singleStep(): void };
  /** No queued steps and no unfinished work in the mode (field worker, throttled overlays, GPU steps). */
  settled(): boolean;
  quality(p: 'auto' | 'low' | 'medium' | 'high' | 'ultra'): void;
  /** Camera at `position` looking at `target` (world units), closer than orbiting allows. */
  camera(position: [number, number, number], target: [number, number, number]): void;
}

/**
 * Headless Chromium composites the WebGL canvas in software and logs this ANGLE performance note
 * even for a blank page that only clears a WebGL2 canvas every frame (checked 2026-12-17 with a
 * standalone page, SwiftShader/ANGLE). It says nothing about FIELDWORK, so exactly this message is
 * ignored; every other WebGL warning still fails the test.
 */
const HEADLESS_COMPOSITOR_NOTE = 'GPU stall due to ReadPixels';

/** Collects console errors, WebGL warnings and uncaught exceptions. */
export function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => {
    const t = m.text();
    if (t.includes(HEADLESS_COMPOSITOR_NOTE)) return;
    if (m.type() === 'error') problems.push(`console.error: ${t}`);
    else if (m.type() === 'warning' && /webgl|gl_|shader|THREE/i.test(t)) problems.push(`warning: ${t}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

/** Open the app as someone who has closed the guides, so they cover nothing; `newUser` leaves them on. */
export async function open(page: Page, hash = '', { newUser = false } = {}): Promise<void> {
  if (!newUser) await page.addInitScript(() => localStorage.setItem('fieldwork.guide.seen', '["vectors","matrices"]'));
  await page.goto(`/${hash}`);
  await page.waitForFunction(() => !!(window as unknown as { __fieldwork?: unknown }).__fieldwork);
}

export async function waitState(page: Page, state: string, timeout = 15_000): Promise<void> {
  await page.waitForFunction((s) => (window as unknown as { __fieldwork: FW }).__fieldwork.state() === s, state, { timeout });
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
