import type { Project, Scene, Word } from '@openheygen/contracts';
import { describe, expect, test } from 'vitest';
import { pacingIssues } from '../src/pacing.ts';
import { createProject, createScene } from '../src/project.ts';

/** A generated scene whose voice says every word in `each` seconds. */
function spoken(script: string, each: number): Scene {
  const words: Word[] = script.split(' ').map((text, i) => ({ text, start: i * each, end: (i + 1) * each }));
  return { ...createScene(), script, take: { inputHash: 'x', segments: [], words, durationSec: words.length * each, createdAt: 1, talkingPhotoProviderId: null, wordTiming: 'provider' } };
}
const project = (scene: Scene, captions = true): Project => { const p = createProject(); return { ...p, scenes: [scene], captions: { ...p.captions, enabled: captions } }; };
const kinds = (p: Project) => pacingIssues(p).map((i) => i.kind);
const script = 'Our new release helps every team plan their weekly work without long meetings at all';

describe('pacing', () => {
  test('says nothing about a comfortable pace', () => expect(kinds(project(spoken(script, 0.4)))).toEqual([]));
  test('warns about a rushed voice and its captions', () => expect(kinds(project(spoken(script, 0.18)))).toEqual(['captions', 'fast']));
  test('leaves captions alone when they are off', () => expect(kinds(project(spoken(script, 0.18), false))).toEqual(['fast']));
  test('warns about a dragging voice', () => expect(kinds(project(spoken(script, 0.9)))).toEqual(['slow']));
  test('does not judge a scene that only has estimated timing', () => expect(kinds(project({ ...createScene(), script }))).toEqual([]));
});
