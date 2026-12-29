// @vitest-environment jsdom
/** Work sent from AI Tools, and what was typed there, outlives a change of tool or a closed panel. */
import 'fake-indexeddb/auto';
import type { ProviderAdapter } from '@openheygen/contracts';
import { createProject, openStore, type StudioStore } from '@openheygen/studio-core';
import { act } from 'react';
import { createRoot, type Root as ReactRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Root } from '../root.tsx';
import { AppProvider } from '../services.tsx';
import { setUpBrowser } from '../test/browser.ts';

/** A request the test answers when it chooses. Like the real sources, it fails once its signal is aborted. */
interface Sent { signal: AbortSignal; answer(): void; fail(message: string): void }
const fake = vi.hoisted(() => ({ pictures: [] as Sent[], scripts: [] as Sent[], samples: [] as Array<Pick<Sent, 'signal' | 'answer'>> }));
vi.mock('@openheygen/providers', async (load) => {
  const real = await load<typeof import('@openheygen/providers')>();
  const held = <T,>(list: Sent[], signal: AbortSignal, value: () => T) => new Promise<T>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Stopped.', 'AbortError')));
    list.push({ signal, answer: () => resolve(value()), fail: (message) => reject(new Error(message)) });
  });
  const maker: ProviderAdapter = {
    manifest: { id: 'maker', name: 'Maker', tagline: 'Test source.', location: 'remote', stages: ['script', 'image', 'voice'], worksInBrowser: true, dataSent: 'Your words.', credentials: [{ key: 'apiKey', label: 'API key', secret: true, required: true }] },
    check: async () => ({ ok: true, message: 'Works.' }),
    // Unlike the others, this one ignores the signal, so a late answer really arrives.
    voice: { maxChars: 1000, listVoices: async () => [], estimate: () => ({ usd: 0.1, note: '' }), speak: (_, ctx) => new Promise((resolve) => { fake.samples.push({ signal: ctx.signal, answer: () => resolve({ audio: new Blob(['sec=1;'], { type: 'audio/wav' }) }) }); }) },
    script: { write:(_, ctx) => held(fake.scripts, ctx.signal!, () => ({ scenes: ['A drafted line.'] })) },
    image: { estimate: () => ({ usd: 0.1, note: '' }), create: (_, ctx) => held(fake.pictures, ctx.signal!, () => ({ image: new Blob(['picture'], { type: 'image/png' }) })) },
  };
  const providers = [...real.providers, maker];
  return { ...real, providers, getProvider: (id: string) => providers.find((p) => p.manifest.id === id) };
});

let store: StudioStore; let root: ReactRoot; let n = 0;
beforeEach(async () => {
  setUpBrowser(); localStorage.clear(); sessionStorage.clear(); document.body.innerHTML = '<div id="root"></div>';
  fake.pictures.length = 0; fake.scripts.length = 0; fake.samples.length = 0; store = await openStore(`ai-panel-${n++}`);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  localStorage.setItem('ov.settings', JSON.stringify({ sources: { script: 'maker', image: 'maker', voice: 'maker' } })); sessionStorage.setItem('ov.keys.maker', '{"apiKey":"k"}');
});
afterEach(async () => { vi.restoreAllMocks(); await act(async () => root.unmount()); });

