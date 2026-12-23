import { expect, test, type Page } from '@playwright/test';
import { COURSE_ORDER } from '../../src/modes/relativity/sim/flightModel';
import { HOLE_ORDER } from '../../src/modes/relativity/sim/holeModel';
import { GM_ONE, KMS, MASSES_CHALLENGES, MASSES_ORDER, SLOW_C_KMS } from '../../src/modes/relativity/sim/massesModel';
import { einsteinAngle } from '../../src/physics/relativity/weakField';
import { fw, open, stepBy, waitState, watchConsole, type FW } from './helpers';
import { decodePng, type Shot } from './pixels';

/** The three scenes of Relativity in the real app: presets, keys and mouse, saves, and two pictures against exact formulas. */
test.describe.configure({ mode: 'parallel' });

type Win = { __fieldwork: FW };
const call = (page: Page, fn: 'preset' | 'challenge', id: string): Promise<void> =>
  page.evaluate(([f, x]) => (window as unknown as { __fieldwork: Record<string, (i: string) => void> }).__fieldwork[f!]!(x!), [fn, id]);
const values = (page: Page): Promise<Record<string, string>> => fw(page, (f) => Object.fromEntries(f.diagnostics().map((d) => [d.id, d.value])));
const setup = <T>(page: Page): Promise<T> => fw(page, (f) => f.serialize()) as Promise<T>;
const toast = (page: Page, text: string | RegExp): Promise<void> => expect(page.locator('.toast', { hasText: text }).first()).toBeVisible();
const frames = (page: Page): Promise<unknown> => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const past = (page: Page): Promise<string[]> => fw(page, (f) => f.diagnostics().filter((d) => d.drift !== undefined && !(Math.abs(d.drift) <= d.limit!)).map((d) => `${d.id} ${d.drift} of ${d.limit}`));

async function enter(page: Page, scene: 'flight' | 'hole' | 'masses', quality: 'low' | 'high' = 'low'): Promise<string[]> {
  const problems = watchConsole(page);
  await open(page, `#/relativity/${scene}`);
  await waitState(page, 'mode');
  await fw(page, quality === 'low' ? (f) => f.quality('low') : (f) => f.quality('high'));
  await fw(page, (f) => (f.clock.paused.value = true));
  return problems;
}

async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 4 });
  await frames(page);
  await page.mouse.up();
}

for (const [scene, presets] of [['flight', COURSE_ORDER], ['hole', HOLE_ORDER], ['masses', MASSES_ORDER]] as const) {
  test(`${scene}: every preset runs 1500 steps without a drift past its limit`, async ({ page }) => {
    const problems = await enter(page, scene);
    for (const id of presets) {
      await call(page, 'preset', id);
      for (let k = 0; k < 3; k++) {
        await stepBy(page, 500, 250);
        expect(await past(page), `${id}, step ${500 * (k + 1)}`).toEqual([]);
      }
    }
    expect(problems).toEqual([]);
  });

  test(`${scene}: a reload brings back the same moment, and it runs on`, async ({ page }) => {
    const problems = await enter(page, scene);
    await call(page, 'preset', presets[presets.length - 1]!);
    await stepBy(page, 700);
    const clock = (): Promise<string | null> => page.locator('.timebar .clock').textContent();
    await page.waitForTimeout(1300); // an edit is kept after one second
    const want = { values: await values(page), clock: await clock(), setup: await setup(page) };
    await page.reload();
    await waitState(page, 'mode');
    await expect.poll(clock).toBe(want.clock);
    expect(await values(page)).toEqual(want.values);
    expect(await setup(page)).toEqual(want.setup);
    await stepBy(page, 200);
    await expect.poll(clock).not.toBe(want.clock);
    expect(await past(page)).toEqual([]);
    expect(problems).toEqual([]);
  });
}

