// @vitest-environment jsdom
/** The real pages, editor, storage and core together. Only the browser gaps and the AI sources are stand-ins. */
import 'fake-indexeddb/auto';
import type { ProviderAdapter } from '@openheygen/contracts';
import { createProject, hasConsent, isTakeCurrent, openStore, type StudioStore } from '@openheygen/studio-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { projectAssetIds, removeUnusedAssets } from '../pages/common/projects.ts';
import { AppProvider } from '../services.tsx';
import { App } from '../shell/app.tsx';
import { setUpBrowser, sound } from './browser.ts';

const fake = vi.hoisted(() => ({ spoken: [] as string[], animated: [] as number[], prepared: 0, keys: new Set<string | undefined>(), hold: false, stopped: false, finish: (() => {}) as () => void }));
vi.mock('@openheygen/providers', async (load) => {
  const real = await load<typeof import('@openheygen/providers')>(); const { sound: make } = await import('./browser.ts');
  // Like the local runner, this source learns its real limits only when it is asked.
  const limits = { maxChars: 5000, maxSeconds: 600 };
  const cloud: ProviderAdapter = {
    manifest: { id: 'cloud', name: 'Cloud', tagline: 'Test source.', location: 'remote', stages: ['voice', 'talking-photo', 'translate'], worksInBrowser: true, dataSent: 'Everything.', credentials: [{ key: 'apiKey', label: 'API key', secret: true, required: true }] },
    check: async () => ({ ok: true, message: 'Works.' }),
    prepare: async () => { fake.prepared++; limits.maxChars = 60; limits.maxSeconds = 5; },
    voice: {
      get maxChars() { return limits.maxChars; }, listVoices: async () => [{ id: 'v1', name: 'Robin' }], estimate: () => ({ usd: 0.01, note: '' }),
      speak: async ({ text }, ctx) => {
        fake.spoken.push(text); fake.keys.add(ctx.credentials.apiKey);
        // A test can leave the request open until it calls fake.finish.
        if (fake.hold) await new Promise<void>((resolve, reject) => { fake.finish = resolve; ctx.signal.addEventListener('abort', () => { fake.stopped = true; reject(ctx.signal.reason); }); });
        return { audio: make(4, text) };
      },
    },
    talkingPhoto: {
      minSeconds: 1, get maxSeconds() { return limits.maxSeconds; }, resolutions: ['480p', '720p'], estimate: () => ({ usd: 0.1, note: '' }),
      animate: async ({ durationSec }) => { fake.animated.push(durationSec); return { video: new Blob([`video ${fake.animated.length}`], { type: 'video/mp4' }) }; },
    },
    translate: { translate: async ({ texts, targetLanguage }) => ({ texts: texts.map((t) => `${targetLanguage}: ${t}`) }) },
  };
  const providers = [...real.providers, cloud];
  return { ...real, providers, getProvider: (id: string) => providers.find((p) => p.manifest.id === id) };
});

let store: StudioStore; let root: Root; let n = 0;
beforeEach(async () => {
  setUpBrowser(); localStorage.clear(); sessionStorage.clear(); document.body.innerHTML = '<div id="root"></div>';
  Object.assign(fake, { spoken: [], animated: [], prepared: 0, keys: new Set(), hold: false, stopped: false, finish: () => {} });
  store = await openStore(`flow-${n++}`);
});
afterEach(async () => { await act(async () => root.unmount()); });

