// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { createScene } from '@openheygen/studio-core';
import { matchingScenes, SceneNavigatorResults } from './scene-navigator.tsx';

const scenes = [{ ...createScene(), id: 'a', script: 'Welcome to the workshop' }, { ...createScene(), id: 'b', script: 'سلام دنیا' }, { ...createScene(), id: 'c', script: 'Next steps' }];
const notes = [{ id: 'n', sceneId: 'b', text: 'Review pronunciation', createdAt: 1, done: false }];
const problems = new Map([['c', [{ code: 'no-voice' as const, message: 'Choose a voice' }]]]);
describe('scene navigator', () => {
  it('matches ordered scenes, Unicode narration, notes and issue messages', () => {
    const find = (query: string, only = false) => matchingScenes(scenes, notes, problems, query, only).map(r => r.scene.id);
    expect(find('  SCENE 2 ')).toEqual(['b']);
    expect(find('سلام')).toEqual(['b']);
    expect(find('review pronunciation')).toEqual(['b']);
    expect(find('voice')).toEqual(['c']);
    expect(find('', true)).toEqual(['c']);
    expect(find('welcome', true)).toEqual([]);
    expect(find('')).toEqual(['a', 'b', 'c']);
  });
  it('selects the real scene ID from a filtered list without mutating scenes', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const select = vi.fn();
    act(() => root.render(<SceneNavigatorResults scenes={scenes} notes={notes} problems={problems} selected="a" onSelect={select} />));
    expect(host.querySelector('[aria-current="true"]')?.textContent).toContain('Scene 1');
    act(() => host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    expect(host.querySelector('[role=status]')?.textContent).toBe('1 of 3 scenes');
    act(() => host.querySelector('li button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(select).toHaveBeenCalledWith('c');
    expect(scenes.map(s => s.id)).toEqual(['a', 'b', 'c']);
    act(() => root.unmount());
    host.remove();
  });
});
