import type { ExportedVideo } from '@openheygen/contracts';
import type { StudioStore } from '@openheygen/studio-core';
import { dataUrl } from '../../modules/common/html.ts';
import { checkShare } from '../watch/host.ts';
import { videoBlob } from './file.ts';

const MAX_BYTES = 200 * 1024 ** 2;
const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** One web page with the videos inside. It has no script. In parts, so that the videos are not joined into one long text. */
export function galleryPage(name: string, videos: Array<{ title: string; data: string }>): string[] {
  return [`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(name)}</title>
<style>body{margin:0 auto;max-width:960px;padding:24px 16px;font:16px/1.4 system-ui,sans-serif;background:#111;color:#fff}h1,h2{overflow-wrap:anywhere}ul{list-style:none;padding:0;display:grid;gap:24px;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))}video{width:100%;max-height:70vh;border-radius:12px;background:#000}h2{font-size:16px;margin:8px 0 0}</style></head>
<body><h1>${escapeHtml(name)}</h1><ul>
`, ...videos.flatMap((v) => ['<li><video controls playsinline preload="metadata" src="', escapeHtml(v.data), `"></video><h2>${escapeHtml(v.title)}</h2></li>\n`]),
  '</ul></body></html>'];
}

/** The videos of a collection as one file to send. Nothing is uploaded. */
export async function collectionPage(store: StudioStore, name: string, videos: ExportedVideo[], signal: AbortSignal): Promise<Blob> {
  const wrap = (v: ExportedVideo, e: unknown) =>
    new Error(`"${v.title}": ${e instanceof Error ? e.message : 'This video could not be shared.'}`, { cause: e });
  const verify = (v: ExportedVideo) => checkShare(store, v).catch((e: unknown) => { throw wrap(v, e); });
  // Check every video before reading or encoding any media so a blocked item fails fast.
  for (const v of videos) {
    signal.throwIfAborted();
    await verify(v);
  }
  let size = 0; const items: Array<{ title: string; data: string }> = [];
  for (const v of videos) {
    signal.throwIfAborted();
    // Re-check right before reading each file in case permission was withdrawn mid-export.
    await verify(v);
    const file = await videoBlob(store, v).catch((e: unknown) => { throw wrap(v, e); });
    size += file.size;
    if (size > MAX_BYTES) throw new Error('These videos are over 200 MB together. Take some out of the collection.');
    items.push({ title: v.title, data: await dataUrl(file, signal) });
  }
  return new Blob(galleryPage(name, items), { type: 'text/html' });
}
