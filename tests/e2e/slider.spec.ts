import { test, expect } from '@playwright/test';
import { watchConsole, open, enterVectors } from './helpers';

test('sliders expose their range and value to assistive technology', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await enterVectors(page);
  const sliders = page.getByRole('slider');
  expect(await sliders.count()).toBeGreaterThan(0);
  for (const s of await sliders.all()) {
    const [now, min, max, text] = await Promise.all(
      ['aria-valuenow', 'aria-valuemin', 'aria-valuemax', 'aria-valuetext'].map((a) => s.getAttribute(a)),
    );
    expect(Number.isFinite(Number(now ?? 'x')), `${await s.getAttribute('aria-label')}: aria-valuenow`).toBe(true);
    expect(Number(now)).toBeGreaterThanOrEqual(Number(min ?? 'x'));
    expect(Number(now)).toBeLessThanOrEqual(Number(max ?? 'x'));
    expect(text ?? '').not.toBe('');
  }
  const density = page.getByRole('slider', { name: 'Line density' });
  const before = Number(await density.getAttribute('aria-valuenow'));
  await density.focus();
  await page.keyboard.press('ArrowRight');
  // step 1: a key press moves at least one step
  await expect(density).toHaveAttribute('aria-valuenow', String(before + 1));
  expect(problems).toEqual([]);
});
