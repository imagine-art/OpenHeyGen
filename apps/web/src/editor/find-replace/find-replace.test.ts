import { createProject, createScene, type StudioStore } from '@openheygen/studio-core';
import { expect, test, vi } from 'vitest';
import { EditorState } from '../state.ts';
import { replaceInScenes } from './apply.ts';
import { findHits, replaceIn } from './match.ts';

const plain = { matchCase: false, wholeWord: false };

function editor(...scripts: string[]) {
  const project = createProject();
  project.scenes = scripts.map((script) => ({ ...createScene(), script }));
  const store = { projects: { put: vi.fn(), get: vi.fn() }, subscribe: () => () => {} } as unknown as StudioStore;
  return { state: new EditorState(store, project), ids: project.scenes.map((s) => s.id) };
}
const scripts = (state: EditorState) => state.getSnapshot().project.scenes.map((s) => s.script);

test('search text is plain text, not a pattern', () => {
  expect(replaceIn('Is it $5 (net)?', '$5 (net)', '$& $1', plain)).toBe('Is it $& $1?');
  expect(findHits([{ id: 'a', script: 'abc' }], '.', plain)).toEqual([]);
});

test('case and whole words, also outside English', () => {
  expect(replaceIn('Cat catalog cat', 'cat', 'dog', { matchCase: true, wholeWord: true })).toBe('Cat catalog dog');
  expect(replaceIn('Cat catalog', 'cat', 'dog', plain)).toBe('dog dogalog');
  expect(replaceIn('été étés', 'été', 'hiver', { matchCase: false, wholeWord: true })).toBe('hiver étés');
});

test('hits say which scenes and how often', () => {
  const hits = findHits([{ id: 'a', script: 'none' }, { id: 'b', script: 'Acme and acme' }], 'acme', plain);
  expect(hits).toMatchObject([{ sceneId: 'b', scene: 2, count: 2 }]);
});

test('replacing several scenes is one undo step', () => {
  const { state, ids } = editor('Acme one', 'two Acme');
  expect(replaceInScenes(state, ids, 'Acme', 'Globex', plain)).toBe(2);
  expect(scripts(state)).toEqual(['Globex one', 'two Globex']);
  state.undo();
  expect(scripts(state)).toEqual(['Acme one', 'two Acme']);
});

test('only the chosen scene changes, and a too long result changes nothing', () => {
  const { state, ids } = editor('a', 'a'.repeat(2000));
  replaceInScenes(state, [ids[0]!], 'a', 'b', plain);
  expect(scripts(state)[0]).toBe('b');
  expect(() => replaceInScenes(state, ids, 'a', 'x'.repeat(200), plain)).toThrow('too long');
  expect(scripts(state)[0]).toBe('b');
});

test('text on screen changes with the script, or on its own', () => {
  const { state, ids } = editor('Acme speaks');
  const title = { id: 't', type: 'text', name: 'Title', text: 'Acme 2027', x: 0, y: 0, w: 1, h: 1, from: 0, to: 1, color: '#000000', size: 40, weight: 600, align: 'left' } as const;
  state.addElements(ids[0]!, [title]);
  const written = () => (state.getSnapshot().project.scenes[0]!.elements[0] as { text: string }).text;
  replaceInScenes(state, ids, 'Acme', 'Globex', plain, { script: false, screen: true });
  expect([scripts(state)[0], written()]).toEqual(['Acme speaks', 'Globex 2027']);
  expect(findHits(state.getSnapshot().project.scenes, 'Globex', plain)).toMatchObject([{ count: 1 }]);
  replaceInScenes(state, ids, 'Acme', 'Globex', plain);
  expect(scripts(state)[0]).toBe('Globex speaks');
});

test('the title and names of a chart change too, and never grow past their limit', () => {
  const { state, ids } = editor('Quiet');
  const chart = { id: 'c', type: 'chart' as const, name: 'Chart', chart: 'bars' as const, title: 'Acme sales', rows: [{ label: 'Acme north', value: 2 }, { label: 'South', value: 3 }], color: '#257de0', ink: '#191919', x: 0, y: 0, w: 1, h: 1, from: 0, to: 1 };
  state.addElements(ids[0]!, [chart]);
  expect(findHits(state.getSnapshot().project.scenes, 'acme', plain)).toMatchObject([{ count: 2 }]);
  replaceInScenes(state, ids, 'Acme', 'Globex', plain);
  expect(state.getSnapshot().project.scenes[0]!.elements[0]).toMatchObject({ title: 'Globex sales', rows: [{ label: 'Globex north', value: 2 }, { label: 'South', value: 3 }] });
  expect(() => replaceInScenes(state, ids, 'South', 'x'.repeat(81), plain)).toThrow('too long');
});
