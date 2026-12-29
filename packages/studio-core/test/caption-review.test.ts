import { expect, test } from 'vitest';
import { createProject, createScene } from '../src/project.ts';
import { reviewCaptions } from '../src/caption-review.ts';
import { buildSrt } from '../src/captions.ts';
import type { Scene } from '@openheygen/contracts';

const take = (text: string, start: number, end: number, durationSec: number): Scene => ({
  ...createScene(), script: text,
  take: { inputHash: '', segments: [], durationSec, createdAt: 1, talkingPhotoProviderId: 'fixture',
    words: [{ text, start, end }], wordTiming: 'provider' },
});

test('findings use the same absolute scene clock as subtitle downloads, not the active scene clock', () => {
  const project = createProject();
  project.scenes = [{ ...createScene(), silentDurationSec: 8 }, take('A'.repeat(80), 0.25, 0.75, 3)];
  project.captions.enabled = false;
  const result = reviewCaptions(project);
  expect(result.cues).toBe(1);
  expect(result.estimatedScenes).toBe(0);
  expect(result.issues.map(({at,kind,sceneNumber,cueNumber}) => [at,kind,sceneNumber,cueNumber]))
    .toEqual([[8.25,'short',2,1],[8.25,'fast',2,1],[8.25,'long',2,1]]);
  expect(buildSrt(project)).toContain('00:00:08,250 --> 00:00:08,750');
});

test('a silent scene is not marked missing; a recording without caption text is', () => {
  const project = createProject();
  project.scenes = [{ ...createScene(), silentDurationSec: 2 }, { ...createScene(), audioAssetId: 'recording' }];
  const { issues, cues } = reviewCaptions(project);
  expect(cues).toBe(0);
  expect(issues).toMatchObject([{ sceneNumber: 2, at: 2, kind: 'missing', cueNumber: null }]);
});

test('grapheme clusters count once and estimated narration is clearly separated from findings', () => {
  const project = createProject();
  project.scenes = [take('👩‍👩‍👦'.repeat(10), 0, 1, 1), { ...createScene(), script: 'A draft sentence.' }];
  const result = reviewCaptions(project);
  expect(result.estimatedScenes).toBe(1);
  expect(result.issues.filter(x => x.sceneNumber === 1)).toEqual([]);
});

test('manual recording ranges are reviewed instead of estimated word timings', () => {
  const project = createProject();
  project.scenes = [{ ...createScene(), script: 'A very quick line.', audioAssetId: 'rec',
    captionTiming: { durationSec: 5, ranges: [{ start: 3, end: 3.2 }] } }];
  const result = reviewCaptions(project);
  expect(result.estimatedScenes).toBe(0);
  expect(result.issues.map(x => [x.at, x.kind])).toEqual([[3, 'short'], [3, 'fast']]);
});