test('flight: W pushes while it is held, C flies up to 0.95 c, X brakes to rest', async ({ page }) => {
  const problems = await enter(page, 'flight');
  await call(page, 'preset', 'twins');
  const speed = async (): Promise<number> => Number.parseFloat((await values(page)).speed!.replace(/[^\d.]/g, ''));
  expect(await speed()).toBe(0);
  await fw(page, (f) => (f.clock.paused.value = false));
  await page.keyboard.down('w');
  await expect.poll(speed).toBeGreaterThan(5);
  await page.keyboard.up('w');
  await frames(page);
  await fw(page, (f) => (f.clock.paused.value = true));
  await frames(page);
  const coasting = await speed();
  await stepBy(page, 200);
  expect(await speed(), 'without a push the speed stays').toBe(coasting);

  await call(page, 'preset', 'warp');
  await page.keyboard.press('c');
  await stepBy(page, 3000);
  // γ at 0.95 c, shown with four digits
  expect(Number.parseFloat((await values(page)).gamma!)).toBeCloseTo(1 / Math.sqrt(1 - 0.95 ** 2), 2);
  await page.keyboard.press('x');
  await stepBy(page, 4000);
  expect(await speed()).toBe(0);
  expect(problems).toEqual([]);
});

test('hole: a fall crosses the horizon and ends at the centre; from inside nothing can be held', async ({ page }) => {
  const problems = await enter(page, 'hole');
  await page.keyboard.press('f');
  let r = Infinity;
  const distance = async (): Promise<number> => Number.parseFloat((await values(page)).place!);
  for (let k = 0; k < 60 && r > 2; k++) {
    await stepBy(page, 100, 100);
    r = await distance();
  }
  await toast(page, 'You have crossed the horizon');
  expect((await values(page)).hold).toBe('none is enough');
  await page.keyboard.press('x');
  await toast(page, /inside|horizon/i);
  expect(await distance()).toBeLessThan(2);
  await stepBy(page, 1500);
  await toast(page, 'The theory ends here');
  await page.keyboard.press('r');
  expect(await distance()).toBeGreaterThan(20);
  expect(problems).toEqual([]);
});

interface Thing { kind: string; r: number; phi: number; speed: number }

test('hole: throwing a clock on the map with the mouse, moving its start, undo, delete', async ({ page }) => {
  const problems = await enter(page, 'hole');
  const items = async (): Promise<Thing[]> => (await setup<{ items: Thing[] }>(page)).items;
  expect(await items()).toEqual([]);
  await page.keyboard.press('t'); // opens the map
  await toast(page, 'Things are put on the map');
  await drag(page, [520, 600], [600, 520]);
  const [thrown] = await items();
  expect(thrown).toMatchObject({ kind: 'body' });
  expect(thrown!.speed).toBeGreaterThan(0.1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(items).toEqual([]);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(items).toEqual([thrown]);
  await page.keyboard.press('Escape');
  await drag(page, [520, 600], [480, 640]); // the start itself
  const [moved] = await items();
  expect(moved!.r).toBeGreaterThan(thrown!.r);
  expect(moved!.speed).toBe(thrown!.speed);
  await stepBy(page, 300);
  expect(Object.keys(await values(page))).toContain('turns');
  await page.keyboard.press('Delete');
  expect(await items()).toEqual([]);
  expect(problems).toEqual([]);
});

interface Mass { suns: number; kelvin: number; x: number[]; v: number[] }

test('masses: a planet starts on a circle, a star gets the speed of the drag, moving, undo, light rays', async ({ page }) => {
  const problems = await enter(page, 'masses');
  const bodies = async (): Promise<Mass[]> => (await setup<{ bodies: Mass[] }>(page)).bodies;
  await call(page, 'preset', 'clocks');
  const before = await bodies();
  await page.keyboard.press('p');
  await page.mouse.move(800, 620);
  await page.mouse.down();
  await page.mouse.up();
  const planet = (await bodies())[before.length]!;
  expect(planet.x[1]).toBe(0);
  // on a circle around one star in the middle: v ⊥ x and v² = GM/r; the planet already there adds 3·10⁻⁶ of the mass
  const r = Math.hypot(...planet.x);
  const v = Math.hypot(...planet.v);
  expect(Math.abs((v * v * r) / (before[0]!.suns * GM_ONE) - 1)).toBeLessThan(1e-3);
  expect(Math.abs(planet.x[0]! * planet.v[0]! + planet.x[2]! * planet.v[2]!) / (r * v)).toBeLessThan(1e-3);

  await page.keyboard.press('s');
  await drag(page, [560, 640], [660, 660]);
  const star = (await bodies())[before.length + 1]!;
  expect(star).toMatchObject({ suns: 1, kelvin: 5800 });
  expect(Math.hypot(...star.v) * KMS).toBeGreaterThan(5);
  await page.keyboard.press('Escape');
  await drag(page, [560, 640], [500, 600]);
  const moved = (await bodies())[before.length + 1]!;
  expect(moved.x).not.toEqual(star.x);
  expect(moved.v).toEqual(star.v);
  for (const want of [star, planet]) {
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await bodies()).at(-1)).toEqual(want);
  }
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(bodies).toEqual(before);
  await page.keyboard.press('l');
  expect((await setup<{ view: { rays: boolean } }>(page)).view.rays).toBe(true);
  await stepBy(page, 200);
  expect(await past(page)).toEqual([]);
  expect(problems).toEqual([]);
});

