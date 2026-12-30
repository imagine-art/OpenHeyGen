import { readFile } from 'node:fs/promises';
import { button, expect, test } from './fixtures.mjs';

const clip = await readFile(new URL('../../docs/local-runs/postcard.mp4', import.meta.url));

test('a paid clip is collected after a reload and a failed download, with one charge', async ({ page, browserName }) => {
  const origin = 'http://127.0.0.1:51923';
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const actions = [], questions = [];
  let finished = false, downloads = 0;
  await page.addInitScript(origin => {
    window.__OPEN_STUDIO__ = { origin, token: 'test-paid', comfy: location.origin + '/__comfy' };
  }, origin);
  await page.route(origin + '/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ headers });
    if (req.url().endsWith('/status')) return route.fulfill({ headers, json: {
      memoryGB: 24, vramGB: 24, diskGB: 45, gpu: 'Test', models: [], providers: ['fal'],
      recommendation: null, comfy: false, progress: 0, installing: false, reason: 'Available',
    } });
    if (!req.url().endsWith('/media')) return route.fulfill({ headers, status: 400, json: { error: 'Not installed.' } });
    const data = req.postDataJSON();
    actions.push(data.action);
    if (data.action === 'submit') return route.fulfill({ headers, json: { requestId: 'paid-1' } });
    expect(data).toMatchObject({ action: 'status', kind: 'film', requestId: 'paid-1' });
    return route.fulfill({ headers, json: finished
      ? { status: 'COMPLETED', url: 'https://fal.media/clip.mp4' } : { status: 'IN_PROGRESS' } });
  });
  await page.route('https://fal.media/clip.mp4', route => ++downloads === 1
    ? route.fulfill({ headers, status: 503 }) : route.fulfill({ headers, contentType: 'video/mp4', body: clip }));
  page.on('dialog', dialog => { questions.push(dialog.message()); return dialog.accept(); });

  const chooseModel = async () => {
    await page.getByRole('button', { name: /^Video model/ }).click();
    await page.getByRole('button', { name: /Wan 2.2 A14B/ }).click();
  };
  const submissions = () => actions.filter(action => action === 'submit').length;
  await page.goto('./#/creative/video');
  await chooseModel();
  await page.getByLabel('Describe your shot').fill('A paper boat drifts down a rainy street.');
  await button(page, 'Generate').click();
  await expect(page.getByText('Rendering')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('ov.media.pending.v1'))).not.toContain('boat');

  finished = true;
  await page.reload();
  await chooseModel();
  await expect(page.getByLabel('Describe your shot')).toHaveValue('A paper boat drifts down a rainy street.');
  await button(page, 'Generate').click();
  await expect(page.getByRole('alert')).toContainText('Download was blocked');
  await button(page, 'Generate').click();
  await expect.poll(() => downloads).toBe(2);
  expect(submissions()).toBe(1);
  expect(questions).toHaveLength(3);
  expect(questions[0]).toContain('account will be charged');
  expect(questions[1]).toContain('not be charged again');
  expect(questions[2]).toContain('not be charged again');
  // Firefox and WebKit builds without H.264 cannot open the sample, so the job rightly stays saved there.
  if (browserName !== 'chromium') return;
  await expect(page.locator('.cr-shot-result video')).toBeVisible();
  await expect(page.getByText(/Saved in Media/)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('ov.media.pending.v1'))).toBeNull();
});
