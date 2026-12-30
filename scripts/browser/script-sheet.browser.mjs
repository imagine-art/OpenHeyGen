import { readFile } from 'node:fs/promises';
import { test, expect, button, createVideo } from './fixtures.mjs';

for (const width of [390, 1440]) test('send a script for review and apply the edits at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 840 });
  await page.goto('./');
  await createVideo(page, 'Welcome to the garden.\n\nBring some gloves.');
  const open = async () => {
    await button(page, 'Project menu').click();
    await page.getByRole('menuitem', { name: 'Script review sheet' }).click();
  };
  await open();
  const dialog = page.getByRole('dialog', { name: 'Script review sheet' });
  const saved = async (name) => {
    const waiting = page.waitForEvent('download');
    await button(dialog, name).click();
    return waiting;
  };
  // An untouched workbook made in this browser is read back without changes.
  await dialog.locator('input[type=file]').setInputFiles({ name: 'script.xlsx', mimeType: '', buffer: await readFile(await (await saved('Download Excel')).path()) });
  await expect(dialog.getByText('Nothing was changed in this sheet.')).toBeVisible();

  const csv = await readFile(await (await saved('Download CSV')).path(), 'utf8');
  const edited = csv.replace('garden.,Welcome to the garden.', 'garden.,Welcome to our garden.').replace('gloves.,Bring some gloves.', 'gloves.,Bring two gloves.');
  expect(edited).not.toBe(csv);
  await dialog.locator('input[type=file]').setInputFiles({ name: 'script.csv', mimeType: 'text/csv', buffer: Buffer.from(edited) });
  await expect(dialog.getByText('2 changes found. 2 selected.')).toBeVisible();
  await dialog.getByRole('checkbox', { name: /Scene 2/ }).uncheck();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  if (process.env.SHEET_SHOT) await page.screenshot({ path: `${process.env.SHEET_SHOT}-${width}.png` });
  await button(dialog, 'Apply 1 change').click();
  await expect(dialog).toBeHidden();

  // The same sheet now offers only the change that was left out.
  await open();
  const again = { name: 'script.csv', mimeType: 'text/csv', buffer: Buffer.from(edited) };
  await dialog.locator('input[type=file]').setInputFiles(again);
  await expect(dialog.getByText('1 change found. 1 selected.')).toBeVisible();
  await button(dialog, 'Close').click();
  await button(page, 'Undo').click();
  await open();
  await dialog.locator('input[type=file]').setInputFiles(again);
  await expect(dialog.getByText('2 changes found. 2 selected.')).toBeVisible();
});