test('a link opens with the view of the preset it began with', async ({ page, context }) => {
  for (const [scene, preset, another] of [['masses', 'pair', 'ring'], ['hole', 'fall', 'look']] as const) {
    await enter(page, scene);
    await call(page, 'preset', preset);
    await frames(page);
    const look = (p: Page): Promise<string> => p.evaluate(async () => JSON.stringify(((await (window as unknown as Win).__fieldwork.capture()) as { camera: unknown }).camera));
    const want = await look(page);
    const state = await setup<object>(page);
    const other = await context.newPage();
    await enter(other, scene);
    await call(other, 'preset', another); // it may have opened with the scene of the first tab, if that was kept already
    await frames(other);
    expect(await look(other)).not.toBe(want);
    await other.evaluate((s) => (window as unknown as Win).__fieldwork.deserialize(s), state);
    await frames(other);
    expect(await look(other)).toBe(want);
    await other.close();
  }
});

test('hole: V in the middle of a drag lets go of it, and the map does not turn behind your eyes', async ({ page }) => {
  const problems = await enter(page, 'hole');
  await page.keyboard.press('t');
  await page.mouse.move(520, 600);
  await page.mouse.down();
  await page.mouse.move(600, 520, { steps: 3 });
  await page.keyboard.press('v');
  await page.mouse.up();
  expect((await setup<{ items: Thing[] }>(page)).items).toEqual([]);
  const map = (): Promise<string> => page.evaluate(async () => JSON.stringify(((await (window as unknown as Win).__fieldwork.capture()) as { camera: { orbit: unknown } }).camera.orbit));
  const before = await map();
  await drag(page, [900, 300], [700, 380]);
  await frames(page);
  expect(await map()).toBe(before);
  expect(problems).toEqual([]);
});

test('the shortcuts card lists the keys of the scene, and not what they take over', async ({ page }) => {
  await enter(page, 'masses');
  await page.keyboard.press('?');
  const card = page.locator('.shortcuts');
  await expect(card.locator('.sc', { has: page.getByText('L', { exact: true }) })).toHaveText(/^Light rays/);
  await expect(card).not.toContainText('Copy share link');
  await expect(card).toContainText('Formula panel');
  await page.screenshot({ path: 'shots/r-shortcuts.png' });
});

test('every orange number in the formulas can be grabbed, also under a root, and none of them breaks the formula', async ({ page }) => {
  const problems = await enter(page, 'flight');
  for (const scene of ['flight', 'hole', 'masses'] as const) {
    await page.evaluate((s) => (location.hash = `#/relativity/${s}`), scene);
    await expect.poll(() => page.locator('.scene-tabs .on').textContent()).toBe({ flight: 'Near light speed', hole: 'Black hole', masses: 'Many masses' }[scene]);
    const numbers = page.locator('.formula [data-param]');
    const n = await numbers.count();
    expect(n).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) {
      const before = await numbers.nth(i).textContent();
      const at = (await numbers.nth(i).boundingBox())!;
      await drag(page, [at.x + at.width / 2, at.y + at.height / 2], [at.x + at.width / 2 - 25, at.y + at.height / 2]);
      await expect(numbers.nth(i), `${scene}, number ${i}: ${before}`).not.toHaveText(before!);
      await expect(page.locator('.formula .katex-error')).toHaveCount(0);
    }
  }
  // the largest and smallest values: 10^(−6) degrees once broke the formula
  for (const key of ['End', 'Home']) {
    await page.locator('.tabs [data-tab=whatif]').click();
    await page.getByRole('slider', { name: 'Speed of light' }).focus();
    await page.keyboard.press(key);
    await frames(page);
    await page.waitForTimeout(150);
    await expect(page.locator('.formula .katex-error')).toHaveCount(0);
    expect(await page.locator('.formula .fbody').innerText()).not.toContain('\\');
  }
  expect(await fw(page, (f) => f.state()), 'Home on a slider does not leave the scene').toBe('mode');
  expect(problems).toEqual([]);
});