async function open(path: string): Promise<void> {
  location.hash = `#/${path}`; root = createRoot(document.getElementById('root')!);
  await act(async () => root.render(<AppProvider store={store}><App /></AppProvider>));
}
async function until<T>(what: string, find: () => T | null | undefined | false | Promise<T | null | undefined | false>): Promise<T> {
  for (let i = 0; i < 400; i++) { const hit = await find(); if (hit) return hit; await act(async () => { await new Promise((r) => { setTimeout(r, 10); }); }); }
  throw new Error(`Never found: ${what}. On screen: ${document.body.textContent?.slice(0, 1500)}`);
}
const one = <T extends Element = HTMLElement>(css: string) => until<T>(css, () => document.querySelector<T>(css));
const nameOf = (e: Element) => e.getAttribute('aria-label') ?? e.textContent ?? '';
const named = (css: string, name: string | RegExp) => until(`${css} ${name}`, () => [...document.querySelectorAll<HTMLElement>(css)].find((e) => (typeof name === 'string' ? nameOf(e).trim() === name : name.test(nameOf(e)))));
const click = async (e: Element) => { expect((e as HTMLButtonElement).disabled ?? false).toBe(false); await act(async () => { (e as HTMLElement).click(); }); };
const press = async (name: string | RegExp) => click(await named('button', name));
async function type(e: Element, value: string): Promise<void> {
  const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement : e instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(e, value); e.dispatchEvent(new Event(e instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); });
}
async function choose(input: Element, file: Blob, name: string): Promise<void> {
  Object.defineProperty(input, 'files', { value: [new File([file], name, { type: file.type })], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
}
const project = async () => (await store.projects.list())[0]!;

async function createAvatar(): Promise<void> {
  await choose(await one('.mk input[type=file]'), new Blob(['photo'], { type: 'image/jpeg' }), 'me.jpg');
  await type(await one('.mk input[maxlength="80"]'), 'Ada');
  await click(await named('.mk label', 'This is me'));
  // Permission is a separate step, and saving waits for it.
  expect((await named('.mk button', 'Save avatar') as HTMLButtonElement).disabled).toBe(true);
  await click(await one('.mk input[type=checkbox]'));
  await press('Save avatar');
}

test('first visit: photo, consent, script, recording and a finished scene, with no AI source', async () => {
  await open('avatars?new=1'); await createAvatar();
  await press('New video with Ada');
  await type(await one('textarea.ed-text'), 'Hello there. This is my first video.');
  await choose(await one('input[aria-label="Upload audio"]'), sound(6), 'me.wav');
  // A voice needs the same answer as a face, before it is attached to anything.
  expect((await named('dialog button', 'Use this recording') as HTMLButtonElement).disabled).toBe(true); expect((await project()).scenes[0]!.audioAssetId).toBeNull();
  await click(await named('dialog label', 'This is my voice')); await click(await one('dialog input[type=checkbox]')); await press('Use this recording');
  await named('button', 'Remove the recording');
  const recording = (await store.assets.list()).find((a) => a.consent); expect(recording?.ownerId).toBe((await project()).id);
  await press('Generate'); await named('dialog b', 'Estimated cost: free');
  await press('Generate 1 scene'); await press('Export video'); // this browser cannot record, so it must say so
  await named('dialog [role=alert]', /cannot record video/);
  expect(document.querySelector('dialog')?.textContent).not.toMatch(/again \(/);

  const saved = await until('a saved take', async () => { const p = await project(); return p.scenes[0]!.take ? p : null; }); const scene = saved.scenes[0]!;
  expect(hasConsent((await store.avatars.get(scene.avatarId!))!)).toBe(true); expect(await isTakeCurrent(scene)).toBe(true);
  expect(scene.take).toMatchObject({ talkingPhotoProviderId: 'still-photo', durationSec: 6, segments: [{ audioAssetId: scene.audioAssetId, videoAssetId: null }] });
  expect(scene.take!.words.map((w) => w.text).join(' ')).toBe('Hello there. This is my first video.');
  expect(fake.spoken).toEqual([]); expect(fake.animated).toEqual([]);
});

test('a key entered in AI sources lasts for the tab, then makes a long script in parts that fit', async () => {
  await open('settings?stage=voice');
  await press('Advanced');
  for (const stage of ['voice', 'talking-photo']) await click(await until('the source', () => [...document.querySelectorAll(`#stage-${stage} label.pg-source`)].find((l) => l.textContent?.startsWith('Cloud'))));
  await type(await one('#stage-voice input[type=password]'), 'test-key');
  const inTab = () => sessionStorage.getItem('ov.keys.cloud'); const onDevice = () => localStorage.getItem('ov.keys.cloud');
  expect(inTab()).toContain('test-key'); expect(onDevice()).toBeNull();
  await click(await one('#stage-voice input[role=switch]')); expect(onDevice()).toContain('test-key'); expect(inTab()).toBeNull();
  await click(await one('#stage-voice input[role=switch]')); expect(inTab()).toContain('test-key'); expect(onDevice()).toBeNull();
  expect(JSON.stringify({ ...localStorage })).not.toContain('test-key');

  await act(async () => { location.hash = '#/avatars?new=1'; }); await createAvatar(); await press('New video with Ada');
  const script = 'This is the first sentence of a longer script. Here comes the second one, a little longer. And this is the third and last sentence.';
  await type(await one('textarea.ed-text'), script);
  await press('Pick a voice'); await press('Choose a voice'); await press('Robin');
  await press('Generate'); await press('Generate 1 scene'); await named('dialog button', /^Make scene 1 again/);

  expect(fake.prepared).toBeGreaterThan(0); expect(fake.spoken.length).toBeGreaterThan(1); expect(fake.spoken.every((t) => t.length <= 60)).toBe(true);
  expect(fake.spoken.join(' ')).toBe(script); expect(fake.animated).toEqual(fake.spoken.map(() => 4)); expect([...fake.keys]).toEqual(['test-key']);
  const first = await until('a saved take', async () => (await project()).scenes[0]!.take);
  expect(first.segments).toHaveLength(fake.spoken.length); expect(first.durationSec).toBe(fake.spoken.length * 4);
  expect(JSON.stringify(await store.projects.list()) + JSON.stringify(await store.assets.list())).not.toContain('test-key');

  // A finished scene can be made again, and only then is it paid for again.
  const calls = fake.spoken.length; await press('Make scene 1 again');
  const second = await until('a new take', async () => { const t = (await project()).scenes[0]!.take!; return t.createdAt !== first.createdAt && t; });
  expect(fake.spoken).toHaveLength(calls * 2); expect(second.inputHash).toBe(first.inputHash); expect(second.segments).not.toEqual(first.segments);
});

test('a template becomes a project, and the studio shortcut translates that project', async () => {
  localStorage.setItem('ov.settings', JSON.stringify({ sources: { translate: 'cloud' } })); sessionStorage.setItem('ov.keys.cloud', '{"apiKey":"k"}');
  await open('templates'); await press('See Recommended'); await press('Open the template Quick update'); await until('an enabled button', async () => !(await named('button', 'Use template') as HTMLButtonElement).disabled); await press('Use template');
  await one('textarea.ed-text'); const original = await project(); expect(original.scenes).toHaveLength(3);
  await press('Project menu'); await press('Make a translated copy');
  await named('[aria-label="Chosen project"] h2', 'Quick update'); expect(location.hash).toBe(`#/translate?project=${original.id}`);
  await press('Translate to: Choose languages'); await click(await until('Spanish in the list', () => [...document.querySelectorAll('.tr-langs label')].find((l) => l.textContent === 'Spanish')?.querySelector('input'))); vi.spyOn(window,'confirm').mockReturnValueOnce(true); await press('Translate 3 scenes'); await press('Create translated copy');
  const copy = await until('the copy', async () => (await store.projects.list()).find((p) => p.id !== original.id));
  expect(copy.title).toBe('Quick update (Spanish)'); expect(copy.scenes.map((s) => s.script)).toEqual(original.scenes.map((s) => `Spanish: ${s.script}`));
  expect(copy.scenes.every((s) => !s.take)).toBe(true); expect(copy.scenes[0]!.elements.map((e) => e.type)).toEqual(original.scenes[0]!.elements.map((e) => e.type));
  await until('the studio with the copy', () => location.hash === `#/studio/${copy.id}` && document.querySelector('textarea.ed-text'));
});

test('a project cannot send its script to a voice source the user did not choose', async () => {
  // The key is there, for animation. The voice source is another one, or none.
  localStorage.setItem('ov.settings', JSON.stringify({ sources: { 'talking-photo': 'cloud' } })); sessionStorage.setItem('ov.keys.cloud', '{"apiKey":"k"}');
  const photo = await store.addAsset({ kind: 'image', name: 'p', blob: new Blob(['photo'], { type: 'image/png' }) });
  await store.avatars.put({ id: 'a', name: 'Ada', photoAssetId: photo.id, consent: { basis: 'self', attestedAt: 1 }, createdAt: 1 });
  const made = createProject(); await store.projects.put({ ...made, scenes: [{ ...made.scenes[0]!, script: 'Private words.', avatarId: 'a', voice: { providerId: 'cloud', voiceId: 'v1', name: 'Robin', speed: 1, volume: 1 } }] });
  await open(`studio/${made.id}`); await one('textarea.ed-text'); await press('Generate');
  await named('dialog p', /"Robin" is not from your chosen voice source/); expect(document.querySelector('dialog')?.textContent).not.toMatch(/Generate 1 scene/);
  expect(document.querySelector('[aria-label="Hear a sample of Robin"]')).toBeNull(); expect(fake.spoken).toEqual([]);
});

test('the AI label is on until the user turns it off, and deleting a project deletes everything made for it', async () => {
  localStorage.setItem('ov.settings', JSON.stringify({ sources: { voice: 'cloud', 'talking-photo': 'cloud' } })); sessionStorage.setItem('ov.keys.cloud', '{"apiKey":"k"}');
  const photo = await store.addAsset({ kind: 'image', name: 'p', blob: new Blob(['photo'], { type: 'image/png' }) });
  await store.avatars.put({ id: 'a', name: 'Ada', photoAssetId: photo.id, consent: { basis: 'self', attestedAt: 1 }, createdAt: 1 });
  const made = createProject(); await store.projects.put({ ...made, scenes: [{ ...made.scenes[0]!, script: 'Short words.', avatarId: 'a', voice: { providerId: 'cloud', voiceId: 'v1', name: 'Robin', speed: 1, volume: 1 } }] });
  await open(`studio/${made.id}`); await one('textarea.ed-text'); await press('Generate'); await press('Generate 1 scene');
  const label = await one<HTMLInputElement>('.ed-label-switch input'); expect(label.checked).toBe(true); await click(label);
  await until('the choice to be saved', async () => (await project()).aiLabel === false);
  await press(/^Make scene 1 again/); await until('two versions', async () => (await store.assets.list()).filter((a) => a.ownerId === made.id).length === 4);
  await named('dialog button', /^Make scene 1 again/);
  const last = await until('the second version to be saved', async () => { const p = await project(); return p.scenes[0]!.take?.redo ? p : null; });
  // The first version is in no scene any more, and still has to go.
  await store.projects.remove(last.id); await removeUnusedAssets(store, projectAssetIds(last), last.id);
  expect((await store.assets.list()).map((x) => x.id)).toEqual([photo.id]);
});

test('a paid request that the first release left unfinished is not sent again without asking', async () => {
  localStorage.setItem('ov.settings', JSON.stringify({ sources: { voice: 'cloud', 'talking-photo': 'cloud' } })); sessionStorage.setItem('ov.keys.cloud', '{"apiKey":"k"}');
  const photo = await store.addAsset({ kind: 'image', name: 'p', blob: new Blob(['photo'], { type: 'image/png' }) });
  await store.avatars.put({ id: 'a', name: 'Ada', photoAssetId: photo.id, consent: { basis: 'self', attestedAt: 1 }, createdAt: 1 });
  const made = createProject(); await store.projects.put({ ...made, scenes: [{ ...made.scenes[0]!, script: 'Short words.', avatarId: 'a', voice: { providerId: 'cloud', voiceId: 'v1', name: 'Robin', speed: 1, volume: 1 } }] });
  localStorage.setItem('ov.inflight.v1', JSON.stringify([{ projectId: made.id, sceneId: made.scenes[0]!.id, sceneIndex: 0, inputHash: 'old', providers: ['Cloud'], cost: 'About $0.11', startedAt: 1 }]));
  await open(`studio/${made.id}`); await one('textarea.ed-text'); await press('Generate'); await named('dialog p', /already have been sent to Cloud/);
  await press('Generate 1 scene'); await named('dialog p', /already have been sent to Cloud/); expect(fake.spoken).toEqual([]);
  await press(/^Send again/); await until('the take', async () => (await project()).scenes[0]!.take);
  expect(fake.spoken).toHaveLength(1); expect(localStorage.getItem('ov.inflight.v1')).toBeNull();
});

test('a pause places the cursor before a new selection can be overwritten by a later frame', async () => {
  const made = createProject();
  const words = 'A green apple grows on a branch.';
  await store.projects.put({ ...made, scenes: [{ ...made.scenes[0]!, script: words }] });
  await open(`studio/${made.id}`);
  const field = await one<HTMLTextAreaElement>('textarea.ed-text');
  await act(async () => {
    field.focus();
    field.setSelectionRange(7, 7);
    field.blur();
  });
  const frames: FrameRequestCallback[] = [];
  const schedule = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(frame => frames.push(frame));
  try {
    await press('Add a pause');
    expect(field.value).toBe('A green… apple grows on a branch.');
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([9, 9]);
    field.select();
    await act(async () => { frames.splice(0).forEach(frame => frame(performance.now())); });
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
  } finally {
    schedule.mockRestore();
  }
});
test('a template layout replaces text and shapes, and keeps the pictures of the scene', async () => {
  const made = createProject('16:9', 'Layouts');
  const picture = { id: 'logo', type: 'image' as const, name: 'Logo', assetId: 'a1', x: 0.8, y: 0.05, w: 0.14, h: 0.2, from: 0.5, to: 1 };
  const old = { id: 'old', type: 'shape' as const, shape: 'rect' as const, name: 'Old block', color: '#000000', x: 0, y: 0, w: 0.5, h: 0.5, from: 0, to: 1 };
  made.scenes[0]!.elements = [picture, old];
  await store.projects.put(made);
  await open(`studio/${made.id}`);
  await click(await one('#ed-tool-templates'));
  await click(await named('button', 'Apply Quick update, layout 1'));
  const elements = await until('the layout saved', async () => { const e = (await project()).scenes[0]!.elements; return e.some((x) => x.id === 'old') ? null : e; });
  expect(elements.map((e) => e.type)).toEqual(['shape', 'text', 'text', 'image']);
  expect(elements.at(-1)).toEqual(picture);
});

const question = () => [...document.querySelectorAll('h2')].find((h) => h.textContent === 'Leave while work is running?');
const back = () => act(async () => { history.back(); });
/** Opens the studio from the projects page and leaves one voice request waiting. Returns the studio address. */
async function startHeldVoice(): Promise<string> {
  fake.hold = true;
  localStorage.setItem('ov.settings', JSON.stringify({ sources: { voice: 'cloud', 'talking-photo': 'cloud' } })); sessionStorage.setItem('ov.keys.cloud', '{"apiKey":"k"}');
  const photo = await store.addAsset({ kind: 'image', name: 'p', blob: new Blob(['photo'], { type: 'image/png' }) });
  await store.avatars.put({ id: 'a', name: 'Ada', photoAssetId: photo.id, consent: { basis: 'self', attestedAt: 1 }, createdAt: 1 });
  const made = createProject(); await store.projects.put({ ...made, scenes: [{ ...made.scenes[0]!, script: 'Short words.', avatarId: 'a', voice: { providerId: 'cloud', voiceId: 'v1', name: 'Robin', speed: 1, volume: 1 } }] });
  await open('projects');
  await act(async () => { location.hash = `#/studio/${made.id}`; });
  await one('textarea.ed-text'); await press('Generate'); await press('Generate 1 scene');
  await until('the voice request', () => fake.spoken.length === 1);
  return location.hash;
}

test('browser Back asks before it stops running work', async () => {
  const studio = await startHeldVoice();
  await back(); await until('the question', question);
  expect(location.hash).toBe(studio); expect(document.querySelector('.ed')).not.toBeNull(); expect(fake.stopped).toBe(false);
  await press('Stay here'); expect(fake.stopped).toBe(false);
  await back(); await until('the question again', question);
  await press('Stop and leave');
  await until('the projects page', () => location.hash === '#/projects' && !document.querySelector('.ed'));
  expect(fake.stopped).toBe(true); expect(question()).toBeUndefined();
});

test('work that finishes while the question is open is kept, and Back then leaves', async () => {
  await startHeldVoice();
  await back(); await until('the question', question);
  await act(async () => fake.finish());
  await until('the take and an idle button', async () => (await project()).scenes[0]!.take && document.querySelector('.ed-generate')?.textContent === 'Generate');
  await press('Stay here'); await back();
  await until('the projects page', () => location.hash === '#/projects' && !document.querySelector('.ed'));
  expect(question()).toBeUndefined(); expect((await project()).scenes[0]!.take).toBeTruthy();
});
