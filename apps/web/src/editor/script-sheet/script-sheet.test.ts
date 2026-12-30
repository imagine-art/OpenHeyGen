import type { Project, SceneTake, TextElement } from '@openheygen/contracts';
import { createProject, createScene, type StudioStore } from '@openheygen/studio-core';
import { expect, test, vi } from 'vitest';
import { EditorState } from '../state.ts';
import { applyChanges, reviewSheet } from './changes.ts';
import { readScriptSheet, writeScriptSheet } from './file.ts';
import { fromTable, toTable, type SheetRow } from './rows.ts';

const title = (text: string): TextElement => ({ id: 'title', type: 'text', name: 'Title', text, x: 0, y: 0, w: 1, h: 1, from: 0, to: 1, color: '#000000', size: 40, weight: 600, align: 'left' });
function video(...scripts: string[]): Project {
  const project = createProject();
  project.scenes = scripts.map((script) => ({ ...createScene(), script }));
  return project;
}
const rowsOf = (project: Project) => fromTable(toTable(project));
const edit = (rows: SheetRow[], index: number, text: string) => rows.with(index, { ...rows[index]!, text });
const take = { inputHash: 'x', segments: [], words: [], durationSec: 1, createdAt: 0, talkingPhotoProviderId: null } satisfies SceneTake;

test.each(['xlsx', 'csv'] as const)('a %s file brings every text back as it was', async (format) => {
  const project = video('First line.\nSecond "quoted", line.', '=SUM(A1) costs 007', "'=already quoted", 'مرحبا 你好 🎬', '');
  project.scenes[0]!.elements = [title('-50% today')];
  const file = new File([await writeScriptSheet(project, format)], `script.${format}`);
  const rows = await readScriptSheet(file);
  expect(rows.map((row) => row.text)).toEqual(['First line.\nSecond "quoted", line.', '-50% today', '=SUM(A1) costs 007', "'=already quoted", 'مرحبا 你好 🎬', '']);
  expect(reviewSheet(project, rows)).toEqual({ changes: [], gone: 0, added: 0 });
});

test('a CSV cell never starts like a formula', async () => {
  const text = await (await writeScriptSheet(video('=HYPERLINK("https://example.com")'), 'csv')).text();
  expect(text).toContain(`"'=HYPERLINK(`);
});

test('columns can be moved, added and saved with semicolons', async () => {
  const project = video('Hello');
  const csv = `Comment;ID;New text;Original\nnice;${project.scenes[0]!.id};Hello there;Hello\n;;;\n`;
  const rows = await readScriptSheet(new File([csv], 'script.csv'));
  expect(reviewSheet(project, rows).changes).toMatchObject([{ text: 'Hello', next: 'Hello there', check: null }]);
});

test('files that are not script sheets are explained', async () => {
  await expect(readScriptSheet(new File(['a,b\n1,2'], 'a.csv'))).rejects.toThrow('no column called "Original" or "New text" or "ID"');
  await expect(readScriptSheet(new File(['not a workbook'], 'a.xlsx'))).rejects.toThrow('could not be read');
  await expect(readScriptSheet(new File([new Uint8Array([0x49, 0x44, 0xe9])], 'a.csv'))).rejects.toThrow('CSV UTF-8');
  await expect(readScriptSheet(new File(['x'], 'a.pdf'))).rejects.toThrow('.xlsx or .csv');
  await expect(writeScriptSheet(video('a'.repeat(40_000)), 'xlsx')).rejects.toThrow('CSV file instead');
});

test('only text the reviewer touched is a change, even in an old sheet', () => {
  const project = video('One', 'Two', 'Three');
  const rows = edit(edit(rowsOf(project), 0, 'One, edited\r\n'), 2, 'Three, theirs');
  project.scenes[1]!.script = 'Two, newer here';
  project.scenes[2]!.script = 'Three, mine';
  expect(reviewSheet(project, rows).changes).toMatchObject([
    { scene: 1, next: 'One, edited', check: null }, { scene: 3, text: 'Three, mine', next: 'Three, theirs', check: 'edited' },
  ]);
});

test('scenes are found by ID after they move, and changes keep the order of the video', () => {
  const project = video('One', 'Two');
  const rows = edit(edit(rowsOf(project), 0, 'One!'), 1, 'Two!');
  project.scenes.reverse();
  expect(reviewSheet(project, rows).changes.map(({ scene, next }) => [scene, next])).toEqual([[1, 'Two!'], [2, 'One!']]);
});

test('empty, removed, added and repeated rows', () => {
  const project = video('One', 'Two');
  const rows = edit(rowsOf(project), 0, '  ');
  const extra = { scene: '3', part: 'Script', original: '', text: 'A new scene', id: '' };
  project.scenes.pop();
  expect(reviewSheet(project, [...rows, extra])).toMatchObject({ changes: [{ next: '', check: 'empty' }], gone: 1, added: 1 });
  expect(() => reviewSheet(project, [rows[0]!, rows[0]!])).toThrow('same ID');
  expect(() => reviewSheet(video('Other'), rows)).toThrow('another project');
  expect(() => reviewSheet(project, edit(rows, 0, 'a'.repeat(200_001)))).toThrow('too long');
});

test('a changed script needs a new take, but not when the scene has its own recording', () => {
  const project = video('One', 'Two');
  Object.assign(project.scenes[0]!, { take, elements: [title('Name')] });
  Object.assign(project.scenes[1]!, { take, audioAssetId: 'recording' });
  const rows = rowsOf(project).map((row) => ({ ...row, text: `${row.text}!` }));
  expect(reviewSheet(project, rows).changes.map((change) => change.redo)).toEqual([true, false, false]);
});

test('chosen changes are one undo step, and timed layers follow their words', () => {
  const project = video('Meet the team', 'Two', 'Three');
  project.scenes[0]!.elements = [{ ...title('Team'), cue: { start: 2, end: 2 } }];
  const state = new EditorState({ projects: { put: vi.fn(), get: vi.fn() }, subscribe: () => () => {} } as unknown as StudioStore, project);
  const rows = rowsOf(project).map((row) => ({ ...row, text: row.part === 'Script' ? `Now ${row.text}` : 'Our team' }));
  const chosen = reviewSheet(project, rows).changes.filter((change) => change.scene !== 2);
  expect(applyChanges(state, chosen)).toBe(3);
  const { scenes } = state.getSnapshot().project;
  expect(scenes.map((scene) => scene.script)).toEqual(['Now Meet the team', 'Two', 'Now Three']);
  expect(scenes[0]!.elements[0]).toMatchObject({ text: 'Our team', cue: { start: 3, end: 3 } });
  state.undo();
  expect(state.getSnapshot().project).toBe(project);
});
