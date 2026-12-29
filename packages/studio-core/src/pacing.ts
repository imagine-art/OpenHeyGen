/** Warns about scenes that will be hard to follow. Only real timing is judged: an estimate would only judge itself. */
import type { Project } from '@openheygen/contracts';
import { cueText, sceneCues, scriptTrack } from './captions.ts';
import { captionCapacity } from './compose.ts';

export interface PacingIssue { sceneId: string; sceneIndex: number; kind: 'captions' | 'fast' | 'slow'; message: string }

/** Common subtitle guides allow about 17 to 20 characters a second for adults. */
const MAX_CHARS_PER_SEC = 21;
const FAST_WPM = 190; const SLOW_WPM = 100;
/** Fewer words than this say little about how fast somebody talks. */
const MIN_WORDS = 8;
/** Written without spaces between words, so words per minute means nothing. */
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const graphemes = new Intl.Segmenter();
const length = (text: string) => [...graphemes.segment(text)].length;

export function pacingIssues(project: Project): PacingIssue[] {
  return project.scenes.flatMap((scene, sceneIndex) => {
    const { words, source } = scriptTrack(scene);
    if (source === 'estimated' || !words.length) return [];
    const issues: PacingIssue[] = [];
    const add = (kind: PacingIssue['kind'], message: string) => issues.push({ sceneId: scene.id, sceneIndex, kind, message });
    if (project.captions.enabled) {
      // The same lines the video shows: a vertical frame holds fewer characters than a wide one.
      const cues = sceneCues(scene, captionCapacity(project.aspect, project.captions));
      const rushed = cues.filter((cue, i) => {
        // A caption stays up a moment after its words, until the next one. A line timed by hand ends where it was set.
        const end = cue.exact ? cue.end : Math.min(cue.end + 0.35, cues[i + 1]?.start ?? Infinity);
        const chars = length(cueText(cue));
        return chars >= 12 && chars / Math.max(0.001, end - cue.start) > MAX_CHARS_PER_SEC;
      }).length;
      if (rushed) add('captions', `${rushed} of ${cues.length} captions change too fast to read comfortably.`);
    }
    const seconds = words.at(-1)!.end - words[0]!.start;
    if (words.length >= MIN_WORDS && seconds > 0 && !NO_SPACES.test(scene.script)) {
      const wpm = Math.round((words.length / seconds) * 60);
      if (wpm > FAST_WPM) add('fast', `The voice speaks about ${wpm} words a minute, which is fast.`);
      else if (wpm < SLOW_WPM) add('slow', `The voice speaks about ${wpm} words a minute, which is slow.`);
    }
    return issues;
  });
}
