/** How a layer moves while it appears and disappears. Pure maths, so preview, export and thumbnails agree. */
import type { LayerMove, Scene, SceneElement } from '@openheygen/contracts';
import { layerTiming, scriptTrack } from './layer-timing.ts';

/** dx and dy are fractions of the frame. scale is around the middle of the layer. */
export interface LayerPose { alpha: number; dx: number; dy: number; scale: number }
const REST: LayerPose = { alpha: 1, dx: 0, dy: 0, scale: 1 };

type Moving = Pick<SceneElement, 'cue' | 'from' | 'to' | 'motion'>;
/** When each part starts and ends, in seconds of the scene. A layer too short for both moves shortens them by the same share. */
function moments(scene: Scene, layer: Moving) {
  const { duration } = scriptTrack(scene); const { from, to } = layerTiming(scene, layer);
  const start = from * duration; const end = to * duration;
  const wanted = (layer.motion?.in?.seconds ?? 0) + (layer.motion?.out?.seconds ?? 0);
  const share = wanted > end - start ? Math.max(0, end - start) / wanted : 1;
  return { start, end, settled: start + (layer.motion?.in?.seconds ?? 0) * share, leaving: end - (layer.motion?.out?.seconds ?? 0) * share };
}

/** The seconds between appearing and disappearing, when the layer is in its own place. */
export function layerRest(scene: Scene, layer: Moving): { from: number; to: number } {
  const { settled, leaving } = moments(scene, layer);
  return { from: settled, to: leaving };
}

/** amount goes from 0, not here yet, to 1, in place. */
function pose(move: LayerMove, amount: number, box: Pick<SceneElement, 'x' | 'y' | 'w' | 'h'>): LayerPose {
  const left = Math.min(1, Math.max(0, 1 - amount));
  const eased = 1 - left ** 3; const away = 1 - eased;
  if (move.effect !== 'slide') return move.effect === 'fade' ? { ...REST, alpha: eased } : { ...REST, scale: eased };
  // Far enough that the whole layer starts outside the frame, wherever it is.
  switch (move.side) {
    case 'right': return { ...REST, dx: Math.max(0, 1 - box.x) * away };
    case 'top': return { ...REST, dy: -Math.max(0, box.y + box.h) * away };
    case 'bottom': return { ...REST, dy: Math.max(0, 1 - box.y) * away };
    default: return { ...REST, dx: -Math.max(0, box.x + box.w) * away };
  }
}

export function layerPose(scene: Scene, layer: SceneElement, timeSec: number): LayerPose {
  const { motion } = layer;
  if (!motion?.in && !motion?.out) return REST;
  const { start, end, settled, leaving } = moments(scene, layer);
  if (motion.in && timeSec < settled) return pose(motion.in, (timeSec - start) / (settled - start), layer);
  if (motion.out && timeSec > leaving) return pose(motion.out, (end - timeSec) / (end - leaving), layer);
  return REST;
}
