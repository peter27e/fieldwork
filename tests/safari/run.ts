/**
 * Plays every preset of every scene in Safari's engine: `npm run test:safari` (only on a Mac, needs `swiftc`). At normal speed, with wild mouse and keys,
 * and 16 times as fast; before that the film that opens a mode. A page that hangs cannot say so, so each mode gets a window of its own (`window.swift`) with a watchdog.
 *
 * `FW_PORT` takes a server that runs already. `FW_WINDOWS=1` opens one window at a time, on ultra, and then also gives the times per frame. `FW_SEED` gives other mouse and keys.
 * `FW_ONLY=strings,quantum` plays only these modes.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import type { FW } from '../e2e/helpers';

interface Row { scene: string; preset: string; ms: number; longest: number }
interface Pump {
  /** To the terminal. */
  say(s: string): void;
  /** Real time in ms; the page's own clock is made up. */
  now(): number;
  /** Until n more frames are finished. */
  wait(n: number): Promise<void>;
  /** The same, with the time per frame and the longest work of the page in one of them, in ms. */
  time(n: number): Promise<{ ms: number; longest: number }>;
  /** How much later each frame is for the page, in 1/60 s. */
  pace: number;
}

// ---------------------------------------------------------------- in the page (sent there as text, so nothing from outside may be used)

/** Before the page's own scripts. A window in the background gets no frames, so here one follows the other as fast as they get finished, each 1/60 s later for the page. */
function pump(): void {
  const now = performance.now.bind(performance);
  const say = (s: string): void => (window as unknown as { webkit: { messageHandlers: { log: { postMessage(s: string): void } } } }).webkit.messageHandlers.log.postMessage(s);
  const waiting = new Map<number, FrameRequestCallback>();
  const next = new MessageChannel();
  const finished: number[] = [];
  let [clock, id, under, longest] = [now(), 0, 0, 0];
  let asked = false;
  let told = 0;
  let device: GPUDevice | null = null;
  const request = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...a) { return (device = await request.apply(this, a)); };
  performance.now = () => clock;
  const ask = (): void => {
    if (asked || !waiting.size || under > 1) return;
    asked = true;
    next.port2.postMessage(0);
  };
  window.requestAnimationFrame = (f) => { waiting.set(++id, f); ask(); return id; };
  window.cancelAnimationFrame = (i) => void waiting.delete(i);
  next.port1.onmessage = () => {
    asked = false;
    const list = [...waiting.values()];
    waiting.clear();
    clock += (1000 / 60) * all.pace;
    const from = now();
    for (const f of list) f(clock);
    const to = now();
    longest = Math.max(longest, to - from);
    if (to - told > 250) {
      told = to;
      say('ALIVE');
    }
    under++;
    const done = (): void => { under--; finished.push(now()); ask(); };
    if (device) void device.queue.onSubmittedWorkDone().then(done, done);
    else setTimeout(done, 0);
    ask();
  };
  const wait = async (n: number): Promise<void> => {
    const to = finished.length + n;
    // no timer: they are slowed down in the background
    while (finished.length < to) await new Promise<void>((go) => { const c = new MessageChannel(); c.port1.onmessage = () => go(); c.port2.postMessage(0); });
  };
  const time = async (n: number): Promise<{ ms: number; longest: number }> => {
    longest = 0;
    const from = now();
    await wait(n);
    return { ms: (now() - from) / n, longest };
  };
  const all: Pump = ((window as unknown as { __pump: Pump }).__pump = { say, now, wait, time, pace: 1 });
  window.addEventListener('error', (e) => say(`PROBLEM error in the page: ${e.message}`));
  window.addEventListener('unhandledrejection', (e) => say(`PROBLEM error in the page: ${(e.reason as Error)?.message ?? e.reason}`));
}

