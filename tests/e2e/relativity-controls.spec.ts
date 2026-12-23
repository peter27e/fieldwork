import { expect, test, type Page } from '@playwright/test';
import { MASSES_CHALLENGES } from '../../src/modes/relativity/sim/massesModel';
import { fw, open, stepBy, waitState, watchConsole, type FW } from './helpers';
import { changed, decodePng, dump, MIN_CHANGED, settle, type Shot } from './pixels';

/**
 * Every slider, switch and choice of the three scenes of Relativity changes what you see. The controls are read from the panel, so a
 * new one is tested too. The method is that of `controls.spec.ts`: two runs from one moment that differ in a single action. A control
 * need not act everywhere (no clocks without a ship), so each scene has several settings, and one of them has to show the change.
 */
test.describe.configure({ mode: 'parallel' });

type Win = { __fieldwork: FW };
type Act = (page: Page) => Promise<void>;
interface Setting {
  name: string;
  /** Brings the scene there, from its first preset. */
  open: Act;
  /** Steps after the action, and a key that is held down meanwhile. */
  steps: number;
  hold?: string;
}

/** Changes that the picture should not show, by what the scene itself says; the readings have to change instead. */
const READINGS_ONLY = new Set(['Mass of the hole · Mass']);

const preset = (id: string, steps = 0): Act => async (page) => {
  await page.evaluate((i) => (window as unknown as Win).__fieldwork.preset(i), id);
  await stepBy(page, steps);
};
const press = async (page: Page, key: string, at: [number, number], to = at): Promise<void> => {
  await page.keyboard.press(key);
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 3 });
  await page.mouse.up();
};

const SCENES: Record<string, Setting[]> = {
  flight: [
    { name: 'the street, with thrust', open: preset('warp', 1500), steps: 240, hold: 'w' },
    { name: 'the two flashes', open: preset('flashes'), steps: 60 },
  ],
  hole: [
    { name: 'the eye, with thrust', open: preset('look'), steps: 240, hold: 'w' },
    { name: 'a throw on the map', open: async (page) => { await preset('drop')(page); await press(page, 't', [560, 600], [600, 520]); }, steps: 240 },
  ],
  masses: [
    { name: 'the ring', open: preset('ring'), steps: 240 },
    { name: 'a planet between two stars', open: preset('pair', 1900), steps: 0 },
    { name: 'a star of your own among ships', open: async (page) => { await preset('clocks', 60)(page); await press(page, 's', [600, 640], [640, 600]); }, steps: 60 },
    {
      name: 'two stars that fall into each other',
      open: (page) => page.evaluate((b) => {
        const f = (window as unknown as Win).__fieldwork;
        f.deserialize({ ...(f.serialize() as object), challenge: null, bodies: [{ ...b, x: [-0.35, 0, 0], v: [0, 0, 0] }, { ...b, x: [0.35, 0, 0], v: [0, 0, 0] }] });
      }, MASSES_CHALLENGES.ring!.bodies[0]!),
      steps: 60,
    },
  ],
};

interface Control { kind: 'slider' | 'toggle' | 'choice'; name: string; group: string; label: string; option?: string }

/** What the open tab of the right column offers now. */
const controls = (page: Page): Promise<Control[]> =>
  page.locator('.tab-body .group').evaluateAll((groups) => groups.flatMap((g) => {
    const text = (e: Element | null): string => e?.textContent?.trim() ?? '';
    // "Star 3" and "Star 1" are the same controls
    const group = text(g.querySelector('.label > span')).replace(/ \d+$/, '');
    const make = (kind: 'slider' | 'toggle' | 'choice', label: string, option?: string) => ({ kind, group, label, name: `${group} · ${label}${option ? `: ${option}` : ''}`, ...(option ? { option } : {}) });
    return [
      ...[...g.querySelectorAll('[role=slider]')].map((e) => make('slider', e.getAttribute('aria-label')!)),
      ...[...g.querySelectorAll('.toggle > span')].map((e) => make('toggle', text(e))),
      ...[...g.querySelectorAll('.choice')].flatMap((c) => [...c.querySelectorAll('.seg button:not(.on)')].map((b) => make('choice', text(c.querySelector('.name')), text(b)))),
    ];
  }));

