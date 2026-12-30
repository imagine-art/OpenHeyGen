import { expect, test } from 'vitest';
import { readDocument } from '../../pages/common/draft-text.ts';
import { readScriptFile } from '../../pages/translate/intake.ts';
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

test('subtitle and script files are not read with replaced characters either', async () => {
  const bytes = new Uint8Array([...new TextEncoder().encode('1\n00:00:01,000 --> 00:00:02,000\nCaf'), 0xe9, 10]);
  await expect(readScriptFile(new File([bytes], 'talk.srt'), 10)).rejects.toThrow(/UTF-8/);
  await expect(readDocument(new File([bytes], 'talk.srt'))).rejects.toThrow(/UTF-8/);
});
