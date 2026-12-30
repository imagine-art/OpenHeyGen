/** Reads and writes script sheets as Excel or CSV files. Everything happens in the browser. */
import type { Project } from '@openheygen/contracts';
import { fromTable, toTable, type SheetRow } from './rows.ts';

export type SheetFormat = 'xlsx' | 'csv';
const MAX_BYTES = 10 * 1024 ** 2;
const MAX_OPENED = 64 * 1024 ** 2;
const MAX_ROWS = 10_000;
/** Excel itself cannot hold more in one cell. */
const EXCEL_CELL = 32_767;
/** A spreadsheet app could run text that starts like this as a formula, so a CSV file gets a ' in front of it. */
const FORMULA = /^['=+@\-\t\r]/;

export async function writeScriptSheet(project: Project, format: SheetFormat): Promise<Blob> {
  const table = toTable(project);
  if (format === 'csv') {
    const { default: Papa } = await import('papaparse');
    // The mark at the start tells Excel that the file is UTF-8.
    return new Blob(['\uFEFF', Papa.unparse(table, { escapeFormulae: FORMULA })], { type: 'text/csv;charset=utf-8' });
  }
  if (table.some((row) => row.some((cell) => cell.length > EXCEL_CELL))) throw new Error('One of the scripts is too long for an Excel cell. Download the CSV file instead.');
  const { default: write } = await import('write-excel-file/browser');
  const cells = table.map((row, index) => row.map((value) => ({ value, type: String, wrap: true, alignVertical: 'top' as const, ...(index === 0 && { fontWeight: 'bold' as const }) })));
  return write(cells, { columns: [8, 24, 60, 60, 40].map((width) => ({ width })), stickyRowsCount: 1 }).toBlob();
}

async function excelTable(file: File): Promise<string[][]> {
  const [{ default: read }, { unzipSync }] = await Promise.all([import('read-excel-file/browser'), import('fflate')]);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let opened = 0;
  try {
    // Reads the list of parts only, so a small file cannot unpack into a huge one.
    unzipSync(bytes, { filter: (part) => { opened += part.originalSize; return false; } });
    if (opened <= MAX_OPENED) return (await read(bytes, { parseNumber: (value) => value }))[0]!.data.map((row) => row.map((cell) => String(cell ?? '')));
  } catch { throw new Error('This workbook could not be read. Save it as an unlocked .xlsx file, or as CSV UTF-8.'); }
  throw new Error('This workbook is too large when opened. Remove other sheets and pictures from it.');
}

async function csvTable(file: File): Promise<string[][]> {
  const { default: Papa } = await import('papaparse');
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
  catch { throw new Error('Some letters in this file cannot be read. Save it as CSV UTF-8 or as .xlsx.'); }
  const { data, errors } = Papa.parse<string[]>(text, { delimitersToGuess: [',', ';', '\t'], skipEmptyLines: 'greedy' });
  if (errors.some((error) => error.code !== 'UndetectableDelimiter')) throw new Error('The quotation marks in this file do not match up. Save it again from your spreadsheet app.');
  return data.map((row) => row.map((cell) => (cell.startsWith("'") && FORMULA.test(cell.slice(1)) ? cell.slice(1) : cell)));
}

export async function readScriptSheet(file: File): Promise<SheetRow[]> {
  const excel = /\.xlsx$/i.test(file.name);
  if (!excel && !/\.csv$/i.test(file.name)) throw new Error('Choose the .xlsx or .csv script sheet.');
  if (file.size > MAX_BYTES) throw new Error('This file is over 10 MB. Remove other sheets and pictures from it.');
  const table = await (excel ? excelTable(file) : csvTable(file));
  if (table.length > MAX_ROWS + 1) throw new Error('This sheet has over 10,000 rows. Check that it is the right file.');
  return fromTable(table);
}
