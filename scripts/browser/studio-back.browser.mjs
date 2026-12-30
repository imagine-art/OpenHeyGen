/** Browser Back while Studio is working must ask first. The voice service is a stand-in that never answers. */
import { button, createVideo, expect, test } from './fixtures.mjs';

/** Opens the pages in turn, then leaves one voice request waiting in Studio. Returns the first and the Studio address. */
async function startHeldVoice(page, pages = ['./']) {
  await page.addInitScript(() => {
    localStorage.setItem('ov.settings', JSON.stringify({ sources: { voice: 'elevenlabs', 'talking-photo': 'still-photo' } }));
    localStorage.setItem('ov.keys.elevenlabs', JSON.stringify({ apiKey: 'not-a-real-key' }));
    window.sent = 0; window.stopped = false;
    const real = window.fetch;
    window.fetch = (input, init) => {
      if (!String(input?.url ?? input).startsWith('https://api.elevenlabs.io')) return real(input, init);
      if (init?.method !== 'POST') return Promise.resolve(Response.json({}));
      window.sent += 1;
      return new Promise((resolve, reject) => init.signal.addEventListener('abort', () => { window.stopped = true; reject(init.signal.reason); }));
    };
  });
  // After the first one, keep a # part in each address. Without it the browser loads the app again, and Back would leave it.
  for (const address of pages) await page.goto(address);
  const start = page.url();
  await createVideo(page, 'Cross the river at sunrise.');
  await button(page, /Save now/).click();
  await expect(button(page, 'Saved in this browser. Save now')).toBeVisible();
  // Give the scene a voice directly in the browser database.
  await page.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('ov-studio');
    open.onsuccess = () => {
      const db = open.result, change = db.transaction('projects', 'readwrite'), projects = change.objectStore('projects');
      projects.get(location.hash.split('/').pop()).onsuccess = (event) => {
        const project = event.target.result;
        project.scenes[0].voice = { providerId: 'elevenlabs', voiceId: 'simulated', name: 'Simulated', speed: 1, volume: 1 };
        projects.put(project);
      };
      change.oncomplete = () => { db.close(); resolve(); };
    };
  }));
  await page.reload();
  await button(page, 'Generate').click();
  await button(page.getByRole('dialog'), 'Generate 1 scene').click();
  await expect.poll(() => page.evaluate(() => window.sent)).toBe(1);
  return { start, studio: page.url() };
}

const question = (page) => page.getByRole('dialog', { name: 'Leave while work is running?' });
// Not page.goBack(): it can wait for a page change that Studio undoes.
const back = (page, steps = 1) => page.evaluate((n) => history.go(-n), steps);

async function expectQuestion(page, studio) {
  await expect(question(page)).toBeVisible();
  await expect(page).toHaveURL(studio);
  expect(await page.evaluate(() => window.stopped)).toBe(false);
}

async function expectLeft(page, address) {
  await expect(page).toHaveURL(address);
  await expect(page.locator('.ed')).toHaveCount(0);
  await expect(question(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.stopped)).toBe(true);
}

test('browser Back keeps a voice request running until the user chooses to leave', async ({ page }) => {
  const { start, studio } = await startHeldVoice(page);
  await back(page);
  await expectQuestion(page, studio);
  await button(page, 'Stay here').click();
  await back(page);
  await expectQuestion(page, studio);
  await button(page, 'Stop and leave').click();
  await expectLeft(page, start);
});

test('an edited address and a jump back by two pages also ask, and leaving goes there', async ({ page }) => {
  const { studio } = await startHeldVoice(page, ['./#/projects', './#/']);
  await page.evaluate(() => { location.hash = '#/settings'; });
  await expectQuestion(page, studio);
  await button(page, 'Stay here').click();
  // The history is now: projects, first page, studio, settings, studio.
  await back(page, 4);
  await expectQuestion(page, studio);
  await button(page, 'Stop and leave').click();
  await expectLeft(page, /#\/projects$/);
});
