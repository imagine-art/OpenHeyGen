import Papa from 'papaparse';
import type { SheetData } from 'read-excel-file/browser';
import { paragraphs, titleFrom } from '../../pages/common/script-text.ts';

export const starterCSV = Papa.unparse([
  {
    title: 'Our first morning',
    script: 'Welcome to the garden, everyone.\n\nPick up a pair of gloves at the gate.',
    'team name': 'Greenway Garden', date: 'March', 'change one': 'the seeds are in',
    'change two': 'the herbs have sprouted', 'change three': 'the paths are clear',
    'one clear action': 'pick a watering day', day: 'Friday', contact: 'the welcome desk',
  },
  {
    title: 'Planting time',
    script: 'Find the bed marked "Herbs".\n\nLeave a hand’s width between the seedlings.',
    'team name': 'Orchard Club', date: 'April', 'change one': 'the apple trees are in bloom',
    'change two': 'our bees are back', 'change three': 'the greenhouse is open',
    'one clear action': 'book a garden tour', day: 'Sunday', contact: 'the tour desk',
  },
], { escapeFormulae: true });

/** Columns stay positional. An unexpected header can never become a property name. */
export function readSheet(text: string) {
  const rows: string[][] = [];
  Papa.parse<string[]>(text, {
    skipEmptyLines: 'greedy',
    step({ data: row, errors }) {
      // Papa can't infer a delimiter for a single column.
      if (errors.some(e => e.code !== 'UndetectableDelimiter' || row.length !== 1))
        throw Error('Check the commas and quotes in the spreadsheet, then save it as CSV again.');
      // Count actual records rather than truncating the input at a physical line number.
      if (rows.length > 100) throw Error('Use a header row followed by 1 to 100 entries.');
      rows.push(row);
    },
  });
  return columns(rows);
}

export async function importSpreadsheet(file: File, signal: AbortSignal) {
  if (/\.csv$/i.test(file.name)) {
    let text: string;
    // file.text() would swap unreadable bytes for placeholders, and they would end up in the narration.
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw Error('Save this spreadsheet as UTF-8 CSV or XLSX so all characters can be read.'); }
    signal.throwIfAborted();
    return readSheet(text);
  }
  if (!/\.xlsx$/i.test(file.name)) throw Error('Choose a CSV or Excel (.xlsx) spreadsheet.');
  const [{ readSheet: firstSheet }, { unzipSync }] = await Promise.all([
    import('read-excel-file/browser'), import('fflate'),
  ]);
  signal.throwIfAborted();
  const bytes = new Uint8Array(await file.arrayBuffer());
  let expanded = 0;
  let rows: SheetData;
  // Check the archive directory without inflating the workbook twice.
  try {
    unzipSync(bytes, { filter(entry) {
      expanded += entry.originalSize;
      if (expanded > 16 * 1024 ** 2) throw Error();
      return false;
    } });
    rows = await firstSheet(bytes, 1);
  } catch {
    throw Error('Could not read this workbook. Save the script sheet as CSV and import it again.');
  }
  signal.throwIfAborted();
  return columns(rows.map(row => row.map(cell =>
    cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell ?? ''),
  )).filter(row => row.some(cell => cell.trim())));
}

function columns(rows: string[][]) {
  const [head = [], ...data] = rows;
  const headers = head.map(name => name.trim());
  if (!data.length || data.length > 100) throw Error('Use a header row followed by 1 to 100 entries.');
  if (headers.some(name => !name) || new Set(headers.map(name => name.toLowerCase())).size !== headers.length)
    throw Error('Give every column a different name in the first row.');
  const mismatch = data.findIndex(row => row.length !== headers.length);
  if (mismatch >= 0) throw Error('Check row ' + (mismatch + 2) + '. Use the same number of columns as the header.');
  const field = (label: string) => headers.findIndex(name => name.toLowerCase() === label);
  return { headers, data, script: field('script'), title: field('title') };
}

export type Sheet = ReturnType<typeof readSheet>;
export function sheetDrafts({ data, script, title }: Sheet) {
  if (script < 0 || script === title) return [];
  return data.flatMap(row => {
    const scripts = paragraphs(row[script] || '');
    if (!scripts.length) return [];
    return [{ title: row[title]?.trim() || titleFrom(scripts[0]!), scripts }];
  });
}