/** Plays every `of`-th preset, beginning with number `part`; the first part also shows the film. */
async function play(seed: number, part: number, of: number, quality: 'high' | 'ultra'): Promise<void> {
  const pump = (window as unknown as { __pump: Pump }).__pump;
  const { say, now, wait, time } = pump;
  const app = (): FW | undefined => (window as unknown as { __fieldwork?: FW }).__fieldwork;
  while (!app()) await new Promise((go) => setTimeout(go, 50));
  const f = app()!;
  const row = (scene: string, preset: string, ...parts: { ms: number; longest: number }[]): void =>
    say(`ROW ${JSON.stringify({ scene, preset, ms: parts.reduce((sum, p) => sum + p.ms, 0) / parts.length, longest: Math.max(...parts.map((p) => p.longest)) })}`);
  if (!location.hash) {
    f.quality(quality);
    await wait(20);
    row('main menu', 'six portals', await time(300));
    return say('END');
  }
  const from = now();
  while (f.state() !== 'mode') {
    if (now() - from > 20_000) throw new Error(`the scene did not open, state ${f.state()}`);
    await wait(5);
  }
  f.quality(quality);
  if (part) f.intro.end();
  else {
    f.intro.play();
    const film = [];
    pump.pace = 4;
    while (f.intro.playing()) film.push(await time(15));
    pump.pace = 1;
    if (film.length) row('intro', 'film', ...film);
  }

  const random = (): number => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31;
  // made-up pointers cannot be captured
  Element.prototype.setPointerCapture = Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.hasPointerCapture = () => true;
  const canvas = document.querySelector('canvas')!;
  const pointer = (type: string, x: number, y: number, buttons: number): boolean =>
    canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: type === 'pointermove' ? -1 : 0, buttons, clientX: x, clientY: y }));
  const press = async (key: string): Promise<void> => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await wait(3);
    window.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }));
  };
  /** Keys that scenes use, and those of the clock; none that leaves the scene or opens something over it. */
  const KEYS = 'wasdqefxtcnjkouyvzr123 ,.b';
  const wild = async (): Promise<void> => {
    if (random() < 0.45) return press(KEYS[Math.floor(random() * KEYS.length)]!);
    let [x, y] = [420 + 560 * random(), 130 + 520 * random()];
    pointer('pointermove', x, y, 0);
    pointer('pointerdown', x, y, 1);
    for (let i = 0; i < 5; i++) {
      [x, y] = [x + 120 * (random() - 0.5), y + 120 * (random() - 0.5)];
      pointer('pointermove', x, y, 1);
      await wait(1);
    }
    pointer('pointerup', x, y, 0);
  };
  const go = (speed: number): void => {
    f.clock.paused.value = false;
    f.clock.speedIndex.value = speed;
  };

  const tabs = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.scene-tabs button')];
  const list = async (): Promise<HTMLButtonElement[]> => {
    [...document.querySelectorAll('button')].find((b) => b.textContent!.trim() === 'Presets')!.click();
    await wait(1);
    return [...document.querySelectorAll<HTMLButtonElement>('button.list-item')];
  };
  let number = 0;
  for (let s = 0; s < tabs().length; s++) {
    if (s) tabs()[s]!.click();
    await wait(20);
    const scene = tabs()[s]!.textContent!;
    const count = (await list()).length;
    if (!count) say(`PROBLEM ${scene}: no presets`);
    for (let i = 0; i < count; i++) {
      if (number++ % of !== part) continue;
      const button = (await list())[i]!;
      const preset = button.querySelector('.t')!.textContent!;
      say(`AT ${scene}, ${preset}`);
      button.click();
      await wait(5);
      go(4);
      const slow = await time(40);
      for (let k = 0; k < 10; k++) await wild();
      if (f.state() !== 'mode' || document.querySelector('.scene-tabs .on')?.textContent !== scene) throw new Error('mouse or keys led out of the scene');
      go(8);
      row(scene, preset, slow, await time(110));
      if (document.querySelector('.gpu-lost')) throw new Error('the graphics were reset');
    }
  }
  say('END');
}

// ---------------------------------------------------------------- in Node

const PORT = Number(process.env.FW_PORT ?? 5199);
const WINDOWS = Number(process.env.FW_WINDOWS ?? 3);
const SEED = Number(process.env.FW_SEED ?? 7);
const BASE = `http://localhost:${PORT}`;
const OUT = 'test-results/safari';
const HOST = 'node_modules/.cache/fieldwork-safari/window';
const LIMIT = 240; // s for one mode

function give(up: string): never {
  console.error(up);
  process.exit(1);
}

const answers = async (): Promise<boolean> => fetch(BASE).then((r) => r.ok, () => false);

