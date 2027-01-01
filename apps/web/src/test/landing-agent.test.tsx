// @vitest-environment jsdom
/** The public page at the bare address, and the video agent it hands its prompt to. */
import 'fake-indexeddb/auto';
import { existsSync } from 'node:fs';
import type { ProviderAdapter } from '@openheygen/contracts';
import { createProject, openStore, type StudioStore } from '@openheygen/studio-core';
import { act } from 'react';
import { createRoot, type Root as ReactRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { screenPath, screens } from '../pages/platform/routes.ts';
import { features } from '../features.ts';
import { Root } from '../root.tsx';
import { AppProvider } from '../services.tsx';
import { setUpBrowser } from './browser.ts';

const fake = vi.hoisted(() => ({ asked: [] as Array<{ instruction: string; targetSeconds?: number }>, scenes: [] as string[] }));
vi.mock('@openheygen/providers', async (load) => {
  const real = await load<typeof import('@openheygen/providers')>();
  const writer: ProviderAdapter = {
    manifest: { id: 'writer', name: 'Writer', tagline: 'Test source.', location: 'remote', stages: ['script'], worksInBrowser: true, dataSent: 'Your brief.', credentials: [{ key: 'apiKey', label: 'API key', secret: true, required: true }] },
    check: async () => ({ ok: true, message: 'Works.' }),
    script: { write: async (request) => { fake.asked.push(request); return { scenes: fake.scenes }; } },
  };
  const speaker: ProviderAdapter = { ...writer, manifest: { ...writer.manifest, id: 'speaker', name: 'Speaker', stages: ['voice'] }, voice: { maxChars: 5000, listVoices: async () => [], estimate: () => ({ usd: 0, note: '' }), speak: async () => { throw new Error('Not used here.'); } } };
  const providers = [...real.providers, writer, speaker];
  return { ...real, providers, getProvider: (id: string) => providers.find((p) => p.manifest.id === id) };
});

let store: StudioStore; let root: ReactRoot; let n = 0; const errors = vi.spyOn(console, 'error');
beforeEach(async () => {
  setUpBrowser(); localStorage.clear(); sessionStorage.clear(); errors.mockClear(); document.body.innerHTML = '<div id="root"></div>'; delete document.documentElement.dataset.theme;
  Object.assign(fake, { asked: [], scenes: [] }); store = await openStore(`landing-${n++}`);
});
afterEach(async () => { vi.restoreAllMocks(); await act(async () => root.unmount()); });

async function open(hash: string): Promise<void> {
  location.hash = hash; root = createRoot(document.getElementById('root')!);
  await act(async () => root.render(<AppProvider store={store}><Root /></AppProvider>));
}
async function until<T>(what: string, find: () => T | null | undefined | false | Promise<T | null | undefined | false>): Promise<T> {
  for (let i = 0; i < 400; i++) { const hit = await find(); if (hit) return hit; await act(async () => { await new Promise((r) => { setTimeout(r, 10); }); }); }
  throw new Error(`Never found: ${what} on ${location.hash}. On screen: ${document.body.textContent?.slice(0, 1000)}`);
}
const one = <T extends Element = HTMLElement>(css: string) => until<T>(css, () => document.querySelector<T>(css));
const press = async (name: string) => { const b = await until(`button ${name}`, () => [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim() === name)); expect(b.disabled).toBe(false); await act(async () => b.click()); };
async function type(e: Element, value: string): Promise<void> {
  const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement : e instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(e, value); e.dispatchEvent(new Event(e instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); });
}
const scripts = () => [...document.querySelectorAll<HTMLTextAreaElement>('.ag-plan textarea')].map((t) => t.value);
const saved = () => until('the project', async () => (await store.projects.list())[0]);
const useWriter = () => { vi.spyOn(window,'confirm').mockReturnValue(true); localStorage.setItem('ov.settings', JSON.stringify({ sources: { script: 'writer' } })); sessionStorage.setItem('ov.keys.writer', '{"apiKey":"k"}'); };

