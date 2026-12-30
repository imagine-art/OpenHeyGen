/** The layout of a script sheet: one row for each script and each text layer. */
import type { Project } from '@openheygen/contracts';

export const HEADERS = ['Scene', 'Part', 'Original', 'New text', 'ID'] as const;
export interface SheetRow { scene: string; part: string; original: string; text: string; id: string }
/** Something in the project that a sheet can change. */
export interface Passage { id: string; sceneId: string; elementId: string | null; scene: number; part: string; text: string }

/** Every script and text layer in the order of the video. The ID finds the same place after scenes are moved. */
export function passages(project: Project): Passage[] {
  return project.scenes.flatMap((scene, index) => [
    { id: scene.id, sceneId: scene.id, elementId: null, scene: index + 1, part: 'Script', text: scene.script },
    ...scene.elements.flatMap((element) => (element.type === 'text'
      ? [{ id: `${scene.id}/${element.id}`, sceneId: scene.id, elementId: element.id, scene: index + 1, part: `On screen: ${element.name}`, text: element.text }] : [])),
  ]);
}

/** Line endings and outer spaces change when a spreadsheet saves a file, so they are not edits. */
export const plain = (text: string) => text.replace(/\r\n?/g, '\n').trim();

export function toTable(project: Project): string[][] {
  return [[...HEADERS], ...passages(project).map(({ scene, part, text, id }) => [String(scene), part, text, text, id])];
}

/** Columns are found by title, so a reviewer may move them or add their own. */
export function fromTable(table: readonly (readonly string[])[]): SheetRow[] {
  const [head = [], ...body] = table;
  const titles = head.map((title) => title.trim().toLowerCase());
  const [scene, part, original, text, id] = HEADERS.map((title) => titles.indexOf(title.toLowerCase())) as [number, number, number, number, number];
  const missing = HEADERS.filter((_, i) => i >= 2 && [original, text, id][i - 2]! < 0);
  if (missing.length) throw new Error(`This is not a script sheet. It has no column called ${missing.map((title) => `"${title}"`).join(' or ')}. Download a new sheet and edit that one.`);
  return body.filter((row) => row.some((cell) => cell.trim())).map((row) => ({
    scene: row[scene]?.trim() ?? '', part: row[part]?.trim() ?? '', original: row[original] ?? '', text: row[text] ?? '', id: row[id]?.trim() ?? '',
  }));
}