async function until<T>(what: string, find: () => T | null | undefined | false | Promise<T | null | undefined | false>): Promise<T> {
  for (let i = 0; i < 400; i++) { const hit = await find(); if (hit) return hit; await act(async () => { await new Promise((r) => { setTimeout(r, 10); }); }); }
  throw new Error(`Never found: ${what} on ${location.hash}. On screen: ${document.body.textContent?.slice(0, 1000)}`);
}
const settle = () => act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });
const shown = (e: Element) => { for (let at: Element | null = e; at; at = at.parentElement) if ((at as HTMLElement).hidden || (at as HTMLElement).style.display === 'none') return false; return true; };
const all = <T extends Element = HTMLElement>(css: string) => [...document.querySelectorAll<T>(css)].filter(shown);
const one = <T extends Element = HTMLElement>(css: string) => until<T>(css, () => all<T>(css)[0]);
const button = (name: string) => until(`button ${name}`, () => all<HTMLButtonElement>('button').find((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim() === name));
const press = async (name: string) => { const b = await button(name); expect(b.disabled).toBe(false); await act(async () => b.click()); };
const click = async (css: string) => { const e = await one<HTMLElement>(css); await act(async () => e.click()); };
async function type(value: string): Promise<void> {
  const e = await one<HTMLTextAreaElement>('.ed-panel textarea');
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(e, value); e.dispatchEvent(new Event('input', { bubbles: true })); });
}
const title = () => all('.ed-panel-head h2').map((h) => h.textContent);
const typed = async () => (await one<HTMLTextAreaElement>('.ed-panel textarea')).value;
const pictures = async () => (await store.assets.list()).filter((a) => a.kind === 'image');

async function openStudio(script = ''): Promise<void> {
  const made = createProject();
  // With words, the scene also gets a generated voice from the fake source, and no recording.
  const project = script ? { ...made, scenes: [{ ...made.scenes[0]!, script, voice: { providerId: 'maker', voiceId: 'v1', name: 'Robin', speed: 1, volume: 1 } }] } : made;
  await store.projects.put(project);
  location.hash = `#/studio/${project.id}`; root = createRoot(document.getElementById('root')!);
  await act(async () => root.render(<AppProvider store={store}><Root /></AppProvider>));
  await one('#ed-tool-ai');
}
async function showAiTool(name: 'Image Generator' | 'Script Writer' | 'Voice controls'): Promise<void> {
  await click('#ed-tool-ai');
  const card = await until(`the card ${name}`, () => all('.ed-toolcard b').find((b) => b.textContent === name));
  await act(async () => card.closest('button')!.click());
  await one('.ed-panel textarea');
}
async function send(name: 'Image Generator' | 'Script Writer', words: string): Promise<Sent> {
  await showAiTool(name); await type(words);
  await press(name === 'Image Generator' ? 'Create picture' : 'Write a script');
  const list = name === 'Image Generator' ? fake.pictures : fake.scripts;
  return until('the request', () => list[0]);
}
const leaving = {
  // The title changes before the panel has loaded, so wait for its own words.
  'opening Media': async () => { await click('#ed-tool-media'); await until('the Media panel', () => all('.ed-panel p').some((p) => p.textContent!.startsWith('JPEG, PNG or WebP'))); await settle(); },
  'closing the panel': async () => { await press('Close AI Tools'); await until('no panel', () => all('.ed-panel').length === 0); },
};

test.each(Object.keys(leaving) as Array<keyof typeof leaving>)('a picture that was sent is still saved and shown after %s', async (way) => {
  await openStudio();
  const sent = await send('Image Generator', 'A quiet library');
  await leaving[way]();
  expect(sent.signal.aborted).toBe(false);
  await act(async () => sent.answer());
  await until('the saved picture', async () => (await pictures()).length === 1);
  await settle();
  // Nothing pops up and the other panel keeps its own title.
  expect(document.querySelector('.toasts')!.textContent).toBe('');
  expect(title()).toEqual(way === 'opening Media' ? ['Media'] : []);
  await showAiTool('Image Generator');
  expect(title()).toEqual(['Image Generator']);
  expect(await typed()).toBe('A quiet library');
  expect((await one<HTMLImageElement>('.ed-panel .ed-draft img')).alt).toBe('A quiet library');
  expect(fake.pictures).toHaveLength(1);
});

test.each(Object.keys(leaving) as Array<keyof typeof leaving>)('a script draft that finishes after %s is there on return', async (way) => {
  await openStudio();
  const sent = await send('Script Writer', 'Welcome the new team');
  await leaving[way]();
  expect(sent.signal.aborted).toBe(false);
  await act(async () => sent.answer());
  await settle();
  expect(all('.ed-draft')).toEqual([]);
  expect(title()).toEqual(way === 'opening Media' ? ['Media'] : []);
  await showAiTool('Script Writer');
  expect(await typed()).toBe('Welcome the new team');
  expect((await one('.ed-panel .ed-draft p')).textContent).toBe('A drafted line.');
});