test('the portrait previews require permission before saving a presenter', async () => {
  await open('');
  await one('.hg-cast');
  expect(document.querySelector('.hg-quick-start a[href="#/avatars?new=video"]')?.textContent).toBe('Animate a portrait');
  await press('Choose Amara as presenter');
  expect((await one('.hg-starter img')).getAttribute('src')).toBe('./presenters/amara.avif');
  expect((await one<HTMLButtonElement>('.hg-starter button[type="button"]:last-child')).disabled).toBe(true);
  expect(await store.avatars.list()).toHaveLength(0);
});

test('the bare address is the public page, always light, and the app takes over with the chosen theme', async () => {
  localStorage.setItem('ov.settings', JSON.stringify({ theme: 'dark' })); await open('');
  expect((await one('.hg-page h1')).textContent).toBe('Write a script. Pick a presenter.'); expect(document.title).toMatch(/^OpenHeyGen: /);
  expect(document.documentElement.dataset.theme).toBe('light'); expect(document.querySelector('.hg-logo img')?.getAttribute('src')).toBe('./icon.svg');
  await act(async () => { location.hash = '#/home'; }); await one('.sh-app[data-page=home]'); await until('the dark theme', () => document.documentElement.dataset.theme === 'dark');
  await act(async () => { location.hash = '#/'; }); await one('.hg-page'); expect(document.documentElement.dataset.theme).toBe('light'); expect(errors.mock.calls).toEqual([]);
});

test('the public header and footer use the same brand mark', async () => {
  await open('#/');
  const header = await one<HTMLImageElement>('header .hg-logo img');
  const footer = await one<HTMLImageElement>('footer .hg-footer-bot img');
  expect(header.getAttribute('src')).toBe('./icon.svg');
  expect(footer.getAttribute('src')).toBe(header.getAttribute('src'));
});

test('the workspace and editor share the brand mark and the Ask Vee button', async () => {
  async function checkAsk() {
    const ask = await one('button[aria-label="Ask Vee"]');
    expect(ask.querySelector('svg')).not.toBeNull();
  }
  const project = createProject(); await store.projects.put(project);
  await open('#/home');
  expect((await one('.sh-tile[data-section="home"]')).querySelector('svg')).not.toBeNull();
  const ask = await one('button[aria-label="Ask Vee"]');
  expect(ask.getAttribute('aria-haspopup')).toBe('dialog');
  await checkAsk();
  await act(async () => { location.hash = `#/studio/${project.id}`; });
  expect((await one('.ed-back')).querySelector('svg')).not.toBeNull();
  await checkAsk();
});

test('a touch on the menu does not open it by hover, and the click still opens it', async () => {
  await open('#/');
  const platform = await until('the Platform menu button', () => [...document.querySelectorAll<HTMLButtonElement>('.hg-nav-btn')].find((b) => b.textContent?.trim() === 'Platform'));
  await act(async () => { platform.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, pointerType: 'touch' })); });
  expect(platform.getAttribute('aria-expanded')).toBe('false');
  expect(document.querySelector('.hg-mega')).toBeNull();
  await press('Platform');
  expect(platform.getAttribute('aria-expanded')).toBe('true');
  expect(document.querySelector('.hg-mega')).not.toBeNull();
});

test('every link of the public page leads to a page or a file that exists, and it says who it is not', async () => {
  await open('#/'); await one('.hg-page'); const links = new Set<string>(); const pages = features.map((f) => f.page);
  const collect = () => document.querySelectorAll('a[href]').forEach((a) => links.add(a.getAttribute('href')!));
  collect(); for (const menu of ['Platform', 'Project ideas', 'Developer links', 'Resources', 'Open menu']) { await press(menu); collect(); }
  for (const href of links) {
    const page = /^#\/([\w-]*)/.exec(href)?.[1]; const file = /\/blob\/main\/([^#]+)/.exec(href)?.[1];
    if(page === 'tool') expect(Object.keys(screens).map(screenPath)).toContain(href);
    else if (page === 'platform') expect(Object.keys(screens), href).toContain(href.split('/')[2]);
    else if (page) expect(pages, href).toContain(page); if (file) expect(existsSync(file), href).toBe(true); if (!href.startsWith('#')) expect(href).toMatch(/^https:\/\/github\.com\/imagine-art\/OpenHeyGen/);
  }
  expect(links.size).toBeGreaterThan(20); expect(document.querySelector('footer')!.textContent).toContain('Not affiliated with HeyGen');
  for (const img of document.querySelectorAll('.hg-page img')) expect(existsSync(`apps/web/public/${img.getAttribute('src')}`), img.outerHTML).toBe(true);
});

