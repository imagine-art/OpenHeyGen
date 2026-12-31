import type { Project, Scene } from '@openheygen/contracts';
import { describe, expect, test } from 'vitest';
import { buildCues, buildSrt, CAPTION_STYLES, cueAt, estimateWords, placeWords } from '../src/captions.ts';
import { sceneInputHash } from '../src/hash.ts';
import { createProject, createScene } from '../src/project.ts';
import { chunkScript, estimateSpeechSeconds } from '../src/speech.ts';
import { joinWords, tokenize, truncate } from '../src/text.ts';

const squash = (s: string) => s.replace(/\s/g, '');

test.each(['😀', '👨‍👩‍👧', 'e\u0301', 'नि'])('truncate keeps %s whole or leaves it out', (mark) => {
  const text = `ab${mark}cd`; const end = 2 + mark.length;
  for (let max = 2; max < end; max++) expect(truncate(text, max)).toBe('ab');
  expect(truncate(text, end)).toBe(`ab${mark}`);
  expect(truncate(text, 99)).toBe(text);
});

describe('speech length', () => {
  test('is close to normal reading speed', () => {
    const text = 'Our team builds small tools that help people finish their work and get home on time every day. '.repeat(3);
    const perMinute = text.trim().split(/\s+/).length / (estimateSpeechSeconds(text) / 60);
    expect(perMinute).toBeGreaterThan(120); expect(perMinute).toBeLessThan(190);
  });
  test('follows speed and survives empty text', () => {
    expect(estimateSpeechSeconds('Hello world', 2)).toBeCloseTo(estimateSpeechSeconds('Hello world') / 2);
    expect(estimateSpeechSeconds('  ')).toBe(0); expect(estimateSpeechSeconds('Hi', 0)).toBeGreaterThan(0);
    expect(estimateSpeechSeconds('今天天气很好我们去公园')).toBeGreaterThan(2);
  });
});

describe('chunkScript', () => {
  test('cuts at sentences first', () => {
    expect(chunkScript('One two three. Four five six. Seven eight.', { maxChars: 32, maxSeconds: 99 })).toEqual(['One two three. Four five six.', 'Seven eight.']);
  });
  test('does not cut decimals or before a closing quote', () => {
    expect(chunkScript('It costs 3.50 now. "Good." Yes', { maxChars: 27, maxSeconds: 99 })).toEqual(['It costs 3.50 now. "Good."', 'Yes']);
  });
  test.each([
    ['English', 'The plan is simple, and it works: we listen, we build, we ship. Then we do it again! '.repeat(20)],
    ['Chinese', '今天我们介绍一个新的工具，它可以把文字变成视频。你只需要一张照片和一段文字！'.repeat(20)],
    ['Arabic', 'مرحبا بكم في هذا العرض، هل أنتم مستعدون؟ سنبدأ الآن؛ شكرا لكم۔ '.repeat(20)],
    ['no breaks', 'a'.repeat(900)], ['emoji', '👨‍👩‍👧‍👦'.repeat(60)],
  ])('%s fits both limits and loses nothing', (_name, text) => {
    const parts = chunkScript(text, { maxChars: 120, maxSeconds: 9 });
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) { expect(p.length).toBeLessThanOrEqual(120); expect(estimateSpeechSeconds(p)).toBeLessThanOrEqual(9.001); }
    expect(squash(parts.join(''))).toBe(squash(text));
  });
  test('Chinese and Arabic parts end at punctuation', () => {
    for (const p of chunkScript('今天我们介绍一个新的工具。它可以把文字变成视频。你只需要一张照片！', { maxChars: 28, maxSeconds: 99 })) expect(p).toMatch(/[。！]$/);
    for (const p of chunkScript('هل أنتم مستعدون؟ سنبدأ العرض الآن۔ شكرا لكم جميعا۔', { maxChars: 36, maxSeconds: 99 })) expect(p).toMatch(/[؟۔]$/);
  });
  test('impossible limits still finish', () => { expect(chunkScript('abc', { maxChars: 0, maxSeconds: 0 })).toEqual(['a', 'b', 'c']); expect(chunkScript(' \n ', { maxChars: 5, maxSeconds: 5 })).toEqual([]); });
});

