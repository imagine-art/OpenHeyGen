// @vitest-environment jsdom
import { test, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { turns } from '../../modules/podcast/script.ts';
import { readPptx } from '../slides/read.ts';
import { protectTranslation, pronunciations } from '../glossary/apply.ts';
import { newTerm } from '../glossary/terms.ts';
import { draftProject, templateCopy } from '../common/projects.ts';
import { createScene, setPronouncer, speechLanguage, spokenText, voiceInputs } from '@openheygen/studio-core';

test('PPTX uses deck order and speaker notes, leaving the visible heading in place', async () => {
  const xml = (s: string) => strToU8(s);
  const deck = zipSync({
    'ppt/presentation.xml': xml('<list xmlns:r="rel"><sldId r:id="b"/><sldId r:id="a"/></list>'),
    'ppt/_rels/presentation.xml.rels': xml(
      '<links><Relationship Id="a" Target="slides/one.xml"/><Relationship Id="b" Target="slides/two.xml"/></links>',
    ),
    'ppt/slides/one.xml': xml('<p><t>Conclusion</t></p>'),
    'ppt/slides/two.xml': xml('<p><t>Introduction</t></p>'),
    'ppt/slides/_rels/two.xml.rels': xml('<links><Relationship Id="n" Target="../notesSlides/n.xml"/></links>'),
    'ppt/notesSlides/n.xml': xml('<p><t>Welcome!</t></p>'),
  });
  expect(await readPptx(deck, new AbortController().signal)).toEqual([
    { text: 'Introduction', script: 'Welcome!' },
    { text: 'Conclusion', script: 'Conclusion' },
  ]);
});
test('podcast continuation and labelled turns', () => {
  expect(turns('Host: A\nGuest: B\ncontinues\nHost: C')).toEqual([
    { speaker: 0, text: 'A' },
    { speaker: 1, text: 'B continues' },
    { speaker: 0, text: 'C' },
  ]);
  expect(() => turns('Guest:')).toThrow();
});
test('pronunciations match word boundaries and translation tokens survive only verbatim', () => {
  const t = newTerm([], 'A.B', false);
  t.say = [{ language: '', text: 'aye bee', id: 'a' }];
  t.translate = [{ language: 'Dutch', text: 'Naam', id: 'b' }];
  expect(pronunciations([t])('a.b and AxB and A.Bc')).toBe('aye bee and AxB and A.Bc');
  const { inputs, restore } = protectTranslation([t], 'Dutch', ['Hello A.B']);
  expect(restore(inputs[0]!.replace('Hello', 'Hallo'), 0)).toBe('Hallo Naam');
  expect(() => restore('Hallo', 0)).toThrow();
});
test('a scene without its own language uses the voice language for pronunciation', () => {
  const term = newTerm([], 'Nova', false);
  term.say = [
    { language: '', text: 'No vah', id: 'all' },
    { language: 'Spanish', text: 'No ba', id: 'es' },
    { language: 'Italian', text: 'No va', id: 'it' },
  ];
  const voice = { providerId: 'cloud', voiceId: 'v', name: 'V', speed: 1, volume: 1, language: 'Spanish' };
  const scene = { ...createScene(), script: 'Nova', voice };
  setPronouncer((text, language) => pronunciations([term], language)(text));
  try {
    expect(speechLanguage(scene)).toBe('Spanish');
    expect(spokenText(scene)).toBe('No ba');
    // A scene language wins over the voice language, and no language at all uses the all-languages rule.
    expect(spokenText({ ...scene, language: 'Italian' })).toBe('No va');
    expect(spokenText({ ...scene, voice: { ...voice, language: undefined } })).toBe('No vah');
    // A different voice language changes the spoken text, so a saved take is no longer current.
    expect(voiceInputs({ ...scene, voice: { ...voice, language: undefined } })).not.toEqual(voiceInputs(scene));
  } finally { setPronouncer((text) => text); }
});
test('template edits do not mutate the original', () => {
  const p = draftProject({ scripts: ['Foo'] });
  const t = templateCopy(p);
  t.scenes[0]!.script = 'Bar';
  expect(p.scenes[0]!.script).toBe('Foo');
  expect(t.template).toBe(true);
  expect(t.id).not.toBe(p.id);
});
