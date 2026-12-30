/** The layout of a script sheet: one row for each script and each text layer. */
import type { Project } from '@openheygen/contracts';

export const HEADERS = ['Scene', 'Part', 'Original', 'New text', 'ID'] as const;
/** Excel has more kinds of cells than text. It turns "60%" into 0.6 and "2 May" into a date. */
export type Cell = string | number | boolean | Date | null | undefined;
export interface SheetRow { scene: string; part: string; original: string; text: string; id: string;
  /** Why the new text cannot be trusted: the spreadsheet app made it a number or date, or cut off its end. */
  damage?: 'converted' | 'cut' }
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

/** Excel itself cannot hold more in one cell. */
export const EXCEL_CELL = 32_767;
/** A spreadsheet app could run text that starts like this as a formula, so a CSV file gets a ' in front of it. */
export const FORMULA = /^['=+@\-\t\r]/;
/** The ID in a CSV file also says that its text has the ' and how long the original was. That stays true if the file is saved as a workbook. */
const CSV_ID = /^csv:(\d+):(.+)$/s;
export const toCsvTable = (project: Project): string[][] => toTable(project).map((row, i) => (i ? row.with(4, `csv:${plain(row[2]!).length}:${row[4]}`) : row));
const withoutMark = (text: string) => (text.startsWith("'") && FORMULA.test(text.slice(1)) ? text.slice(1) : text);
const words = (cell: Cell) => String(cell ?? '');

/** Columns are found by title, so a reviewer may move them or add their own. */
export function fromTable(table: readonly (readonly Cell[])[]): SheetRow[] {
  const [head = [], ...body] = table;
  const titles = head.map((title) => words(title).trim().toLowerCase());
  const [scene, part, original, text, id] = HEADERS.map((title) => titles.indexOf(title.toLowerCase())) as [number, number, number, number, number];
  const missing = HEADERS.filter((_, i) => i >= 2 && [original, text, id][i - 2]! < 0);
  if (missing.length) throw new Error(`This is not a script sheet. It has no column called ${missing.map((title) => `"${title}"`).join(' or ')}. Download a new sheet and edit that one.`);
  return body.filter((row) => row.some((cell) => words(cell).trim())).map((row) => {
    const [, length, csvId] = CSV_ID.exec(words(row[id]).trim()) ?? [];
    const read = (cell: Cell) => (csvId ? withoutMark(words(cell)) : words(cell));
    const found: SheetRow = { scene: words(row[scene]).trim(), part: words(row[part]).trim(), original: read(row[original]), text: read(row[text]), id: csvId ?? words(row[id]).trim() };
    if (typeof (row[text] ?? '') !== 'string') found.damage = 'converted';
    else if (Number(length) > EXCEL_CELL && plain(found.original).length !== Number(length)) found.damage = 'cut';
    return found;
  });
}
