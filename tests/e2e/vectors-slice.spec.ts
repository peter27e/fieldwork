import { expect, test, type Page } from '@playwright/test';
import { fw, open, waitState, watchConsole, type FW } from './helpers';

/** ∇·E and ∇×B on the slice: where a source is cut, its value stands next to it; everywhere else is exactly 0. */
type Setup = { objects: { kind: string }[]; view: { slice: string; sliceHeight: number } };

async function show(page: Page, slice: string, sliceHeight: number, wires: number[][] = []): Promise<void> {
  await page.evaluate(([kind, height, dirs]) => {
    const f = (window as unknown as { __fieldwork: FW }).__fieldwork;
    const s = structuredClone(f.serialize()) as Setup;
    Object.assign(s.view, { slice: kind, sliceHeight: height });
    (dirs as number[][]).forEach((dir, i) => s.objects.push({ kind: 'wire', id: `w${i}`, point: [4 * i - 2, 0, 4], dir, current: 1, radius: 0.12 } as never));
    f.deserialize(s);
  }, [slice, sliceHeight, wires] as const);
  await page.waitForFunction(() => (window as unknown as { __fieldwork: FW & { settled(): boolean } }).__fieldwork.settled());
}

test('the cuts through charges and wires carry their values, and the legend says what is 0', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page, '#/vectors');
  await waitState(page, 'mode');
  await fw(page, (f) => f.quality('low'));
  await fw(page, (f) => f.preset('dipole'));
  // 2 nC in a ball of 2.5 mm: ρ/ε₀ = 3.45·10⁹ V/m²
  const cuts = page.locator('.scene-label', { hasText: /=.*(V\/m²|T\/m)|0 here/ });
  const legend = page.locator('.legend');

  await show(page, 'div', 0);
  await expect(cuts).toHaveCount(2);
  await expect(cuts.nth(0)).toHaveText(/ρ\/ε₀ = −?3\.45 GV\/m²/);
  await expect(cuts.nth(1)).toHaveText(/ρ\/ε₀ = −?3\.45 GV\/m²/);
  await expect(legend).toContainText('cut through a charge: ∇·E = ρ/ε₀');
  await expect(legend).toContainText('everywhere else exactly 0');

  // next to a charge the probe shows 0, not the rounding error of a difference
  await page.mouse.move(700, 600);
  const row = page.locator('.probe').getByText('∇·E').locator('..');
  await expect(row).toContainText(/(^|[^\d.])0 V\/m²/);

  await show(page, 'div', 3);
  await expect(cuts).toHaveCount(0);
  await expect(legend).toContainText('exactly 0 everywhere: no charge at this height');

  await show(page, 'curl', 0, [[0, 1, 0], [1, 0, 0]]);
  await expect(cuts).toHaveCount(2);
  // one unit of current is 1 nC per 1 cm/c = 29.98 A: μ₀·I/(πR²) = 4π·10⁻⁷ · 29.98 A/(π·(1.2 mm)²) = 8.33 T/m
  await expect(cuts.filter({ hasText: 'μ₀·J·ŷ =' })).toContainText('8.33 T/m');
  await expect(cuts.filter({ hasText: '0 here' })).toHaveCount(1);

  await show(page, 'potential', 0);
  await expect(cuts).toHaveCount(0);
  await expect(legend).not.toContainText('exactly 0');
  expect(problems).toEqual([]);
});
