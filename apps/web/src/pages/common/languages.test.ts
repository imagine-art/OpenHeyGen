import { expect, test } from 'vitest';
import { speechLanguage } from './languages.ts';

const codes = ['en', 'bn', 'ca', 'pt'];

test('a language on the list keeps its name for the speech model', () => {
  expect(speechLanguage('Bengali', codes)).toBe('bengali');
  expect(speechLanguage('Portuguese (Brazil)', codes)).toBe('portuguese');
});

test('a typed language gets its code when the model knows it, and none when it does not', () => {
  expect(speechLanguage('catalan', codes)).toBe('ca');
  expect(speechLanguage('Sicilian', codes)).toBeUndefined();
  expect(speechLanguage('', codes)).toBeUndefined();
});
