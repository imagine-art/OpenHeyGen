// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import type { Avatar, ExportedVideo } from '@openheygen/contracts';
import { createProject, openStore, type StudioStore } from '@openheygen/studio-core';
import { beforeAll, expect, test, vi } from 'vitest';
import { setUpBrowser } from '../../test/browser.ts';
import { reviewPermission } from '../avatars/review.ts';
import { storeVideo } from './file.ts';
import { collectionPage, galleryPage } from './gallery.ts';

// jsdom's FileReader cannot read node:buffer Blobs, which fake-indexeddb requires via setUpBrowser().
vi.mock('../../modules/common/html.ts', () => ({
  dataUrl: async (blob: Blob, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return `data:${blob.type};base64,${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))}`;
  },
}));

beforeAll(() => {
  setUpBrowser();
});

const readHtml = (page: Blob) => page.text();

test('names cannot become markup on the shared page', () => {
  const html = galleryPage('<script>', [{ title: '"><img onerror=x>', data: 'data:video/mp4;base64,AA==' }]).join('');
  expect(html).not.toMatch(/<script|<img/);
  expect(html).toContain('src="data:video/mp4;base64,AA=="');
});

test('the page holds every video of the collection, and a missing file is named', async () => {
  const blob = new Blob(['film'], { type: 'video/mp4' });
  const store = { assets: { get: async (id: string) => (id === 'film' ? { blob } : undefined) } } as unknown as StudioStore;
  const video = (title: string, assetId: string): ExportedVideo => ({
    id: title, projectId: 'p', permissions: { avatars: [], recordings: [] }, title, assetId, mimeType: 'video/mp4', durationSec: 1, createdAt: 1,
  });
  const { signal } = new AbortController();
  const page = await collectionPage(store, 'Launch', [video('First', 'film'), video('Second', 'film')], signal);
  const html = await readHtml(page);
  expect(page.type).toBe('text/html');
  expect(html.match(/<video /g)).toHaveLength(2);
  expect(html).toContain('<h2>Second</h2>');
  await expect(collectionPage(store, 'Launch', [video('Gone', 'none')], signal)).rejects.toThrow(/"Gone".*no longer/);
});

async function seedExport(store: StudioStore, title: string, options: { avatarSharing?: boolean; recordingSharing?: boolean; legacy?: boolean } = {}) {
  const photo = await store.addAsset({ name: 'Photo', kind: 'image', blob: new Blob(['portrait'], { type: 'image/png' }) });
  const recording = await store.addAsset({ name: 'Voice take', kind: 'audio', blob: new Blob(['audio'], { type: 'audio/wav' }) });
  const avatar: Avatar = { id: crypto.randomUUID(), name: 'Presenter', photoAssetId: photo.id, createdAt: 1, consent: { basis: 'self', attestedAt: 1 } };
  await store.avatars.put(avatar);
  await reviewPermission(store, avatar, { basis: 'self', attestedAt: 2, sharing: options.avatarSharing ?? false });
  await reviewPermission(store, recording, { basis: 'self', attestedAt: 2, sharing: options.recordingSharing ?? false });
  const project = createProject('16:9', title);
  Object.assign(project.scenes[0]!, { avatarId: avatar.id, audioAssetId: recording.id });
  await store.projects.put(project);
  const video = await storeVideo(store, project, { blob: new Blob(['video-bytes'], { type: 'video/mp4' }), mimeType: 'video/mp4', durationSec: 1 });
  return { avatar, recording, project, video: options.legacy ? { ...video, permissions: undefined } : video };
}

test('exports a video when its presenter and recording both have sharing permission', async () => {
  const store = await openStore(crypto.randomUUID());
  const { video } = await seedExport(store, 'Allowed', { avatarSharing: true, recordingSharing: true });
  const page = await collectionPage(store, 'Launch', [video], new AbortController().signal);
  const html = await readHtml(page);
  expect(html.match(/<video /g)).toHaveLength(1);
  expect(html).toContain('<h2>Allowed</h2>');
});

