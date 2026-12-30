import { button, createVideo, expect, test } from './fixtures.mjs';

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream=display-media-type=browser', '--use-fake-ui-for-media-stream'] } });

async function open(page) {
  await page.addInitScript(() => {
    localStorage.setItem('ov.settings', JSON.stringify({ theme: 'dark' }));
    window.captureTracks = [];
    window.recorderTracks = [];
    window.mediaRequests = [];
    window.sharedAudioUnavailable = false;
    window.audioContexts = [];
    window.syntheticAudioContexts = [];
    const NativeAudioContext = window.AudioContext;
    window.AudioContext = class extends NativeAudioContext {
      constructor(...args) {
        super(...args);
        window.audioContexts.push(this);
      }
    };

    const media = navigator.mediaDevices;
    const display = media.getDisplayMedia.bind(media);
    media.getDisplayMedia = async options => {
      window.mediaRequests.push(['display', options]);
      const stream = await display(options);
      if (options.audio && window.sharedAudioUnavailable) {
        for (const track of stream.getAudioTracks()) {
          track.stop();
          stream.removeTrack(track);
        }
      } else if (options.audio && stream.getAudioTracks().length === 0) {
        // Supply deterministic tab audio when the virtual display does not expose one.
        const context = new NativeAudioContext();
        window.syntheticAudioContexts.push(context);
        const oscillator = context.createOscillator();
        const output = context.createMediaStreamDestination();
        oscillator.connect(output);
        oscillator.start();
        const track = output.stream.getAudioTracks()[0];
        if (track) {
          window.sharedAudioTrack = track;
          stream.addTrack(track);
          track.addEventListener('ended', () => {
            oscillator.stop();
            void context.close();
          }, { once: true });
        }
      }
      window.sharedAudioTrack ??= stream.getAudioTracks()[0];
      window.captureTracks.push(...stream.getTracks());
      if (window.delay === 'display') await new Promise(resolve => { window.approve = resolve; });
      return stream;
    };

    const microphone = media.getUserMedia.bind(media);
    media.getUserMedia = async options => {
      window.mediaRequests.push(['microphone', options]);
      const stream = await microphone(options);
      window.captureTracks.push(...stream.getTracks());
      if (window.delay === 'microphone') await new Promise(resolve => { window.approve = resolve; });
      return stream;
    };

    const start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function (...args) {
      window.recorderTracks.push(this.stream.getTracks().map(track => track.kind).sort());
      return start.apply(this, args);
    };
  });
  await page.goto('./');
  await createVideo(page, 'Showing the apple harvest.');
  await button(page, 'Screen Recorder').click();
  await expect(button(page, 'Record screen')).toBeVisible();
}

test.afterEach(async ({ page }) => {
  await page.evaluate(async () => Promise.all((window.syntheticAudioContexts ?? []).map(context => context.close().catch(() => {})))).catch(() => {});
});

const tracksEnded = page => page.evaluate(() => window.captureTracks.length > 0 && window.captureTracks.every(track => track.readyState === 'ended'));
const saved = page => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('ov-studio');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result;
    const tx = db.transaction(['projects', 'assets']);
    const assets = tx.objectStore('assets').getAll();
    const request = tx.objectStore('projects').get(location.hash.split('/').pop());
    tx.oncomplete = () => {
      db.close();
      const scene = request.result.scenes[0];
      resolve({ volumes: scene.elements.map(element => element.video?.volume), stored: assets.result.map(asset => asset.kind).sort() });
    };
  };
}));

test('shared audio and microphone are mixed into one recorded audio track', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('switch', { name: 'Include microphone' })).not.toBeChecked();
  await expect(page.getByRole('switch', { name: 'Include shared audio' })).not.toBeChecked();
  await page.getByRole('switch', { name: 'Include microphone' }).check();
  await page.getByRole('switch', { name: 'Include shared audio' }).check();
  await button(page, 'Record screen').click();
  await expect(button(page, 'Stop and review')).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText(/0:01|0:02/);

  expect(await page.evaluate(() => window.mediaRequests)).toEqual([
    ['display', { video: true, audio: true }],
    ['microphone', { audio: true, video: false }],
  ]);
  expect(await page.evaluate(() => window.recorderTracks)).toEqual([['audio', 'video']]);

  await button(page, 'Stop and review').click();
  await expect(page.getByLabel('Recording preview')).toBeVisible();
  await expect.poll(() => tracksEnded(page)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.audioContexts.every(context => context.state === 'closed'))).toBe(true);
  await button(page, 'Add to scene 1').click();
  await expect(button(page, 'Record screen')).toBeVisible();
  await button(page, /Save now/).click();
  await expect(button(page, 'Saved in this browser. Save now')).toBeVisible();
  expect(await saved(page)).toEqual({ volumes: [1], stored: ['image', 'video'] });
});