describe('scene hash', () => {
  const scene: Scene = { ...createScene(), script: 'Hello', avatarId: 'a', voice: { providerId: 'p', voiceId: 'v', name: 'V', speed: 1, volume: 1 } };
  const hash = (patch: Partial<Scene> = {}) => sceneInputHash({ ...scene, ...patch }, '480p', 'face');
  test('ignores what is drawn or mixed later', async () => {
    const same = await hash();
    for (const patch of [
      { id: 'other' }, { script: ' Hello\r\n' }, { voice: { ...scene.voice!, name: 'Renamed', volume: 0.2 } }, { background: { kind: 'color' as const, color: '#000' } },
      { layout: { mode: 'circle' as const, radius: 1, x: 0, y: 0, scale: 2 } }, { elements: [{ id: 'e', name: 'T', type: 'text' as const, text: 'x', color: '#000', size: 20, weight: 400 as const, align: 'left' as const, x: 0, y: 0, w: 1, h: 1, from: 0, to: 1 }] },
    ]) expect(await hash(patch)).toBe(same);
  });
  test('changes with the voice or the face', async () => {
    const all = [await hash(), await hash({ script: 'Hello!' }), await hash({ avatarId: 'b' }), await hash({ motionPrompt: 'nod' }), await hash({ audioAssetId: 'rec' }),
      await hash({ voice: { ...scene.voice!, speed: 1.1 } }), await hash({ voice: { ...scene.voice!, voiceId: 'w' } }), await sceneInputHash(scene, '720p', 'face'), await sceneInputHash(scene, '480p', 'other')];
    expect(new Set(all).size).toBe(all.length);
  });
  test('a recording ignores script and voice', async () => { expect(await hash({ audioAssetId: 'r', script: 'x', voice: null })).toBe(await hash({ audioAssetId: 'r' })); });
  test('is stable between versions', async () => { expect(await sceneInputHash({ ...createScene(), script: 'x' }, '480p', 'f')).toMatchInlineSnapshot(`"da42e44f8b0ece07b24f7c8b1354ee4c4d92f8af92d0f5d8a0c9de0063f516a9"`); });
});

describe('captions', () => {
  test('styles have unique ids', () => { expect(new Set(CAPTION_STYLES.map((s) => s.id)).size).toBe(CAPTION_STYLES.length); });
  test('estimated words fill the time in order', () => {
    const words = estimateWords('Hello big world. Bye', 10, 5);
    expect(words[0]!.start).toBe(5); expect(words.at(-1)!.end).toBeCloseTo(15);
    words.slice(1).forEach((w, i) => expect(w.start).toBeCloseTo(words[i]!.end));
  });
  test('text without spaces is split and joined back unchanged', () => {
    const text = '今天天气很好，我们去公园。'; const words = tokenize(text).map((t) => t.text);
    expect(words.length).toBeGreaterThan(3); expect(joinWords(words)).toBe(text);
    expect(joinWords(tokenize('안녕하세요 여러분').map((t) => t.text))).toBe('안녕하세요 여러분');
  });
  test('provider timing is kept in order and inside the audio', () => {
    expect(placeWords([{ text: 'a', start: -1, end: 1 }, { text: ' ', start: 1, end: 1 }, { text: 'b', start: 0.5, end: 9 }, { text: 'c', start: NaN, end: 2 }], 3, 10))
      .toEqual([{ text: 'a', start: 10, end: 11 }, { text: 'b', start: 10.5, end: 13 }]);
  });
  test('cues break at sentences and stay briefly after speech', () => {
    const cues = buildCues([{ text: 'One.', start: 0, end: 1 }, { text: 'Two', start: 1, end: 2 }, { text: 'three', start: 5, end: 6 }]);
    expect(cues.map((c) => c.words.length)).toEqual([1, 1, 1]);
    expect(cueAt(cues, 2.2)).toBe(cues[1]); expect(cueAt(cues, 3)).toBeUndefined(); expect(cueAt(cues, 5)).toBe(cues[2]);
  });
  test('cues do not break after an abbreviation', () => {
    const cues = (text: string) => buildCues(estimateWords(text, 6), 74, 6).map((c) => joinWords(c.words.map((w) => w.text)));
    expect(cues('Dr. Smith moved to the U.S. in 1999. Mr. Lee paid $3.50.')).toEqual(['Dr. Smith moved to the U.S. in 1999.', 'Mr. Lee paid $3.50.']);
    expect(cues('Ask J. K. Lee (Prof. Lee) for tools, e.g. a saw. Thanks!')).toEqual(['Ask J. K. Lee (Prof. Lee) for tools, e.g. a saw.', 'Thanks!']);
    expect(cues('Is it no? No. Then go. Now!')).toEqual(['Is it no?', 'No.', 'Then go.', 'Now!']);
  });
  test('SRT adds up scene lengths', () => {
    const take = (words: Array<[string, number, number]>, durationSec: number) => ({ inputHash: '', segments: [], durationSec, createdAt: 1, talkingPhotoProviderId: 'f', words: words.map(([text, start, end]) => ({ text, start, end })) });
    const project: Project = { ...createProject(), scenes: [{ ...createScene(), take: take([['Hi', 0, 0.5], ['all.', 0.5, 1]], 3661.5) }, { ...createScene(), take: take([['Bye.', 0.25, 1]], 2) }] };
    expect(buildSrt(project)).toBe('1\n00:00:00,000 --> 00:00:01,000\nHi all.\n\n2\n01:01:01,750 --> 01:01:02,500\nBye.\n');
    expect(buildSrt(createProject())).toBe('');
  });
});
