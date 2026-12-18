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

test('emptying the typed value and confirming leaves the slider unchanged', async ({ page }) => {
  await open(page);
  await enterVectors(page);
  // Line density: min 2, so a typed 0 would be clamped to 2, a visible change from the default
  const slider = page.locator('.slider', { has: page.getByRole('slider', { name: 'Line density' }) });
  const track = slider.getByRole('slider');
  const before = await track.getAttribute('aria-valuenow');
  for (const confirm of ['Enter', 'blur']) {
    await slider.locator('.val').click();
    const input = slider.locator('.val input');
    await input.fill('');
    if (confirm === 'Enter') await input.press('Enter');
    else await input.blur();
    await expect(slider.locator('.val input')).toHaveCount(0);
    await expect(track).toHaveAttribute('aria-valuenow', before ?? 'x');
  }
});
