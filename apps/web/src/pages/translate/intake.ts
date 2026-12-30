import { importCaptions } from '../platform/caption-track.ts';
import type { DubCue } from './dubbing.ts';
import { readUtf8 } from '../common/script-text.ts';

/** The example presenter speaks the script recorded in docs/showcase-video.json. */
export function postcardScript(seconds: number): DubCue[] {
  return [{ start: 0, end: Math.floor(seconds * 1000) / 1000,
    text: 'Take a quiet moment. Listen to the waves, and breathe in the fresh sea air.' }];
}

export async function readScriptFile(file: File, seconds: number): Promise<DubCue[]> {
  if (!/\.(srt|vtt|txt|md)$/i.test(file.name) || file.size > 2 * 1024 ** 2)
    throw Error('Choose an SRT, WebVTT, text or Markdown file up to 2 MB.');
  return importCaptions(await readUtf8(file), file.name, seconds);
}
