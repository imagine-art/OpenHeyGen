import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';
import { findBrowser } from '../../apps/runner/src/browser.mjs';
import { createRunner } from '../../apps/runner/src/server.mjs';
import { button, choosePresenter, createVideo, expect, test } from './fixtures.mjs';

const TOKEN = 'test-token-test-token-test-token-test-token';

/** A steady tone, so that a video without sound cannot pass. */
function tone(seconds) {
  const rate = 16_000; const wav = Buffer.alloc(44 + seconds * rate * 2);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < seconds * rate; i++) wav.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  return { name: 'tone.wav', mimeType: 'audio/wav', buffer: wav };
}

test('the example on the page makes a video with sound from an exported project', async ({ page, baseURL, browserName }, info) => {
  const browser = findBrowser() ?? findBrowser(chromium.executablePath());
  test.skip(browserName !== 'chromium' || !browser, 'The runner opens Chrome, Edge or Chromium.');
  test.setTimeout(60_000); page.setDefaultTimeout(10_000);
  await page.goto('./');
  await choosePresenter(page);
  await createVideo(page, 'Made by a program.');
  const dialog = page.getByRole('dialog');
  await page.getByRole('listitem', { name: 'Scene 1', exact: true }).getByLabel('Upload audio').setInputFiles(tone(3));
  await dialog.getByRole('radio', { name: /AI-generated/ }).check();
  await dialog.getByRole('checkbox').check();
  await button(dialog, 'Use this recording').click();
  await button(page, 'Generate').click();
  await button(dialog, 'Generate 1 scene').click();
  await expect(button(dialog, 'Export video')).toBeVisible();
  await button(dialog, 'Close').click();
  await page.waitForTimeout(1000); // The studio saves a moment after the last change.
  await page.goto('./#/projects');
  await page.getByRole('button', { name: /^(More|Actions|Options)/ }).first().click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Export' }).click()]);

  const home = info.outputPath('home'); await mkdir(join(home, '.openheygen'), { recursive: true });
  await file.saveAs(join(home, 'project.json')); await writeFile(join(home, '.openheygen/runner-token'), TOKEN);
  const runner = createRunner({ token: TOKEN, version: 'test', webRoot: resolve('apps/web/dist'), browser: browser });
  try {
    const address = `http://127.0.0.1:${await runner.listen(0)}`;
    await page.goto('./#/code');
    await button(page, 'Node.js').click();
    const shown = await page.getByLabel('Example code').innerText(); const here = new URL(baseURL).origin; expect(shown).toContain(here);
    const example = shown.replaceAll(here, address);
    await writeFile(join(home, 'example.mjs'), example);
    await promisify(execFile)(process.execPath, ['example.mjs'], { cwd: home, env: { ...process.env, HOME: home, USERPROFILE: home }, timeout: 40_000 });
  } finally { await runner.close(); }

  const name = (await readdir(home)).find((n) => n.startsWith('video.')); const bytes = await readFile(join(home, name));
  await page.goto('./');
  const seen = await page.evaluate(async ({ data, type }) => {
    const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const sound = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(raw.buffer.slice(0)); const wave = sound.getChannelData(0);
    const video = document.createElement('video'); video.muted = true; video.src = URL.createObjectURL(new Blob([raw], { type }));
    await new Promise((done, fail) => { video.onloadeddata = done; video.onerror = () => fail(new Error('This video does not play')); });
    video.currentTime = 1; await new Promise((done) => { video.onseeked = done; });
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32; const ctx = canvas.getContext('2d'); ctx.drawImage(video, 0, 0, 32, 32);
    return { width: video.videoWidth, height: video.videoHeight, seconds: sound.duration, loudest: wave.reduce((m, v) => Math.max(m, Math.abs(v)), 0), brightest: ctx.getImageData(0, 0, 32, 32).data.reduce((m, v, i) => (i % 4 === 3 ? m : Math.max(m, v)), 0) };
  }, { data: bytes.toString('base64'), type: name.endsWith('webm') ? 'video/webm' : 'video/mp4' });
  expect(seen.width).toBeGreaterThan(600); expect(seen.seconds).toBeGreaterThan(2.5); expect(seen.seconds).toBeLessThan(5);
  expect(seen.loudest).toBeGreaterThan(0.05); expect(seen.brightest).toBeGreaterThan(40);
});