test('the prompt of the public page arrives at the agent, which divides it without a source and sends nothing', async () => {
  await open('#/'); await type(await one('#hg-hero-prompt'), 'Welcome to the team.\n\nHere is your first day.');
  await press('Aspect ratio: Auto'); await press('9:16 · Portrait'); await press('Plan my video');
  const brief = await one<HTMLTextAreaElement>('.ag-card textarea'); expect(brief.value).toBe('Welcome to the team.\n\nHere is your first day.'); expect(location.hash).toBe('#/agent');
  await press('Draft scenes'); await one('.ag-plan'); expect(scripts()).toEqual(['Welcome to the team.', 'Here is your first day.']); expect(fake.asked).toEqual([]); expect(document.activeElement?.id).toBe('ag-plan');
  await press('Move scene 2 up'); await press('Add a scene'); await type(document.querySelectorAll('.ag-plan textarea')[2]!, 'See you soon.'); await press('Remove scene 2');
  expect(scripts()).toEqual(['Here is your first day.', 'See you soon.']); await press('Open in the studio');
  const project = await saved(); expect(project).toMatchObject({ title: 'Welcome to the team', aspect: '9:16' }); expect(project.scenes.map((s) => s.script)).toEqual(['Here is your first day.', 'See you soon.']);
  await until('the studio', () => location.hash === `#/studio/${project.id}` && document.querySelector('textarea.ed-text'));
});

test('with a script source the agent writes scenes from the brief, style and length, and uses the chosen avatar and brand system', async () => {
  useWriter(); fake.scenes = [' First scene. ', '', 'Second scene.'];
  const photo = await store.addAsset({ kind: 'image', name: 'p', blob: new Blob(['photo'], { type: 'image/png' }) });
  await store.avatars.put({ id: 'a', name: 'Ada', photoAssetId: photo.id, consent: { basis: 'self', attestedAt: 1 }, createdAt: 1 }); await store.avatars.put({ id: 'b', name: 'Unconfirmed', photoAssetId: photo.id, consent: { basis: 'permission', attestedAt: 0 }, createdAt: 1 });
  await store.brandKits.put({ id: 'k', name: 'Pine', colors: ['#17734a'], logoAssetId: null, createdAt: 1 });
  await open('#/agent'); await press('Avatar: Choose later'); await one('.ag-list'); expect(document.body.textContent).not.toContain('Unconfirmed'); await press('Ada');
  await press('Brand system: None'); await press('Pine'); await press('Format, explore'); await press('Training'); await press('30 seconds'); await press('Back'); await press('Shape: Auto'); await press('Square');
  await type(await one('.ag-card textarea'), 'Teach people to make tea.'); expect(document.querySelector('.ag-note')!.textContent).toContain('Uses Writer. Your brief.'); await press('Draft scenes'); await one('.ag-plan');
  expect(fake.asked).toEqual([{ instruction: expect.stringMatching(/^Style: Training \(.+\)\nBrief:\nTeach people to make tea\.$/), targetSeconds: 30 }]); expect(scripts()).toEqual(['First scene.', 'Second scene.']);
  await press('Open in the studio'); expect(await saved()).toMatchObject({ aspect: '1:1', brandKitId: 'k', scenes: [{ avatarId: 'a', script: 'First scene.' }, { avatarId: 'a', script: 'Second scene.' }] });
});

test('agent mode of the home page hands the idea and the choices to the agent', async () => {
  localStorage.setItem('ov.settings', JSON.stringify({ sources: { voice: 'speaker' } })); sessionStorage.setItem('ov.keys.speaker', '{"apiKey":"k"}');
  const photo = await store.addAsset({ kind: 'image', name: 'p', blob: new Blob(['photo'], { type: 'image/png' }) }); await store.projects.put(createProject());
  await store.avatars.put({ id: 'a', name: 'Ada', photoAssetId: photo.id, consent: { basis: 'self', attestedAt: 1 }, createdAt: 1 });
  await open('#/home'); await one('.hm-box'); await press('Mode: script'); const agent = await until('the agent mode', () => [...document.querySelectorAll<HTMLButtonElement>('.hm-row')].find((b) => b.textContent!.startsWith('Agent'))); await act(async () => agent.click());
  await type(await one('.hm-box textarea'), 'Welcome our new people.'); await press('Send to the agent');
  expect((await one<HTMLTextAreaElement>('.ag-card textarea')).value).toBe('Welcome our new people.'); expect(location.hash).toBe('#/agent'); await until('the avatar', () => document.querySelector('.ag-part[aria-label="Avatar: Ada"]'));
});

