// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { createProject, createScene } from '@openheygen/studio-core';
import { EditorContext, type Editor } from '../context.tsx';
import { CaptionReview } from './caption-review.tsx';

test('opens and filters findings and seeks to the correct scene without editing the project', async () => {
  const live = createProject();
  live.scenes = [{ ...createScene(), silentDurationSec: 7 }, { ...createScene(), script: 'X'.repeat(80) }];
  const before = JSON.stringify(live);
  const scrub = vi.fn();
  const element = document.createElement('div');
  document.body.append(element);
  const root = createRoot(element);
  const button = (label: string) => [...element.querySelectorAll('button')].find(b => b.textContent === label)!;
  const context = { live, player: { scrub } } as unknown as Editor;
  try {
    await act(async () => root.render(<EditorContext.Provider value={context}><CaptionReview /></EditorContext.Provider>));
    await act(async () => button('Review caption readability').click());
    expect(element.querySelector('[role=status]')!.textContent).toContain('estimated word times');
    const filter = element.querySelector('select')!;
    await act(async () => { filter.value = 'long'; filter.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(element.textContent).toContain('80 characters; aim for 74 or fewer.');
    await act(async () => button('Scene 2 · 00:07.000').click());
    expect(scrub).toHaveBeenCalledWith(7);
    await act(async () => { filter.value = 'missing'; filter.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(element.textContent).toContain('No findings of this type.');
    expect(JSON.stringify(live)).toBe(before);
    await act(async () => button('Hide caption review').click());
    expect(element.querySelector('select')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    element.remove();
  }
});
