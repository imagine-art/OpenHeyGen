import { button, createVideo, expect, test } from './fixtures.mjs';

for (const width of [1440, 390]) {
  test('review caption readability without changing the script at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 860 });
    await page.goto('./');
    const text = 'A'.repeat(80);
    await createVideo(page, text);
    if (width === 390) await button(page, 'Tools').click();
    await button(page, 'Captions').click();
    const review = page.getByRole('region', { name: 'Caption readability review' });
    await button(review, 'Review caption readability').press('Enter');
    await expect(review.getByRole('status')).toContainText('1 captions');
    await expect(review.getByRole('status')).toContainText('estimated word times');
    await review.getByLabel('Filter findings').selectOption('long');
    await expect(review).toContainText('80 characters; aim for 74 or fewer.');
    await button(review, 'Scene 1 · 00:00.000').click();
    await review.getByLabel('Filter findings').selectOption('missing');
    await expect(review).toContainText('No findings of this type.');
    await button(review, 'Hide caption review').press('Enter');
    await expect(review.getByLabel('Filter findings')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