test('an empty answer is an error, and the brief stays', async () => {
  useWriter(); await open('#/agent'); await type(await one('.ag-card textarea'), 'Something.'); await press('Draft scenes');
  expect((await one('.ag [role=alert]')).textContent).toContain('No scenes came back'); expect(document.querySelector('.ag-plan')).toBeNull(); expect(document.querySelector<HTMLTextAreaElement>('.ag-card textarea')!.value).toBe('Something.');
});

test('the studio adds all scenes of a template after the open one, and asks for the chosen length', async () => {
  useWriter(); fake.scenes = ['Written.']; await open('#/agent'); await type(await one('.ag-card textarea'), 'Mine.'); await press('Draft scenes'); await one('.ag-plan'); await press('Open in the studio');
  await one('textarea.ed-text'); await press('Templates'); await press('Quick update (3 scenes)');
  const project = await until('four scenes', async () => { const p = (await store.projects.list())[0]!; return p.scenes.length === 4 && p; }); expect(project.scenes[0]!.script).toBe('Written.'); expect(project.scenes[1]!.elements.length).toBeGreaterThan(0);
  fake.asked = []; await press('AI Tools'); const tool = await until('the script tool', () => [...document.querySelectorAll<HTMLButtonElement>('.ed-toolcard')].find((e) => e.textContent!.startsWith('Script Writer'))); await act(async () => tool.click());
  await type(await one('textarea[placeholder^="Who it is for"]'), 'Tea.'); await type(await one('input[aria-label="Target length"]'), '45'); await press('Write a script'); await until('the request', () => fake.asked.length);
  expect(fake.asked).toEqual([{ instruction: 'Tea.', targetSeconds: 45 }]);
}, 20_000);

test('chat asks for the audience, supports offline revisions and applies title and caption choices', async () => {
  await open('#/agent');
  await press('Intros, explore'); await press('Paper label'); await press('Back');
  await press('Captions, explore'); await press('Marker'); await press('Back');
  await press('Way of working: Auto-pilot'); await press('ChatTalk it through first.');
  const field = await one('.ag-card textarea');
  await type(field,'Welcome to the museum.'); await press('Send message');
  expect((await one('.ag-chat')).textContent).toContain('Who will watch');
  await type(field,'Students'); await press('Send message'); await one('.ag-plan');
  await type(field,'Scene 1: Welcome, students.'); await press('Send message');
  expect(scripts()).toEqual(['Welcome, students.']); expect(fake.asked).toEqual([]);
  await press('Open in the studio');
  const p = await saved();
  expect(p.captions).toMatchObject({enabled:true, styleId:'marker'});
  expect(p.scenes[0]!.elements[0]).toMatchObject({name:'Paper label',type:'text'});
});
test('declining a script charge keeps the brief and makes no request', async () => {
  useWriter(); vi.spyOn(window,'confirm').mockReturnValue(false);
  await open('#/agent'); await type(await one('.ag-card textarea'),'Review first.'); await press('Draft scenes');
  expect(fake.asked).toEqual([]); expect(document.querySelector('.ag-plan')).toBeNull();
});

test('public product pages render with workspace links and navigation back home', async () => {
  await open('#/platform/ai-studio');
  for (const key of Object.keys(screens)) {
    await act(async () => { location.hash = screenPath(key); });
    const main = await one('main[data-screen="' + key + '"]');
    await until('a heading on ' + key, () => main.querySelector('h1'));
    expect(main.querySelector('h1')?.textContent, key).toBeTruthy();
    expect(main.querySelectorAll('.hp-related a')).toHaveLength(Object.keys(screens).length - 1);
    expect(main.querySelector('.hp-stats a[href="#/projects"]')).toBeTruthy();
    expect(document.querySelector('.hg-logo')?.getAttribute('href')).toBe('#/');
  }
  expect(await store.projects.list()).toEqual([]);
  expect(fake.asked).toEqual([]);
}, 20000);

