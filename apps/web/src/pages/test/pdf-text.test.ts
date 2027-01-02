import { expect, test } from 'vitest';
import { pdfText, type PdfText } from '../slides/pdf-text.ts';

/** One piece as pdf.js returns it: text, height on the page, letter size, and whether the line ends. */
const piece = (str: string, y: number, height = 15, hasEOL = false): PdfText => ({ str, hasEOL, height, transform: [height, 0, 0, height, 0, y] });
const end = (str: string, y: number, height = 15) => piece(str, y, height, true);

test('a change of font inside a word does not split the word', () => {
  // What pdf.js reads from a page printed by Chrome, with a large first letter, a bold syllable and a lowered figure.
  expect(pdfText([
    piece('W', 745.5, 45), piece('elcome to the garden', 745.5, 30), end('', 700.5, 0),
    piece('We', 700.5), piece(' ', 700.5, 0), piece('re', 700.5), end('built the path beside the greenhouse, and', 700.5),
    end('it now runs past the pond.', 683.3),
    piece('Second paragraph with H', 651), piece('2', 647.3, 12.5), piece('O and Open', 651), piece('Hey', 651), end('Gen in it.', 651),
    piece('It ends here.', 633.8),
  ])).toBe('Welcome to the garden\nWe rebuilt the path beside the greenhouse, and it now runs past the pond.\nSecond paragraph with H2O and OpenHeyGen in it. It ends here.');
});

test('lines written without spaces join without a space', () => {
  expect(pdfText([end('我们重新修建了小路，现在', 564), piece('它经过池塘。', 543.8)])).toBe('我们重新修建了小路，现在它经过池塘。');
});

test('a word cut at the end of a line is joined, and a typed hyphen is kept', () => {
  expect(pdfText([end('a well-', 500), end('known gar\u00ad', 480), piece('den', 460)])).toBe('a well-known garden');
  expect(pdfText([end('from 10 -', 500), piece('20 people', 480)])).toBe('from 10 - 20 people');
});

test('double spacing does not make every line a paragraph', () => {
  expect(pdfText([end('One line', 500), end('goes on', 465), end('and ends.', 430), piece('Another.', 360)])).toBe('One line goes on and ends.\nAnother.');
});

test('the next column carries on, and a page without words stays empty', () => {
  expect(pdfText([end('The path', 100), end('runs on', 80), piece('at the top.', 700)])).toBe('The path runs on at the top.');
  expect(pdfText([])).toBe('');
  expect(pdfText([end(' ', 700)])).toBe('');
});
