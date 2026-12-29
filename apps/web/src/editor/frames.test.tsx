// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import type { Project } from '@openheygen/contracts';
import { createProject, openStore, type FrameImages } from '@openheygen/studio-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { AppProvider } from '../services.tsx';
import { setUpBrowser } from '../test/browser.ts';
import { Thumb } from './frames.tsx';

/** One entry for each time the thumbnail was painted, holding the words written in that paint. */
let paints: string[][] = [];
let show: (project: Project) => Promise<void>;
let root: Root;
const images: FrameImages = { get: () => undefined };
// Longer than the pause Thumb takes before it paints.
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });

beforeEach(async () => {
  setUpBrowser(); paints = []; document.body.innerHTML = '<div id="root"></div>';
  // drawFrame sets the transform once, before it draws anything.
  const paint = new Proxy({}, {
    get: (_, key) => (key === 'canvas' ? document.createElement('canvas') : (...args: unknown[]) => {
      if (key === 'setTransform') paints.push([]);
      if (key === 'fillText') paints.at(-1)?.push(String(args[0]));
      return { width: 10, addColorStop() {} };
    }),
    set: () => true,
  });
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => paint, configurable: true, writable: true });
  const store = await openStore('thumb-' + crypto.randomUUID());
  root = createRoot(document.getElementById('root')!);
  show = async (project) => {
    await act(async () => root.render(<AppProvider store={store}><Thumb project={project} index={0} images={images} /></AppProvider>));
    await settle();
  };
});
afterEach(async () => { await act(async () => root.unmount()); });

/** What was painted because of this change alone. */
async function change(project: Project): Promise<string[][]> {
  paints = [];
  await show(project);
  return paints;
}

test('a thumbnail repaints when the AI-generated label is turned off and on again', async () => {
  const project = createProject();
  expect(await change(project)).toEqual([['AI-generated']]);
  expect(await change({ ...project, aiLabel: false })).toEqual([[]]);
  expect(await change({ ...project, aiLabel: true })).toEqual([['AI-generated']]);
});

test('a thumbnail repaints when the team watermark is added, changed or removed', async () => {
  const project = createProject();
  expect(await change(project)).toEqual([['AI-generated']]);
  expect(await change({ ...project, brandWatermark: 'Acme' })).toEqual([['AI-generated', 'Acme']]);
  expect(await change({ ...project, brandWatermark: 'Globex' })).toEqual([['AI-generated', 'Globex']]);
  expect(await change({ ...project, brandWatermark: undefined })).toEqual([['AI-generated']]);
});

test('a thumbnail is not repainted for a change it does not show', async () => {
  const project = createProject();
  await show(project);
  expect(await change({ ...project, title: 'A new title', updatedAt: project.updatedAt + 1 })).toEqual([]);
});