test('an edited Studio example survives a workspace switch and project search', async () => {
  await open('#/platform/ai-studio');
  await press('Edit scene 2');
  await type(await one('.hp-editor textarea'), 'Our next milestone.');
  await press('Open in Studio');
  await one('textarea.ed-text');
  const project = await saved();
  expect(project.scenes[1]?.script).toBe('Our next milestone.');
  await type(await one('#ed-title'), 'Named release');
  const key = async (key: string, ctrlKey = false) => {
    await act(async () => { (document.querySelector('.qf input') ?? document.body).dispatchEvent(new KeyboardEvent('keydown', {key,ctrlKey,bubbles:true,cancelable:true})); });
  };
  await key('k', true);
  await type(await one('.qf input'), 'Creative Studio');
  await key('Enter');
  await one('.sh-app[data-page="creative"]');
  expect((await saved()).title).toBe('Named release');
  await press('Search workspace');
  await type(await one('.qf input'), 'Named release');
  await until('indexed project', () => document.querySelector('.qf li')?.textContent?.includes('Named release'));
  await key('Enter');
  await one('textarea.ed-text');
  expect(location.hash).toBe('#/studio/' + project.id);
}, 20000);

test('My words keeps a pasted script local even with a configured paid writer',async()=>{
  useWriter();
  await open('#/');
  await type(await one('#hg-hero-prompt'),'My own first scene.\n\nMy second scene.');
  await press('Script mode: Auto'); await press('My words');
  await press('Plan my video');
  await press('Draft scenes');
  await one('.ag-plan');
  expect(scripts()).toEqual(['My own first scene.','My second scene.']);
  expect(fake.asked).toEqual([]);
});

test('home attachments are reviewed by the agent before creating a project',async()=>{
  await open('#/');
  const input=await one<HTMLInputElement>('.hg-composer input[type=file]');
  const docs=[new File(['A test.\n\nSecond scene.'],'brief.txt',{type:'text/plain'}),new File(['photo'],'photo.jpg',{type:'image/jpeg'})];
  Object.defineProperty(input,'files',{value:docs});
  await act(async()=>{input.dispatchEvent(new Event('change',{bubbles:true}));});
  await one('.hg-composer .pg-attachments');
  await press('Plan my video');
  await one('.ag .pg-attachments');
  expect(await store.projects.list()).toEqual([]);
  await press('Draft scenes');await one('.ag-plan');
  expect(scripts()).toEqual(['A test.','Second scene.']);
  await press('Open in the studio');
  expect((await saved()).scenes[0]?.background.kind).toBe('image');
});

test('a tab-local composer draft carries the presenter, format and paragraphs straight to Studio without a writer',async()=>{
 useWriter();
 const portrait=await store.addAsset({name:'Presenter',kind:'image',blob:new Blob(['img'],{type:'image/png'})});
 await store.avatars.put({name:'Local',id:'presenter',photoAssetId:portrait.id,consent:{basis:'synthetic',attestedAt:1},createdAt:1});
 await open('#/');
 await type(await one('#hg-hero-prompt'),'First line.\n\nSecond line.');
 await press('Avatar: choose later');await press('Local');
 await press('Aspect ratio: Auto');await press('9:16 · Portrait');
 await act(async()=>{location.hash='#/tool';});
 await one('.ht-directory');
 await act(async()=>{location.hash='#/';});
 expect((await one<HTMLTextAreaElement>('#hg-hero-prompt')).value).toBe('First line.\n\nSecond line.');
 await press('Open in Studio');
 expect(await saved()).toMatchObject({aspect:'9:16',scenes:[{avatarId:'presenter',script:'First line.'},{avatarId:'presenter',script:'Second line.'}]});
 expect(fake.asked).toEqual([]);
 expect(sessionStorage.getItem('ov.draft.landing-video')).toBeNull();
});

