import type { Project } from '@openheygen/contracts';
import { cueText, sceneCues, sceneDuration, scriptTrack } from './captions.ts';
import { graphemes } from './text.ts';

/** Editorial defaults, not a language-specific accessibility certification. */
export const CAPTION_REVIEW_LIMITS = { characters: 74, charactersPerSecond: 20, minimumSeconds: 1 } as const;

export type CaptionReviewKind = 'missing' | 'timing' | 'short' | 'fast' | 'long';
export interface CaptionReviewItem {
  sceneId: string;
  sceneNumber: number;
  cueNumber: number | null;
  /** Absolute project time; the review can seek to this point without generating. */
  at: number;
  text: string;
  kind: CaptionReviewKind;
  detail: string;
}

/** Review the same cues and scene clock used by the SRT / VTT downloads, including manual recording times. */
export function reviewCaptions(project: Project, limits: { characters: number; charactersPerSecond: number; minimumSeconds: number } = CAPTION_REVIEW_LIMITS) {
  const issues: CaptionReviewItem[] = [];
  let at = 0, cues = 0, estimatedScenes = 0;
  for (const [index, scene] of project.scenes.entries()) {
    const duration = sceneDuration(scene);
    const rows = sceneCues(scene, 74, 6);
    if (rows.length && (scene.script.trim() || scene.audioAssetId) && ['estimated', 'mixed'].includes(scriptTrack(scene).source)) estimatedScenes++;
    const base = { sceneId: scene.id, sceneNumber: index + 1 };
    if (!rows.length && (scene.audioAssetId || scene.take || scene.script.trim())) {
      issues.push({ ...base, cueNumber: null, at, text: '', kind: 'missing', detail: 'No caption text for this scene. Check whether it contains speech.' });
    }
    let end = 0;
    for (const [cueIndex, row] of rows.entries()) {
      cues++;
      const text = cueText(row);
      const chars = graphemes(text).length;
      const item = { ...base, cueNumber: cueIndex + 1, at: at + Math.max(0, Math.min(duration, Number.isFinite(row.start) ? row.start : 0)), text };
      const span = row.end - row.start;
      const valid = Number.isFinite(row.start) && Number.isFinite(row.end) &&
        row.start >= 0 && row.start >= end - 0.001 && row.end <= duration + 0.001 &&
        Math.round(row.end * 1000) > Math.round(row.start * 1000);
      if (!valid) {
        issues.push({ ...item, kind: 'timing', detail: 'Check overlapping, reversed or out-of-scene caption times.' });
      } else {
        if (span < limits.minimumSeconds) {
          issues.push({ ...item, kind: 'short', detail: `Visible for only ${span.toFixed(2)} seconds.` });
        }
        if (chars / span > limits.charactersPerSecond) {
          issues.push({ ...item, kind: 'fast', detail: `${Math.ceil(chars / span)} characters per second; aim for ${limits.charactersPerSecond} or fewer.` });
        }
      }
      if (Number.isFinite(row.end)) end = Math.max(end, row.end);
      if (chars > limits.characters) {
        issues.push({ ...item, kind: 'long', detail: `${chars} characters; aim for ${limits.characters} or fewer.` });
      }
    }
    at += duration;
  }
  return { cues, estimatedScenes, issues };
}