test('rejects a video when sharing permission is missing on a presenter or recording', async () => {
  const store = await openStore(crypto.randomUUID());
  const noAvatarShare = await seedExport(store, 'Blocked presenter', { avatarSharing: false, recordingSharing: true });
  const noRecordingShare = await seedExport(store, 'Blocked recording', { avatarSharing: true, recordingSharing: false });
  const { signal } = new AbortController();
  await expect(collectionPage(store, 'Launch', [noAvatarShare.video], signal)).rejects.toThrow(/"Blocked presenter".*Presenter.*permission/i);
  await expect(collectionPage(store, 'Launch', [noRecordingShare.video], signal)).rejects.toThrow(/"Blocked recording".*Voice take.*permission/i);
});

test('checks every video before reading media when one video in a collection cannot be shared', async () => {
  const store = await openStore(crypto.randomUUID());
  const allowed = await seedExport(store, 'Shareable', { avatarSharing: true, recordingSharing: true });
  const blocked = await seedExport(store, 'Restricted', { avatarSharing: false, recordingSharing: true });
  const readAsset = vi.spyOn(store.assets, 'get');
  await expect(collectionPage(store, 'Launch', [allowed.video, blocked.video], new AbortController().signal))
    .rejects.toThrow(/"Restricted".*Presenter.*permission/i);
  expect(readAsset).not.toHaveBeenCalledWith(allowed.video.assetId);
});

test('re-checks sharing permission before reading a later video if revoked mid-export', async () => {
  const store = await openStore(crypto.randomUUID());
  const first = await seedExport(store, 'First', { avatarSharing: true, recordingSharing: true });
  const second = await seedExport(store, 'Second', { avatarSharing: true, recordingSharing: true });
  const originalGet = store.assets.get.bind(store.assets);
  let revoked = false;
  vi.spyOn(store.assets, 'get').mockImplementation(async (id) => {
    if (id === first.video.assetId && !revoked) {
      revoked = true;
      const latest = (await store.avatars.get(second.avatar.id))!;
      await reviewPermission(store, latest, { basis: 'self', attestedAt: 3, sharing: false });
    }
    return originalGet(id);
  });
  await expect(collectionPage(store, 'Launch', [first.video, second.video], new AbortController().signal))
    .rejects.toThrow(/"Second".*Presenter.*permission/i);
});

test('handles legacy exports without permission snapshots safely', async () => {
  const store = await openStore(crypto.randomUUID());
  const { signal } = new AbortController();
  const allowedLegacy = await seedExport(store, 'Legacy allowed', { avatarSharing: true, recordingSharing: true, legacy: true });
  const blockedLegacy = await seedExport(store, 'Legacy blocked', { avatarSharing: false, recordingSharing: true, legacy: true });
  const html = await readHtml(await collectionPage(store, 'Launch', [allowedLegacy.video], signal));
  expect(html.match(/<video /g)).toHaveLength(1);
  await expect(collectionPage(store, 'Launch', [blockedLegacy.video], signal)).rejects.toThrow(/"Legacy blocked".*Presenter.*permission/i);
  await store.projects.remove(allowedLegacy.project.id);
  await expect(collectionPage(store, 'Launch', [allowedLegacy.video], signal)).rejects.toThrow(/"Legacy allowed".*source permissions are missing/i);
  const standalone = await store.addAsset({ name: 'Received clip', kind: 'video', blob: new Blob(['clip'], { type: 'video/mp4' }) });
  const received: ExportedVideo = { id: 'shared-1', projectId: '', title: 'Standalone', assetId: standalone.id, mimeType: 'video/mp4', durationSec: 1, createdAt: 1 };
  expect(await readHtml(await collectionPage(store, 'Launch', [received], signal))).toContain('<h2>Standalone</h2>');
});
