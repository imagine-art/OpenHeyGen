import { expect, test } from 'vitest';
import { importSpreadsheet } from './spreadsheet.ts';

const csv = (bytes: Uint8Array<ArrayBuffer>) => importSpreadsheet(new File([bytes], 'scripts.csv'), new AbortController().signal);

test('asks for UTF-8 instead of replacing characters it cannot read', async () => {
  // "Café" as saved by a Windows-1252 spreadsheet.
  const bytes = new Uint8Array([...new TextEncoder().encode('title,script\nCaf'), 0xe9, ...new TextEncoder().encode(',Welcome.\n')]);
  await expect(csv(bytes)).rejects.toThrow(/UTF-8/);
});

test('reads UTF-8 with or without a byte order mark', async () => {
  for (const mark of ['', '\uFEFF']) {
    const sheet = await csv(new TextEncoder().encode(mark + 'title,script\nCafé,Welcome “friends”.\n'));
    expect(sheet.headers).toEqual(['title', 'script']);
    expect(sheet.data[0]).toEqual(['Café', 'Welcome “friends”.']);
  }
});
