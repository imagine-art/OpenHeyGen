// @vitest-environment jsdom
/** The library pages with real storage. Only the browser gaps and the translation and voice sources are stand-ins. */
import 'fake-indexeddb/auto';
import type { ProviderAdapter } from '@openheygen/contracts';
import { openStore, type StudioStore } from '@openheygen/studio-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { AppProvider } from '../../services.tsx';
import { App } from '../../shell/app.tsx';
import { setUpBrowser } from '../../test/browser.ts';
import { draftProject } from '../common/projects.ts';

const requests=vi.hoisted(()=>[] as string[]); const spokenIn=vi.hoisted(()=>[] as (string|undefined)[]); const spoken = vi.hoisted(() => [] as string[]);
vi.mock('@openheygen/providers', async (load) => {
  const real = await load<typeof import('@openheygen/providers')>();
  const cloud: ProviderAdapter = {
    manifest: { id: 'cloud', name: 'Cloud', tagline: 'Test source.', location: 'remote', stages: ['translate'], worksInBrowser: true, dataSent: 'Everything.', credentials: [{ key: 'apiKey', label: 'API key', secret: true, required: true }] },
    check: async () => ({ ok: true, message: 'Works.' }),
    translate: { translate: async ({ texts, sourceLanguage, targetLanguage }) => { requests.push(targetLanguage); spokenIn.push(sourceLanguage); if (targetLanguage === 'Thai' && requests.filter(l=>l==='Thai').length===1) throw new Error('Thai is not possible.'); return { texts: texts.map((t) => `${targetLanguage}: ${t}`) }; } },
  };
  const talk: ProviderAdapter = {
    manifest: { ...cloud.manifest, id: 'talk', name: 'Talk', stages: ['voice'], dataSent: 'The sample text.' }, check: cloud.check,
    voice: {
      maxChars: 5000, estimate: () => ({ usd: 0.01, note: 'per sample' }),
      listVoices: async () => [{ id: 'nova', name: 'Nova', previewUrl: 'https://example.test/nova.mp3' }, { id: 'sol', name: 'Sol' }],
      speak: async ({ voiceId }) => { spoken.push(voiceId); return { audio: new Blob(['sec=1;']) }; },
    },
  };
  const providers = [...real.providers, cloud, talk]; return { ...real, providers, getProvider: (id: string) => providers.find((p) => p.manifest.id === id) };
});

