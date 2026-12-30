import { expect, it } from 'vitest';
import { readNotes } from '@openheygen/contracts';
import { createProject, createScene } from '@openheygen/studio-core';
import { projectAssetIds } from '../pages/common/projects.ts';
import { motionDirection, voiceDirection } from './directions.ts';
import { branches, interactivePage } from './interactive.ts';

it('maps supported motion words and clamps timing', () => {
  expect(motionDirection('Rise, fade out 0.4s')).toEqual({
    enter: 'rise',
    exit: 'fade',
    zoom: false,
    transitionMs: 400,
  });
  expect(motionDirection('zoom 9000ms')?.transitionMs).toBe(2000);
  expect(motionDirection('rotate')).toBeNull();
});
it('respects the voice adapter speed range', () => {
  expect(voiceDirection('fast and quiet', { min: 0.9, max: 1.1 })).toEqual({ speed: 1.1, volume: 0.65 });
  expect(voiceDirection('Calm')).toEqual({ speed: 0.85, volume: 0.8 });
  expect(voiceDirection('unrecognized')).toBeNull();
});
it('exports valid jump times without running markup in button labels', () => {
  const p = createProject();
  const second = createScene();
  p.scenes.push(second);
  p.scenes[0]!.interactions = [{ target: second.id, label: '</script><img src=x>' }];
  const graph = branches(p);
  expect(graph[0]?.actions[0]?.seek).toBe(graph[1]?.start);
  const page = interactivePage(p, 'data:video/webm;base64,YQ==');
  expect(page).not.toContain('<img');
  expect(page).toContain('\\u003c/script>');
  p.scenes.pop();
  expect(() => branches(p)).toThrow(/missing destination/);
});
it('retains authored replies when reopening a project and skips deleted scenes', () => {
  const entry = { id: 'a', sceneId: 's', text: 'message', createdAt: 2, done: false, author: 'Pat', replyTo: 'b' };
  expect(readNotes([entry, { ...entry, id: 'b', sceneId: 'unknown' }], new Set(['s']))).toEqual([entry]);
});
it('tracks both poster and video assets for transfer and deletion', () => {
  const project = createProject();
  project.scenes[0]!.elements = [
    {
      type: 'image',
      id: 'x',
      name: 'Clip',
      from: 0,
      to: 1,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      assetId: 'poster',
      clipAssetId: 'clip',
    },
  ];
  expect(projectAssetIds(project)).toEqual(['poster', 'clip']);
});
it('reads voice directions from whole words, not from letters inside other words', () => {
  // "cloud" holds "loud", "software" holds "soft" and "breakfast" holds "fast".
  expect(voiceDirection('our cloud software')).toBeNull();
  expect(voiceDirection('the breakfast menu')).toBeNull();
  expect(voiceDirection('calm, about our cloud breakfast')).toEqual({ speed: 0.85, volume: 0.8 });
  expect(voiceDirection('calmly and softly')).toEqual({ speed: 0.85, volume: 0.65 });
  expect(voiceDirection('a bit quicker, louder')).toEqual({ speed: 1.2, volume: 1 });
});
it('reads motion speed from whole words', () => {
  expect(motionDirection('fade in the breakfast slide')?.transitionMs).toBe(500);
  expect(motionDirection('fade in quickly')?.transitionMs).toBe(200);
  expect(motionDirection('rise slowly')?.transitionMs).toBe(1000);
  // "2 slides" is a count, not two seconds.
  expect(motionDirection('zoom on 2 slides')?.transitionMs).toBe(500);
  expect(motionDirection('pop in over 1.5 seconds')?.transitionMs).toBe(1500);
  expect(motionDirection('pop in over 1 sec')?.transitionMs).toBe(1000);
});
