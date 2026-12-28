import { button, createVideo, expect, test } from './fixtures.mjs';

const pixel = (page, x, y) => page.locator('.ed-frame canvas').evaluate((c, [x, y]) => [...c.getContext('2d').getImageData(c.width * x, c.height * y, 1, 1).data], [x, y]);

test('a layer can be animated, stays visible while editing and keeps its animation after a reload', async ({ page }) => {
  await page.goto('./');
  await createVideo(page, 'A short script with enough words to last a few seconds on the screen.');
  await button(page, 'Elements').click();
  await button(page, 'Rectangle').click();
  const box = page.locator('.ed-box.on');
  const place = await box.evaluate((e) => ({ x: (parseFloat(e.style.left) + parseFloat(e.style.width) / 2) / 100, y: (parseFloat(e.style.top) + parseFloat(e.style.height) / 2) / 100 }));
  const shown = await pixel(page, place.x, place.y);

  await button(page, 'Animate this layer').click();
  await page.getByLabel('Appears: effect', { exact: true }).selectOption('slide');
  await page.getByLabel('Appears: comes from', { exact: true }).selectOption('top');
  await page.getByLabel('Disappears: effect', { exact: true }).selectOption('fade');
  await page.keyboard.press('Escape');
  // The playhead moves past the animation, so the layer being edited can be seen.
  await expect.poll(() => pixel(page, place.x, place.y)).toEqual(shown);

  await button(page, /Save now/).click();
  await expect(button(page, 'Saved in this browser. Save now')).toBeVisible();
  await page.reload();
  // At the very start the layer is still outside the frame.
  await expect(page.locator('.ed-frame canvas')).toBeVisible();
  await expect.poll(() => pixel(page, place.x, place.y)).not.toEqual(shown);
  await button(page, 'Layers').click();
  await button(page, 'Select Rectangle').click();
  await expect.poll(() => pixel(page, place.x, place.y)).toEqual(shown);
  await button(page, 'Animate this layer').click();
  await expect(page.getByLabel('Appears: comes from', { exact: true })).toHaveValue('top');
  await expect(page.getByLabel('Disappears: effect', { exact: true })).toHaveValue('fade');
});
