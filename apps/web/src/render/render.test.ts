import 'fake-indexeddb/auto';
import { hasConsent, openStore, type RenderOptions, type RenderResult } from '@openheygen/studio-core';
import { afterEach, expect, test, vi } from 'vitest';
import { draftProject } from '../pages/common/projects.ts';
import { exportProject } from '../pages/projects/project-file.ts';
import { renderForRunner } from './render.ts';

afterEach(() => { vi.unstubAllGlobals(); });
async function projectFile(): Promise<string> {
  const store = await openStore(`from-${crypto.randomUUID()}`);
  const photo = await store.addAsset({ kind: 'image', name: 'p', blob: new Blob(['photo'], { type: 'image/png' }) }); const voice = await store.addAsset({ kind: 'audio', name: 'v', blob: new Blob(['voice'], { type: 'audio/wav' }) });
  await store.avatars.put({ id: 'a', name: 'Ada', photoAssetId: photo.id, consent: { basis: 'self', attestedAt: 1 }, createdAt: 1 });
  const p = draftProject({ title: 'From code', scripts: ['Hello'], avatarId: 'a' }); p.scenes[0]!.audioAssetId = voice.id; return (await exportProject(store, p)).text();
}
/** Plays the runner. Returns what the page sent to it. */
function runner(text: string, status = 200) {
  const sent: Array<{ part: string; body: unknown }> = [];
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    const part = url.split('/').at(-1)!; expect(url).toBe(`/v1/render-work/ticket/${part}`);
    if (part === 'project') return new Response(text, { status, headers: { 'openheygen-consent': 'permission' } });
    sent.push({ part, body: options?.body instanceof Blob ? await options.body.text() : JSON.parse(String(options?.body)) }); return new Response(null, { status: 204 });
  });
  return sent;
}

test('confirms the faces and recordings with the answer in the request, then sends the video', async () => {
  const sent = runner(await projectFile()); const store = await openStore('render');
  await renderForRunner(store, 'ticket', async ({ project, onProgress }: RenderOptions): Promise<RenderResult> => {
    expect(project.title).toBe('From code'); const scene = project.scenes[0]!;
    const [avatar, recording] = [await store.avatars.get(scene.avatarId!), await store.assets.get(scene.audioAssetId!)];
    for (const x of [avatar!, recording!]) { expect(hasConsent(x)).toBe(true); expect(x.consent!.basis).toBe('permission'); }
    onProgress?.(0.25); onProgress?.(0.3); return { blob: new Blob(['film'], { type: 'video/mp4' }), mimeType: 'video/mp4', durationSec: 1 };
  });
  expect(sent).toEqual([{ part: 'progress', body: { progress: 0.25 } }, { part: 'video', body: 'film' }]);
});

test('says why a video could not be made', async () => {
  const notReady = runner(await projectFile()); await renderForRunner(await openStore('r2'), 'ticket'); expect(notReady).toEqual([{ part: 'error', body: { message: expect.stringMatching(/Scene 1 is not generated yet/) } }]);
  const damaged = runner('{"format":"else"}'); await renderForRunner(await openStore('r3'), 'ticket'); expect(damaged[0]!.part).toBe('error');
  const gone = runner('{}', 404); await renderForRunner(await openStore('r4'), 'ticket'); expect(gone[0]!.body).toEqual({ message: 'The project could not be collected from the local runner.' });
});