test('a request that fails while another tool is open shows its error on return, with no pop-up', async () => {
  await openStudio();
  const sent = await send('Image Generator', 'A quiet library');
  await leaving['opening Media']();
  expect(sent.signal.aborted).toBe(false);
  await act(async () => sent.fail('The source is out of credit.'));
  await settle();
  expect(all('.ed-panel *').filter((e) => e.textContent === 'The source is out of credit.')).toEqual([]);
  expect(document.querySelector('.toasts')!.textContent).toBe('');
  expect(title()).toEqual(['Media']);
  await showAiTool('Image Generator');
  await until('the error', () => all('.ed-panel').some((p) => p.textContent!.includes('The source is out of credit.')));
  expect(await typed()).toBe('A quiet library');
});

/** Every sound the studio started or paused. Voice samples play through an audio element. */
const watchSound = () => ({ play: vi.spyOn(HTMLMediaElement.prototype, 'play'), pause: vi.spyOn(HTMLMediaElement.prototype, 'pause') });
/** Opens Voice controls, types a direction and asks for a sample. Each test needs its own script, because a made sample is kept. */
async function askForSample(script: string): Promise<Pick<Sent, 'signal' | 'answer'>> {
  await openStudio(script);
  await showAiTool('Voice controls'); await type('Calmer');
  await click('.ed-panel [aria-label="Hear a sample of Robin"]');
  await press('Play sample');
  return until('the sample request', () => fake.samples[0]);
}

test.each(Object.keys(leaving) as Array<keyof typeof leaving>)('an unfinished voice sample is stopped and never plays after %s', async (way) => {
  const { play } = watchSound();
  const sent = await askForSample(`An unfinished sample, ${way}.`);
  await leaving[way]();
  expect(sent.signal.aborted).toBe(true);
  await act(async () => sent.answer());
  await settle();
  expect(play).not.toHaveBeenCalled();
  await showAiTool('Voice controls');
  await settle();
  expect(play).not.toHaveBeenCalled();
  expect(await typed()).toBe('Calmer');
});

test.each(Object.keys(leaving) as Array<keyof typeof leaving>)('a playing voice sample is paused by %s', async (way) => {
  const { play, pause } = watchSound();
  const sent = await askForSample(`A playing sample, ${way}.`);
  await act(async () => sent.answer());
  await until('the sample playing', () => play.mock.contexts.length === 1);
  const audio = play.mock.contexts[0];
  expect(pause.mock.contexts).not.toContain(audio);
  await leaving[way]();
  expect(pause.mock.contexts).toContain(audio);
  await showAiTool('Voice controls');
  expect(play).toHaveBeenCalledTimes(1);
  expect(await typed()).toBe('Calmer');
});

test('Cancel still stops the request, and no picture is saved', async () => {
  await openStudio();
  const sent = await send('Image Generator', 'A quiet library');
  await press('Cancel');
  expect(sent.signal.aborted).toBe(true);
  await settle();
  expect(await pictures()).toEqual([]);
});

test('a button in an AI tool that opens another panel moves the keyboard into that panel', async () => {
  await openStudio(); await click('#ed-tool-ai');
  const card = await until('the card Motion Designer', () => all('.ed-toolcard b').find((b) => b.textContent === 'Motion Designer'));
  await act(async () => card.closest('button')!.click());
  (await button('Add text or a shape')).focus();
  await press('Add text or a shape');
  expect(all('#ed-tool-ai')[0]!.getAttribute('aria-pressed')).toBe('false');
  expect(document.activeElement).toBe(all('.ed-panel')[0]);
});

test('leaving the studio still stops work that was sent from a closed panel', async () => {
  await openStudio();
  const sent = await send('Image Generator', 'A quiet library');
  await leaving['closing the panel']();
  expect(sent.signal.aborted).toBe(false);
  await act(async () => { location.hash = '#/home'; });
  await until('the home page', () => document.querySelector('.sh-app[data-page=home]'));
  expect(sent.signal.aborted).toBe(true);
});