test('hole: the challenge of the circling light can be solved with the mouse alone, and the map does not give it away', async ({ page }) => {
  await enter(page, 'hole');
  await call(page, 'challenge', 'photonOrbit');
  await frames(page);
  const legend = page.locator('.legend');
  await expect(legend).not.toContainText('light can circle');
  await page.locator('.tabs [data-tab=controls]').click();
  const track = page.getByRole('slider', { name: 'Start: distance' });
  const box = (await track.boundingBox())!;
  const [min, max] = await track.evaluate((e) => [Number(e.getAttribute('aria-valuemin')), Number(e.getAttribute('aria-valuemax'))]);
  const x = box.x + (box.width * Math.log(3 / min!)) / Math.log(max! / min!);
  // a hand that is a few pixels off tries the ones beside it
  let best = 0;
  for (let k = -3; k <= 3 && best !== 3; k++) {
    await drag(page, [Math.round(x) + 12, box.y + box.height / 2], [Math.round(x) + k, box.y + box.height / 2]);
    best = (await setup<{ items: Thing[] }>(page)).items[0]!.r;
  }
  expect(best).toBe(3);
  await stepBy(page, 7000, 1000);
  await toast(page, 'Challenge passed');
  await expect(legend).toContainText('light can circle');
});

test('messages: the same one is not stacked, and no more than three are up', async ({ page }) => {
  await enter(page, 'flight');
  for (let i = 0; i < 5; i++) await page.keyboard.press('v');
  await expect(page.locator('.toast')).toHaveCount(1);
  await expect(page.locator('.toast')).toHaveText(/^Measured/);
  await call(page, 'preset', 'flashes');
  for (let i = 0; i < 4; i++) await page.keyboard.press('b');
  await page.keyboard.press('v');
  expect(await page.locator('.toast').count()).toBeLessThanOrEqual(3);
});

/** Mean brightness (0 … 255) on a circle of `radius` pixels around the middle of the window, over the arcs that no panel covers. */
function onCircle(s: Shot, radius: number, part: (x: number, y: number) => boolean): number {
  let sum = 0;
  let n = 0;
  const steps = Math.ceil(4 * Math.PI * radius);
  for (let k = 0; k < steps; k++) {
    const a = (2 * Math.PI * k) / steps;
    const x = Math.round(s.width / 2 + radius * Math.cos(a) - 0.5);
    const y = Math.round(s.height / 2 + radius * Math.sin(a) - 0.5);
    if (!part(x, y)) continue;
    const at = (y * s.width + x) * s.channels;
    sum += (s.px[at]! + s.px[at + 1]! + s.px[at + 2]!) / 3;
    n++;
  }
  return sum / n;
}
const bare = async (page: Page): Promise<Shot> => {
  await page.evaluate(() => {
    (window as unknown as Win).__fieldwork.ui.collapse(true);
    for (const e of document.querySelectorAll<HTMLElement>('#ui, #scene-overlay, .guide')) e.style.visibility = 'hidden';
  });
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(300);
  await frames(page);
  return decodePng(await page.screenshot());
};