let store: StudioStore; let root: Root; let n = 0;
beforeEach(async () => { requests.length=0; spokenIn.length=0; setUpBrowser(); localStorage.clear(); sessionStorage.clear(); document.body.innerHTML = '<div id="root"></div>'; store = await openStore(`library-pages-${n++}`); });
afterEach(async () => { await act(async () => root.unmount()); });
async function open(path: string): Promise<void> { location.hash = `#/${path}`; root = createRoot(document.getElementById('root')!); await act(async () => root.render(<AppProvider store={store}><App /></AppProvider>)); }
async function until<T>(what: string, find: () => T | null | undefined | false | Promise<T | null | undefined | false>): Promise<T> {
  for (let i = 0; i < 300; i++) { const hit = await find(); if (hit) return hit; await act(async () => { await new Promise((r) => { setTimeout(r, 10); }); }); }
  throw new Error(`Never found: ${what}. On screen: ${document.body.textContent?.slice(0, 1500)}`);
}
const named = (css: string, name: string) => until(`${css} ${name}`, () => [...document.querySelectorAll<HTMLElement>(css)].find((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim() === name));
/** A press gives the button the focus first, as in a browser. click() alone does not. */
const click = async (e: HTMLElement) => { await until('a button that is ready', () => !(e as HTMLButtonElement).disabled); await act(async () => { e.focus(); e.click(); }); };
const press = async (name: string) => click(await named('button', name));
const type = (e: HTMLInputElement | HTMLTextAreaElement, text: string) => act(async () => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value')!.set!.call(e, text); e.dispatchEvent(new Event('input', { bubbles: true })); });
const focused = (name: string) => until(`the focus on ${name}`, () => { const e = document.activeElement; return (e?.getAttribute('aria-label') ?? e?.textContent) === name; });
const add = async (title: string, more = {}) => { const p = { ...draftProject({ title, scripts: ['Hello.'] }), ...more }; await store.projects.put(p); return p; };

test('ticked projects go to a folder and to the trash, and both can be undone', async () => {
  localStorage.setItem('ov.folders', JSON.stringify([{ id: 'f', name: 'Spring', parentId: null, createdAt: 1 }]));
  const a = await add('One'); const b = await add('Two'); const get = async (id: string) => (await store.projects.get(id))!;
  await open('projects'); const tick = async () => { for (const box of await until('two ticks', () => { const all = [...document.querySelectorAll<HTMLElement>('.lc-grid input[type=checkbox]')]; return all.length === 2 && all; })) await click(box); };
  await tick(); await press('Move the selected projects'); await press('Spring');
  await until('both in the folder', async () => (await get(a.id)).folderId === 'f' && (await get(b.id)).folderId === 'f');
  await press('Undo'); await until('both back', async () => !(await get(a.id)).folderId && !(await get(b.id)).folderId);
  await tick(); await press('Move the selected projects to the trash');
  await until('both in the trash', async () => (await get(a.id)).trashedAt && (await get(b.id)).trashedAt); await until('none on the page', () => !document.querySelector('.lc-grid'));
  await press('Undo'); await until('both restored', async () => !(await get(a.id)).trashedAt && !(await get(b.id)).trashedAt);
});

test('the trash restores one project, and asks before it deletes', async () => {
  const back = await add('Bring back', { trashedAt: 5 }); const gone = await add('Let go', { trashedAt: 6 }); await add('Not here');
  await open('trash'); await named('button', 'Restore Bring back'); expect(document.querySelector('.lc-grid')!.textContent).not.toContain('Not here');
  await press('Restore Bring back'); await until('restored', async () => !(await store.projects.get(back.id))!.trashedAt);
  await press('Delete Let go for ever'); await named('dialog button', 'Keep'); expect(await store.projects.get(gone.id)).toBeDefined();
  await press('Delete for ever'); await until('deleted', async () => !(await store.projects.get(gone.id))); expect(await store.projects.list()).toHaveLength(2);
});

test('several languages become several copies, and one that fails does not cost the others', async () => {
  localStorage.setItem('ov.settings', JSON.stringify({ sources: { translate: 'cloud' } })); sessionStorage.setItem('ov.keys.cloud', '{"apiKey":"k"}');
  const original = await add('Tour'); await open(`translate?project=${original.id}`);
  const pick = async (label: string) => click(await until(`language ${label}`, () => [...document.querySelectorAll('.tr-langs label')].find((l) => l.textContent === label)?.querySelector('input')));
  await press('Translate to: Choose languages'); await pick('Dutch'); await pick('Spanish'); await pick('Thai');
  const accept=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  await press('Translate 1 scene');expect(accept).toHaveBeenCalledWith(expect.stringContaining('Cloud'));expect(document.querySelector('.tr-review')).toBeNull();
  await press('Translate 1 scene'); await until('the reason', () => document.body.textContent!.includes('Thai is not possible.'));
  await press('Create 2 translated copies');
  const copies = await until('two copies', async () => { const all = (await store.projects.list()).filter((p) => p.id !== original.id); return all.length === 2 && all; });
  expect(copies.map((p) => [p.title, p.scenes[0]!.script]).sort()).toEqual([['Tour (Dutch)', 'Dutch: Hello.'], ['Tour (Spanish)', 'Spanish: Hello.']]); await until('the projects page', () => location.hash === '#/projects');
});

test('a brand style becomes a system of its own', async () => {
  await open('brand/new'); await press('Start from Pine desk');
  const kit = await until('the system', async () => (await store.brandKits.list())[0]); expect(kit).toMatchObject({ name: 'Pine desk', logoAssetId: null }); await until('its page', () => location.hash === `#/brand/${kit.id}`);
  await press('Remove panel background'); await until('one colour less', async () => (await store.brandKits.get(kit.id))!.colors.length === kit.colors.length - 1);
  await press('Undo'); await until('all colours', async () => (await store.brandKits.get(kit.id))!.colors.length === kit.colors.length);
});

test('undoing a removed colour keeps what was changed after it', async () => {
  await store.brandKits.put({ id: 'kit', name: 'Before', colors: ['#111111', '#222222', '#333333'], logoAssetId: null, createdAt: 1 });
  const kit = async () => (await store.brandKits.get('kit'))!;
  await open('brand/kit'); await press('Remove main text'); await named('button', 'Undo'); expect((await kit()).colors).toHaveLength(2);
  await press('Before, rename'); await type(await until('the name', () => document.querySelector<HTMLInputElement>('.by-head input')), 'After'); await press('Save name');
  await until('the new name', async () => (await kit()).name === 'After'); await focused('After, rename');
  await press('Undo'); await until('all colours', async () => (await kit()).colors.length === 3); expect(await kit()).toMatchObject({ name: 'After', colors: ['#111111', '#222222', '#333333'] });
});

test('the focus stays in the list when a project goes away', async () => {
  await add('One'); await open('projects'); (await named('button', 'New folder')).focus(); await press('New folder'); await press('Cancel'); await focused('New folder');
  const more = await named('button', 'More for One'); more.focus(); await click(more); await press('Move to trash'); await focused('Undo');
  await press('Undo'); await focused('Open One');
});

test('no window on the avatar page puts a form inside a form', async () => {
  await open('avatar'); await click(await until('the plus tile', () => document.querySelector<HTMLElement>('.av-add'))); await press('Avatar'); await press('Add a portrait');
  await until('the questions for a new avatar', () => document.querySelector('dialog[open] form')); expect(document.querySelector('form form')).toBeNull();
});

test('batch mode names a script it cannot save, and saves nothing', async () => {
  await open('batch'); await press('Add a script'); await type(await until('the text', () => document.querySelector<HTMLTextAreaElement>('.bt-body textarea')), 'Hello.');
  await press('Save as projects'); await until('the reason', () => document.body.textContent!.includes('Script 2 has no avatar.')); expect(await store.projects.list()).toHaveLength(0);
});

/** Batch mode with a voice source and two avatars, each with a voice of its own. */
async function openBatch(): Promise<void> {
  spoken.length = 0; localStorage.setItem('ov.settings', JSON.stringify({ sources: { voice: 'talk' } })); sessionStorage.setItem('ov.keys.talk', '{"apiKey":"k"}');
  for (const [id, name, voiceId] of [['a', 'Ada', 'nova'], ['b', 'Bea', 'sol']] as const)
    await store.avatars.put({ id, name, photoAssetId: 'none', consent: { basis: 'self', attestedAt: 1 }, createdAt: id === 'a' ? 2 : 1, voice: { providerId: 'talk', voiceId, name: voiceId, speed: 1, volume: 1 } });
  await open('batch');
}

test('batch mode saves every avatar with its own voice', async () => {
  await openBatch(); await named('button', 'Play the voice of Bea'); await type(await until('the text', () => document.querySelector<HTMLTextAreaElement>('.bt-body textarea')), 'Hello.\n\nGoodbye.');
  await press('Save as projects');
  const saved = await until('two projects', async () => { const all = await store.projects.list(); return all.length === 2 && all; });
  expect(Object.fromEntries(saved.map((p) => [p.title, p.scenes.map((s) => s.voice?.voiceId)]))).toEqual({ 'Batch: script 1, Ada': ['nova', 'nova'], 'Batch: script 1, Bea': ['sol', 'sol'] });
});

test('batch mode plays the free sample of a voice, and asks before it pays for one', async () => {
  onTestFinished(() => { vi.restoreAllMocks(); });
  const sources: string[] = []; vi.spyOn(HTMLMediaElement.prototype, 'src', 'set').mockImplementation((url) => { sources.push(url); });
  const accept = vi.spyOn(window, 'confirm').mockReturnValue(false);
  await openBatch(); await press('Play the voice of Ada'); await until('the sound', () => sources.length);
  expect(sources).toEqual(['https://example.test/nova.mp3']); expect(accept).not.toHaveBeenCalled(); expect(spoken).toEqual([]);
  await press('Play the voice of Bea'); await until('the question', () => accept.mock.calls.length);
  expect(accept).toHaveBeenCalledWith(expect.stringContaining('Talk')); expect(spoken).toEqual([]);
});

test('a slider is called by its label and says its value the way it is shown', async () => {
  const { id } = await add('One'); await open(`studio/${id}`); await press('Preview volume, 100%');
  const slider = await until('the slider', () => document.querySelector('input[type=range][aria-label="Preview volume"]')); expect(slider.getAttribute('aria-valuetext')).toBe('100%');
});

test('review controls save a timed comment and reactions for one export', async () => {
  const asset = await store.addAsset({ kind:'video', name:'Movie', blob:new Blob(['movie'], { type:'video/mp4' }) });
  await store.exports.put({ id:'v', assetId:asset.id, projectId:'', title:'Movie', createdAt:1, durationSec:5, mimeType:'video/mp4' });
  await open('watch/v'); await press('Like');
  const player = await until('video', () => document.querySelector('video'));
  player.currentTime = 3; await press('Comment');
  const field = await until('comment box', () => document.querySelector('dialog[open] textarea') as HTMLTextAreaElement);
  await type(field, 'Cut here'); await click(document.querySelector('dialog[open] button[type=submit]')!);
  expect(JSON.parse(localStorage.getItem('ov.review.v')!)).toMatchObject({reactions:['👍'], comments:[{at:3, text:'Cut here'}]});
  await press('Remove comment'); expect(JSON.parse(localStorage.getItem('ov.review.v')!).comments).toHaveLength(0);
});

test('code access is opt-in and a saved API reference is revoked when disabled', async () => {
  const project = await add('Tour');
  await open('projects?code=1');
  const browser = window as Window & { openHeyGen?: { projects(): Promise<unknown[]> } };
  expect(browser.openHeyGen).toBeUndefined();
  await press('Enable browser API');
  const handle = browser.openHeyGen!;
  expect(await handle.projects()).toEqual([{id:project.id, title:'Tour'}]);
  await press('Disable browser API');
  expect(browser.openHeyGen).toBeUndefined();
  await expect(handle.projects()).rejects.toThrow();
});

const chooseTargets = async (...targets:string[]) => {
  await press('Translate to: Choose languages');
  for(const language of targets) {
    await click(await until(language, () => [...document.querySelectorAll('.tr-langs label')].find(l=>l.textContent===language)?.querySelector('input')));
  }
};
const translationField = (index=0) => until('translation field',()=>document.querySelector<HTMLTextAreaElement>('#translation-line-'+index));

test('a source language that is not in the list can be typed, and reaches the translation source',async()=>{
  localStorage.setItem('ov.settings', JSON.stringify({sources:{translate:'cloud'}}));
  sessionStorage.setItem('ov.keys.cloud','{"apiKey":"k"}');
  vi.spyOn(window,'confirm').mockReturnValue(true);
  const p=await add('Benvinguts');
  await open('translate?project='+p.id);
  await chooseTargets('Dutch');
  await press('Source video language: Auto-detect');
  await type(await until('the search',()=>document.querySelector<HTMLInputElement>('.tr-langs input[type=search]')),'  Catalan ');
  await press('Use "Catalan"');
  await focused('Source video language: Catalan');
  await press('Translate 1 scene');
  await translationField();
  expect(spokenIn).toEqual(['Catalan']);
  expect((await named('button','Source video language: Catalan') as HTMLButtonElement).disabled).toBe(true);
});

test('retry translates only the failed language and keeps reviewer edits after a settings visit',async()=>{
  localStorage.setItem('ov.settings', JSON.stringify({sources:{translate:'cloud'}}));
  sessionStorage.setItem('ov.keys.cloud','{"apiKey":"k"}');
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  const p=await add('Welcome');
  await open('translate?project='+p.id);
  await chooseTargets('Dutch','Thai');
  await press('Translate 1 scene');
  await until('provider failure',()=>document.body.textContent?.includes('Thai is not possible.'));
  await type(await translationField(),'Welkom');
  await act(async()=>{location.hash='#/settings'});
  await until('left translation',()=>!document.querySelector('.tr-review'));
  await act(async()=>{location.hash='#/translate?project='+p.id});
  expect((await translationField()).value).toBe('Welkom');
  await press('Translate 1 scene');
  await named('button','Create 2 translated copies');
  expect(requests).toEqual(['Dutch','Thai','Thai']);
  expect(confirm.mock.calls.at(-1)?.[0]).not.toContain('Dutch');
  expect((await translationField()).value).toBe('Welkom');
  confirm.mockRestore();
});

test('partial storage failure removes saved languages before retry',async()=>{
  const p=await add('Course');
  await open('translate?project='+p.id);
  await chooseTargets('Dutch','Spanish');
  await press('Start');
  await type(await translationField(),'Hallo');
  await press('Spanish');
  await type(await translationField(),'Hola');
  const put=store.projects.put.bind(store.projects);
  vi.spyOn(store.projects,'put').mockImplementationOnce(put).mockRejectedValueOnce(new Error('Storage full'));
  await press('Create 2 translated copies');
  await until('save failure',()=>document.body.textContent?.includes('Storage full'));
  expect((await translationField()).value).toBe('Hola');
  await press('Create translated copy');
  await until('saved copy',()=>location.hash.startsWith('#/studio/'));
  expect((await store.projects.list()).map(p=>p.title).sort()).toEqual(['Course','Course (Dutch)','Course (Spanish)']);
});

test('manual translations enforce all fields and copy reviewed layer text without altering the project',async()=>{
  const p=await add('Slides');
  p.scenes[0]!.elements.push({ id:'title',name:'Title',type:'text',text:'Welcome',color:'#000',size:40,weight:600,align:'left',x:0,y:0,w:.5,h:.1,from:0,to:1 });
  await store.projects.put(p);
  await open('translate?project='+p.id);
  await click((await named('label','Include on-screen text')).querySelector('input')!);
  await chooseTargets('Spanish');
  await press('Start');
  await type(await translationField(),'Hola');
  expect((await named('button','Create translated copy')).hasAttribute('disabled')).toBe(true);
  await type(await translationField(1),'Bienvenido');
  await press('Create translated copy');
  const copy=await until('the translated project',async()=>(await store.projects.list()).find(x=>x.id!==p.id));
  expect(copy.scenes[0]).toMatchObject({script:'Hola',elements:[{text:'Bienvenido'}]});
  expect((await store.projects.get(p.id))!.scenes[0]!.elements[0]).toMatchObject({text:'Welcome'});
});

test('saving checks the project revision even when another editor changed it without notifying this page',async()=>{
  const p=await add('Course');
  await open('translate?project='+p.id);
  await chooseTargets('Spanish');
  await press('Start');
  await type(await translationField(),'Hola');
  vi.spyOn(store.projects,'get').mockResolvedValueOnce({...p,updatedAt:p.updatedAt+1});
  await press('Create translated copy');
  await until('revision warning',()=>document.body.textContent?.includes('The original project changed'));
  expect(await store.projects.list()).toHaveLength(1);
});
test('undoing a folder delete keeps the folders made and renamed since', async () => {
  localStorage.setItem('ov.folders', JSON.stringify([{ id: 'f', name: 'Spring', parentId: null, createdAt: 1 }, { id: 'in', name: 'Drafts', parentId: 'f', createdAt: 2 }]));
  const a = await add('One', { folderId: 'f' });
  const folders = () => (JSON.parse(localStorage.getItem('ov.folders')!) as Array<{ name: string; parentId: string | null }>).map((f) => [f.name, f.parentId]).sort();
  await open('projects'); await click(await named('button', 'More for Spring')); await press('Delete folder'); await named('button', 'Undo');
  await press('New folder'); await type(await until('the name', () => document.querySelector<HTMLInputElement>('.pr-folder input')), 'Summer'); await press('Save name');
  await until('the new folder', () => folders().length === 2);
  await press('Undo');
  await until('the project back in its folder', async () => (await store.projects.get(a.id))!.folderId === 'f');
  expect(folders()).toEqual([['Drafts', 'f'], ['Spring', null], ['Summer', null]]);
});