test('the local agent example goes from preview to a saved editable storyboard', async()=>{
  await open('#/platform/mcp');
  await press('Load example');await press('Show scene 2');
  expect((await one('.hx-preview p')).textContent).toContain('bioluminescence');
  expect(await store.projects.list()).toHaveLength(0);
  await press('Open in Studio');
  const project=await saved();
  expect(project.title).toBe('The midnight ocean');
  expect(project.scenes[1]!.elements[1]).toMatchObject({type:'text',text:'A living lantern'});
  expect(project.scenes).toHaveLength(3);
  expect(fake.asked).toEqual([]);
});
test('editing the plan invalidates preview and errors cannot create a project',async()=>{
  await open('#/platform/mcp');
  await press('Load example');await one('.hx-preview');
  await type(await one('.hx-columns section:nth-child(2) textarea'),'{}');
  expect(document.querySelector('.hx-preview')).toBeNull();
  await press('Preview scenes');
  expect((await one('.hx-columns [role=alert]')).textContent).toContain('aspect');
  expect(await store.projects.list()).toHaveLength(0);
});
test('withdrawing permission blocks new scenes with the selected portrait while preserving saved projects',async()=>{
 const photo=await store.addAsset({name:'Portrait',kind:'image',blob:new Blob(['photo'])});
 const portrait={id:'p',name:'My portrait',photoAssetId:photo.id,consent:{basis:'self' as const,attestedAt:123},createdAt:1};
 await store.avatars.put(portrait);
 const project=createProject();project.scenes[0]!.avatarId='p';await store.projects.put(project);
 await open('#/platform/identity-vault');
 expect((await one('.hx-photo summary')).textContent).toContain('1 project');
 await press('Withdraw permission');await press('Withdraw now');
 await until('withdrawn',async()=>(await store.avatars.get('p'))?.consent.attestedAt===0);
 const {sceneProblems}=await import('@openheygen/studio-core');
 expect(sceneProblems(project.scenes[0]!,await store.avatars.list()).some(x=>x.code==='no-consent')).toBe(true);
 expect((await saved()).scenes[0]?.avatarId).toBe('p');
});
test('the vertical showcase starts the agent with its own frame size',async()=>{
 const load=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(new Blob(['example'],{type:'image/jpeg'})));
 await open('#/');await press('One quick tip');await press('Plan my video');
 expect((await one<HTMLTextAreaElement>('.ag-card textarea')).value).toContain('plastic waste');
 await press('Draft scenes');await press('Open in the studio');
 const project=await saved();
 expect(project.aspect).toBe('9:16');
 expect(project.scenes).toHaveLength(3);
 expect(project.scenes[0]?.script).toContain('plastic waste');
 expect(project.scenes[0]?.background.kind).toBe('image');
 expect(load.mock.calls.filter(([url])=>url==='./showcase/hero-ocean.avif')).toHaveLength(1);
});

test('a favorite photo presenter stays a favorite once saved to the library', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(new Blob(['face'], { type: 'image/jpeg' }), { headers: { 'Content-Type': 'image/jpeg' } }));
  localStorage.setItem('ov.avatar.favorites', JSON.stringify(['illustrated-Sage']));
  await import('../pages/avatars.tsx');
  await open('#/avatars?tab=public');
  const star = () => one('button[aria-label="Favorite Mina"]');
  await act(async () => (await star()).click()); expect((await star()).getAttribute('aria-pressed')).toBe('true');
  await act(async () => (await until('Mina', () => [...document.querySelectorAll<HTMLButtonElement>('.cw-photo > button:not(.avatar-star)')].find((b) => b.textContent === 'Mina'))).click());
  await act(async () => (await one<HTMLInputElement>('.hg-starter input[type=radio]')).click());
  await act(async () => (await one<HTMLInputElement>('.hg-starter input[type=checkbox]')).click());
  await press('Save and use avatar');
  const avatar = await until('the saved presenter', async () => (await store.avatars.list())[0]);
  await until('the dialog to close', () => !document.querySelector('.hg-starter'));
  await act(async () => { location.hash = '#/avatars?tab=public'; });
  await until('the star on the saved copy', async () => (await star()).getAttribute('aria-pressed') === 'true');
  expect(JSON.parse(localStorage.getItem('ov.avatar.favorites')!)).toEqual(['illustrated-Sage', avatar.id]);
}, 20_000);