test('records shared audio without requesting the microphone', async ({ page }) => {
  await open(page);
  await page.getByRole('switch', { name: 'Include shared audio' }).check();
  await button(page, 'Record screen').click();
  await expect(button(page, 'Stop and review')).toBeVisible();
  expect(await page.evaluate(() => window.mediaRequests)).toEqual([
    ['display', { video: true, audio: true }],
  ]);
  expect(await page.evaluate(() => window.recorderTracks)).toEqual([['audio', 'video']]);
  await button(page, 'Stop and review').click();
  await expect.poll(() => tracksEnded(page)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.audioContexts.every(context => context.state === 'closed'))).toBe(true);
});

test('continues with microphone audio when shared audio is unavailable', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { window.sharedAudioUnavailable = true; });
  await page.getByRole('switch', { name: 'Include microphone' }).check();
  await page.getByRole('switch', { name: 'Include shared audio' }).check();
  await button(page, 'Record screen').click();
  await expect(button(page, 'Stop and review')).toBeVisible();
  await expect(page.getByText(/Shared audio is unavailable for this selection/)).toBeVisible();
  expect(await page.evaluate(() => window.recorderTracks)).toEqual([['audio', 'video']]);
  await button(page, 'Stop and review').click();
  await expect(page.getByText(/recording was saved without it/)).toBeVisible();
  await expect.poll(() => tracksEnded(page)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.audioContexts.every(context => context.state === 'closed'))).toBe(true);
});

test('continues the screen recording when the shared audio track ends', async ({ page }) => {
  await open(page);
  await page.getByRole('switch', { name: 'Include microphone' }).check();
  await page.getByRole('switch', { name: 'Include shared audio' }).check();
  await button(page, 'Record screen').click();
  await expect(button(page, 'Stop and review')).toBeVisible();
  await page.evaluate(() => { window.sharedAudioTrack.stop(); window.sharedAudioTrack.dispatchEvent(new Event('ended')); });
  await expect(page.getByText(/Shared audio stopped/)).toBeVisible();
  await expect(button(page, 'Stop and review')).toBeVisible();
  await button(page, 'Stop and review').click();
  await expect.poll(() => tracksEnded(page)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.audioContexts.every(context => context.state === 'closed'))).toBe(true);
});

test('releases a late display permission grant and mixer context after cancellation', async ({ page }) => {
  await open(page);
  await page.getByRole('switch', { name: 'Include microphone' }).check();
  await page.getByRole('switch', { name: 'Include shared audio' }).check();
  await page.evaluate(() => { window.delay = 'display'; });
  await button(page, 'Record screen').click();
  await page.waitForFunction(() => !!window.approve);
  await button(page, 'Cancel request').click();
  await page.evaluate(() => window.approve());
  await expect.poll(() => tracksEnded(page)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.audioContexts.every(context => context.state === 'closed'))).toBe(true);
  expect(await page.evaluate(() => window.recorderTracks)).toEqual([]);
});

test('releases display tracks and mixer context when a late microphone grant follows cancellation', async ({ page }) => {
  await open(page);
  await page.getByRole('switch', { name: 'Include microphone' }).check();
  await page.getByRole('switch', { name: 'Include shared audio' }).check();
  await page.evaluate(() => { window.delay = 'microphone'; });
  await button(page, 'Record screen').click();
  await page.waitForFunction(() => !!window.approve);
  await button(page, 'Cancel request').click();
  await page.evaluate(() => window.approve());
  await expect.poll(() => tracksEnded(page)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.audioContexts.every(context => context.state === 'closed'))).toBe(true);
  expect(await page.evaluate(() => window.recorderTracks)).toEqual([]);
});

test('releases the mixer context when Studio is hidden during a dual-source recording', async ({ page }) => {
  await open(page);
  await page.getByRole('switch', { name: 'Include microphone' }).check();
  await page.getByRole('switch', { name: 'Include shared audio' }).check();
  await button(page, 'Record screen').click();
  await expect(button(page, 'Stop and review')).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
  });
  await expect.poll(() => tracksEnded(page)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.audioContexts.every(context => context.state === 'closed'))).toBe(true);
  await expect(page.getByRole('alert')).toContainText('Studio was hidden');
  expect(await page.evaluate(() => window.recorderTracks)).toEqual([['audio', 'video']]);
});

test('continues with video when the selected display has no shared audio', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { window.sharedAudioUnavailable = true; });
  await page.getByRole('switch', { name: 'Include shared audio' }).check();
  await button(page, 'Record screen').click();
  await expect(button(page, 'Stop and review')).toBeVisible();
  await expect(page.getByText(/Shared audio is unavailable for this selection/)).toBeVisible();
  expect(await page.evaluate(() => window.recorderTracks)).toEqual([['video']]);

  await button(page, 'Stop and review').click();
  await expect(page.getByText(/recording was saved without it/)).toBeVisible();
  await expect.poll(() => tracksEnded(page)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.audioContexts.every(context => context.state === 'closed'))).toBe(true);
});
