/**
 * Indexed WebM kept in memory. The container itself lives in webm-stream.ts, which writes the same
 * bytes to a sink; this entry point collects them so a caller without storage gets a Blob.
 */
import { MemorySink } from './export-sink.ts';
import { WebmStreamWriter, type OpusAudio, type WebmVideo } from './webm-stream.ts';

export { FPS, PACKET_MS, SAMPLE_RATE } from './webm-stream.ts';
export type { OpusAudio, WebmVideo } from './webm-stream.ts';

interface WebmOptions { width: number; height: number; durationSec: number; video: WebmVideo[]; audio: OpusAudio }

/** A fixed soundtrack that the writer can read in any order. */
function recorded({ packets }: OpusAudio) {
  return { packets, fill: async () => undefined };
}

export async function muxWebm({ width, height, durationSec, video, audio }: WebmOptions): Promise<Blob> {
  if (!video[0]?.key || video[0].ms !== 0) throw new Error('The video has no initial keyframe.');
  const sink = new MemorySink();
  const writer = new WebmStreamWriter(sink, { width, height, durationSec, audio: audio.head, source: recorded(audio) });
  await writer.start();
  for (const frame of video) await writer.pushVideo(frame);
  await writer.finish();
  return sink.blob('video/webm');
}
