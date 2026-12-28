import type { LayerMotion, Scene, ShapeElement } from '@openheygen/contracts';
import { describe, expect, test } from 'vitest';
import { layerPose, layerRest } from '../src/layer-motion.ts';
import { createScene } from '../src/project.ts';

const box: ShapeElement = { id: 'b', name: 'Box', type: 'shape', shape: 'rect', color: '#000', x: 0.4, y: 0.2, w: 0.2, h: 0.1, from: 0.2, to: 0.8 };
const take = { durationSec: 10, createdAt: 1, segments: [], inputHash: 't', talkingPhotoProviderId: null, wordTiming: 'provider' as const, words: [{ text: 'one', start: 1, end: 3 }, { text: 'two', start: 4, end: 6 }] };
const scene: Scene = { ...createScene(), script: 'one two', take };
const at = (motion: LayerMotion | undefined, time: number, layer = box) => layerPose(scene, { ...layer, ...(motion ? { motion } : {}) }, time);
const rest = { alpha: 1, dx: 0, dy: 0, scale: 1 };

describe('layers that move', () => {
  test('stay in place without motion', () => { for (const t of [2, 5, 8]) expect(at(undefined, t)).toEqual(rest); });
  test('fade in and out inside the time they are shown', () => {
    const motion: LayerMotion = { in: { effect: 'fade', seconds: 1 }, out: { effect: 'fade', seconds: 2 } };
    expect(at(motion, 2).alpha).toBe(0); expect(at(motion, 2.5).alpha).toBeCloseTo(0.875); expect(at(motion, 3)).toEqual(rest); expect(at(motion, 6)).toEqual(rest);
    expect(at(motion, 7).alpha).toBeCloseTo(0.875); expect(at(motion, 8).alpha).toBe(0);
    expect(layerRest(scene, { ...box, motion })).toEqual({ from: 3, to: 6 });
  });
  test('grow from nothing and shrink back', () => {
    expect(at({ in: { effect: 'grow', seconds: 1 } }, 2).scale).toBe(0); expect(at({ out: { effect: 'grow', seconds: 1 } }, 8).scale).toBe(0); expect(at({ in: { effect: 'grow', seconds: 1 } }, 7.9)).toEqual(rest);
  });
  test.each([['left', -0.6, 0], ['right', 0.6, 0], ['top', 0, -0.3], ['bottom', 0, 0.8]] as const)('slide from the %s starts just outside the frame', (side, dx, dy) => {
    const pose = at({ in: { effect: 'slide', side, seconds: 1 } }, 2);
    expect(pose.dx).toBeCloseTo(dx); expect(pose.dy).toBeCloseTo(dy); expect(pose.alpha).toBe(1);
  });
  test('share the time when a layer is too short for both', () => {
    const motion: LayerMotion = { in: { effect: 'fade', seconds: 3 }, out: { effect: 'fade', seconds: 1 } }; const short = { ...box, from: 0.2, to: 0.4 };
    const { from, to } = layerRest(scene, { ...short, motion }); expect(from).toBeCloseTo(3.5); expect(to).toBeCloseTo(3.5);
    expect(at(motion, 3.5, short).alpha).toBeCloseTo(1);
    for (const same of [{ ...box, from: 0.5, to: 0.5 }]) for (const v of Object.values(at(motion, 5, same))) expect(Number.isFinite(v)).toBe(true);
  });
  test('follow script words', () => {
    const motion: LayerMotion = { in: { effect: 'fade', seconds: 0.5 } }; const cued = { ...box, cue: { start: 1, end: 1 } };
    expect(at(motion, 4, cued).alpha).toBe(0); expect(at(motion, 4.5, cued)).toEqual(rest);
  });
});