/** The server that runs already, or one of our own; what is returned stops it. */
async function serve(): Promise<() => void> {
  if (await answers()) return () => undefined;
  const vite = spawn('node_modules/.bin/vite', ['--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let said = '';
  vite.stderr.on('data', (d) => (said += d));
  process.on('exit', () => vite.kill());
  for (let i = 0; i < 100; i++) {
    if (await answers()) return () => void vite.kill();
    if (vite.exitCode !== null) give(`The server did not start. If one runs already, name its port: FW_PORT=5173 npm run test:safari\n${said}`);
    await new Promise((go) => setTimeout(go, 200));
  }
  return give('The server does not answer.');
}

function build(): void {
  if (process.platform !== 'darwin') give('Safari\'s engine is only on a Mac.');
  const source = 'tests/safari/window.swift';
  if (existsSync(HOST) && statSync(HOST).mtimeMs > statSync(source).mtimeMs) return;
  mkdirSync(HOST.slice(0, HOST.lastIndexOf('/')), { recursive: true });
  try {
    execFileSync('swiftc', ['-O', source, '-o', HOST], { stdio: 'inherit' });
  } catch {
    give('`swiftc` is needed: xcode-select --install');
  }
}

const running = new Set<ChildProcess>();
process.on('exit', () => { for (const p of running) p.kill(); });
process.on('SIGINT', () => process.exit(1));

/** How many windows share the presets of a mode. */
const PARTS = 2;

function open(name: string, part: number): Promise<{ rows: Row[]; problems: string[] }> {
  const rows: Row[] = [];
  const problems: string[] = [];
  const from = Date.now();
  let at = '';
  const url = name === 'home' ? `${BASE}/` : `${BASE}/#/${name}`;
  const p = spawn(HOST, [url, `${OUT}/pump.js`, `${OUT}/play${part}.js`, String(LIMIT), `${OUT}/${name}${part}-hangs.txt`], { stdio: ['ignore', 'pipe', 'inherit'] });
  running.add(p);
  const lines = createInterface({ input: p.stdout });
  lines.on('line', (s) => {
    if (s.startsWith('ROW ')) rows.push(JSON.parse(s.slice(4)) as Row);
    else if (s.startsWith('AT ')) at = s.slice(3);
    else problems.push(`${name}${at && ` (${at})`}: ${s.replace(/^PROBLEM /, '')}`);
  });
  return new Promise((done) => {
    p.on('close', (code) => {
      running.delete(p);
      if (code !== 0 && !problems.length) problems.push(`${name}${at && ` (${at})`}: the window ended with ${code}`);
      console.log(`${problems.length ? '✘' : '✓'} ${name}: ${rows.length} played in ${((Date.now() - from) / 1000).toFixed(0)} s`);
      done({ rows, problems });
    });
  });
}

build();
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/pump.js`, `(${pump.toString()})();`);
for (let part = 0; part < PARTS; part++) writeFileSync(`${OUT}/play${part}.js`, `await (${play.toString()})(${SEED}, ${part}, ${PARTS}, '${WINDOWS === 1 ? 'ultra' : 'high'}');`);
const modes = [...readFileSync('src/modes/registry.ts', 'utf8').matchAll(/\{ id: '(\w+)'.*built: true/g)].map((m) => m[1]!);
const only = process.env.FW_ONLY?.split(',');
// those with the most scenes stand last in the registry; they go first, so that none is left over at the end
const queue = [...modes.reverse().flatMap((name) => Array.from({ length: PARTS }, (_, part) => ({ name, part }))), { name: 'home', part: 0 }].filter((x) => !only || only.includes(x.name));
if (!queue.length) give('No such mode.');
const stop = await serve();
const from = Date.now();
const results: { name: string; rows: Row[]; problems: string[] }[] = [];
await Promise.all(Array.from({ length: WINDOWS }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) results.push({ name: next.name, ...(await open(next.name, next.part)) });
}));
stop();

// windows side by side slow each other down, above all while they start
const alone = WINDOWS === 1;
console.log(alone ? '\nms per frame, longest work of the page in one frame' : '');
for (const name of new Set(results.map((r) => r.name).sort())) {
  const rows = results.filter((r) => r.name === name).flatMap((r) => r.rows);
  for (const scene of new Set(rows.map((r) => r.scene))) {
    const all = rows.filter((r) => r.scene === scene);
    const worst = all.reduce((a, b) => (b.longest > a.longest ? b : a));
    const mean = all.reduce((sum, r) => sum + r.ms, 0) / all.length;
    console.log(`${name}, ${scene}: ${all.length} played${alone ? `, ${mean.toFixed(1)} ms, ${worst.longest.toFixed(0)} ms in "${worst.preset}"` : ''}`);
  }
}
const problems = results.flatMap((r) => r.problems);
const played = results.reduce((sum, r) => sum + r.rows.length, 0);
console.log(`\n${played} played in ${((Date.now() - from) / 1000).toFixed(0)} s, ${problems.length ? `${problems.length} problems:\n${problems.join('\n')}\nA sample of a page that hangs is in ${OUT}/.` : 'none hangs, no errors.'}`);
process.exit(problems.length ? 1 : 0);