async function use(page: Page, c: Control): Promise<void> {
  const group = page.locator('.tab-body .group', { has: page.locator('.label > span', { hasText: new RegExp(`^${c.group}( \\d+)?$`) }) });
  if (c.kind === 'slider') {
    const track = group.getByRole('slider', { name: c.label, exact: true });
    // away from the nearer end; ten presses, as in `nudge`
    const key = await track.evaluate((e) => (parseFloat((e.querySelector('.thumb') as HTMLElement).style.left) > 50 ? 'ArrowLeft' : 'ArrowRight'));
    await track.focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press(key);
    await expect(track, `slider "${c.label}" kept the focus`).toBeFocused();
  } else if (c.kind === 'toggle') await group.getByRole('button', { name: c.label, exact: true }).click();
  else await group.locator('.choice', { hasText: c.label }).getByRole('button', { name: c.option!, exact: true }).click();
}

for (const [scene, settings] of Object.entries(SCENES)) {
  test(`${scene}: every slider, switch and choice changes what you see`, async ({ page }) => {
    const problems = watchConsole(page);
    await open(page, `#/relativity/${scene}`);
    await waitState(page, 'mode');
    await fw(page, (f) => f.quality('high'));
    await fw(page, (f) => (f.clock.paused.value = true));
    // panels whose numbers follow the controls anyway, and messages
    await page.addStyleTag({ content: '.toast, .formula, .probe { visibility: hidden !important }' });
    const seen = new Map<string, string>();
    const all = new Set<string>();
    for (const s of settings) {
      await s.open(page);
      const start = await page.evaluate(() => (window as unknown as Win).__fieldwork.capture());
      const run = async (action?: () => Promise<void>): Promise<{ shot: Shot; readings: string }> => {
        await page.evaluate((x) => {
          (window as unknown as Win).__fieldwork.deserialize(x);
          (document.activeElement as HTMLElement | null)?.blur();
        }, start);
        await action?.();
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.mouse.move(5, 5);
        if (s.hold) await page.keyboard.down(s.hold);
        await stepBy(page, s.steps);
        if (s.hold) await page.keyboard.up(s.hold);
        await settle(page);
        const png = await page.screenshot({ clip: { x: 0, y: 50, width: 1270, height: 790 }, animations: 'disabled' });
        return { shot: decodePng(png), readings: JSON.stringify(await fw(page, (f) => f.diagnostics().map((d) => [d.id, d.value]))) };
      };
      for (const tab of ['controls', 'whatif']) {
        await page.locator(`.tabs [data-tab=${tab}]`).click();
        const base = await run();
        dump(`relativity-${scene}-${s.name}`, base.shot);
        expect(changed(base.shot, (await run()).shot), `${s.name}: identical runs give (nearly) identical pictures`).toBeLessThan(MIN_CHANGED / 10);
        for (const c of await controls(page)) {
          all.add(c.name);
          if (seen.has(c.name)) continue;
          const after = await run(() => use(page, c));
          dump(`relativity-${scene}-${s.name}-${c.name}`, after.shot);
          const d = changed(base.shot, after.shot);
          if (READINGS_ONLY.has(c.name) ? d < MIN_CHANGED && after.readings !== base.readings : d >= MIN_CHANGED) seen.set(c.name, `${(d * 100).toFixed(2)} % (${s.name})`);
        }
      }
    }
    const report = [...all].map((n) => `${n}: ${seen.get(n) ?? 'NOTHING'}`).join('\n');
    console.log(report);
    expect([...all].filter((n) => !seen.has(n)), report).toEqual([]);
    expect(problems).toEqual([]);
  });
}