test('hole: the shadow in the picture has the size of the exact formula', async ({ page }) => {
  const problems = await enter(page, 'hole');
  const state = await setup<Record<string, unknown> & { view: object }>(page);
  await page.evaluate((s) => (window as unknown as Win).__fieldwork.deserialize(s), { ...state, disk: false });
  const r = Number.parseFloat((await values(page)).place!);
  const s = await bare(page);
  // an eye held at r sees the edge of the shadow at sin α = 3√3·√(1 − 2/r)/r; the camera has a field of 50° over the height
  const alpha = Math.asin((3 * Math.sqrt(3) * Math.sqrt(1 - 2 / r)) / r);
  const edge = (Math.tan(alpha) / Math.tan((25 * Math.PI) / 180)) * (s.height / 2);
  expect(edge).toBeGreaterThan(100);
  const all = (): boolean => true;
  // inside, up to a pixel from the edge, no light at all; outside, all stars of the sky crowd along the edge
  for (const inside of [0.5, 0.8, 0.95]) expect(onCircle(s, edge * inside, all), `${inside} of the radius`).toBeLessThan(0.5);
  expect(onCircle(s, edge - 2, all)).toBeLessThan(0.5);
  const outside = [2, 4, 6, 8, 10, 12].map((d) => onCircle(s, edge + d, all));
  expect(Math.max(...outside), `brightness just outside: ${outside.map((x) => x.toFixed(2)).join(' ')}`).toBeGreaterThan(1);
  expect(problems).toEqual([]);
});

test('masses: a star behind the eye is not in the picture, one ahead is', async ({ page }) => {
  await enter(page, 'masses');
  await call(page, 'preset', 'ring');
  const star = (await fw(page, (f) => f.serialize() as { bodies: { radius: number; x: [number, number, number] }[] })).bodies[0]!;
  expect(star.x).toEqual([0, 0, 0]);
  // From 5 AU the star's radius is a tenth of the picture's half height; half of it is well inside the disc, whatever the bending adds.
  const inside = (s: Shot): number => onCircle(s, ((star.radius / 5 / Math.tan((21 * Math.PI) / 180)) * s.height) / 4, () => true);
  await page.evaluate(() => (window as unknown as Win).__fieldwork.camera([0, 0, 5], [0, 0, 0]));
  expect(inside(await bare(page))).toBeGreaterThan(180);
  await page.evaluate(() => (window as unknown as Win).__fieldwork.camera([0, 0, 5], [0, 0, 30]));
  await page.waitForTimeout(800);
  // only the sky there, which is dark but for a star here and there
  expect(inside(await bare(page))).toBeLessThan(60);
});

test('masses: in line with both stars, the challenge is met and the ring has the exact radius', async ({ page }) => {
  const problems = await enter(page, 'masses');
  await call(page, 'challenge', 'ring');
  await frames(page);
  expect((await fw(page, (f) => f.challengeStatus()))!.passed).not.toContain('ring');
  const [front, back] = MASSES_CHALLENGES.ring!.bodies;
  const behind = Math.hypot(...back!.x);
  const DL = 11;
  const DS = DL + behind;
  await page.evaluate((eye) => (window as unknown as Win).__fieldwork.camera(eye, [0, 0, 0]), back!.x.map((k) => (-k * DL) / behind) as [number, number, number]);
  await frames(page);
  await expect.poll(async () => (await fw(page, (f) => f.challengeStatus()))!.passed).toContain('ring');
  await toast(page, /ring/i);
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
  const s = await bare(page);
  // The lens equation β = θ − θ_E²/θ for a source of angular radius β around the line gives the two edges of the ring.
  const E = einsteinAngle(front!.suns * GM_ONE, SLOW_C_KMS / KMS, DL, DS);
  const beta = back!.radius / DS;
  const px = (a: number): number => (Math.tan(a) / Math.tan((21 * Math.PI) / 180)) * (s.height / 2);
  const outer = px((Math.sqrt(beta * beta + 4 * E * E) + beta) / 2);
  const inner = px((Math.sqrt(beta * beta + 4 * E * E) - beta) / 2);
  expect(outer - inner).toBeGreaterThan(8);
  const all = (): boolean => true;
  const middle = onCircle(s, (inner + outer) / 2, all);
  expect(middle).toBeGreaterThan(180);
  // One pixel for the soft edge, half a pixel for where a pixel lies, and the small-angle form is good to E³ ≈ 2·10⁻⁴ rad = 0.25 pixels.
  for (const [at, name] of [[inner - 2, 'just inside'], [outer + 2, 'just outside']] as const) expect(onCircle(s, at, all), name).toBeLessThan(0.25 * middle);
  for (const [at, name] of [[inner + 2, 'inner edge'], [outer - 2, 'outer edge']] as const) expect(onCircle(s, at, all), name).toBeGreaterThan(0.75 * middle);
  expect(problems).toEqual([]);
});
