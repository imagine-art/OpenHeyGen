import { Button, Notice } from '@openheygen/ui-theme';
import { useState } from 'react';
import { checkPermission, decodeAudio, encodeWav, hasConsent, type StudioStore } from '@openheygen/studio-core';
import { useApp } from '../../services.tsx';
import { useTask } from '../../pages/common/use-task.ts';
import { runMedia } from '../../lib/media.ts';
import { dataUrl } from '../../editor/video-layer.ts';
import { Output, inspect, type Media } from './files.tsx';
import { mediaTimes } from './media-times.ts';

export type Reference = {
  id: string; target: string; portrait?: Media; agreed?: boolean;
  source?: { id: string; assetId: string; attestedAt: number };
};
export type SyncMode = 'cut_off' | 'loop' | 'bounce' | 'silence' | 'remap';
export type LipModel = 'lipsync-2' | 'lipsync-2-pro';
type Edit =
  | { kind: 'recast'; people: Reference[]; prompt: string; facesOnly?: boolean; keepAudio?: boolean }
  | { kind: 'lipsync'; audio: File; syncMode?: SyncMode; lipModel?: LipModel };
const limit = 11 * 1024 * 1024;
const encoded = (blob: Blob) => dataUrl(blob.slice(0, blob.size, blob.type.split(';')[0]));

export function validateFaceEdit(media: Media, edit: Edit) {
  if (!media.video) throw Error('Select a video first.');
  if (edit.kind === 'lipsync') {
    if (media.blob.size > limit || edit.audio.size > 32 * 1024 * 1024)
      throw Error('Choose a smaller clip or a shorter audio track.');
    if (!edit.audio.size || !/^(audio\/(wav|mpeg|mp4|ogg|aac)|video\/(mp4|webm))$/.test(edit.audio.type.split(';')[0]!))
      throw Error('Choose a WAV, MP3, M4A, OGG or AAC recording, or a video with sound.');
    return;
  }
  if (
    !['video/mp4', 'video/quicktime'].includes(media.blob.type.split(';')[0]!) ||
    media.seconds < 3 ||
    media.seconds > 10.05 ||
    Math.min(media.width, media.height) < 720 ||
    Math.max(media.width, media.height) > 2160
  )
    throw Error('Choose a 3–10 second MP4 or MOV clip, 720–2160 pixels on each side, at 24–60 fps.');
  if (
    !edit.people.length ||
    edit.people.length > 3 ||
    edit.people.some((p) => !p.target.trim() || !p.portrait || !p.agreed)
  )
    throw Error('Describe everyone to replace and confirm permission for each portrait.');
  if (edit.people.some(p => p.portrait!.video || !p.portrait!.blob.size || p.target.length > 300) || edit.prompt.length > 1000)
    throw Error('Check the portrait files and shorten the directions.');
  if (new Set(edit.people.map(p => p.target.trim().toLowerCase())).size !== edit.people.length)
    throw Error('Describe each person differently so the model can tell them apart.');
  if (edit.people.reduce((n, p) => n + p.portrait!.blob.size, media.blob.size) > limit)
    throw Error('Choose smaller files. The video and photos together must be under 11 MB.');
}

export async function checkReferencePermissions(store: StudioStore, people: Reference[]) {
  for (const {source} of people) {
    if (!source) continue;
    const avatar = await store.avatars.get(source.id);
    if (!avatar || !hasConsent(avatar) || avatar.photoAssetId !== source.assetId ||
      avatar.consent.attestedAt !== source.attestedAt || !(await store.assets.get(source.assetId)))
      throw Error('A saved portrait changed or lost permission. Review its permission and choose it again.');
    await checkPermission(store, avatar, 'derive');
    await checkPermission(store, avatar, 'share');
  }
}

export function useFaceEdit(showResult = true) {
  const app = useApp();
  const provider = app.providers.find(p => p.imageRunner?.provider === 'fal');
  const ready = !!provider && app.isReady(provider);
  const task = useTask();
  const [message, setMessage] = useState('');
  const [link, setLink] = useState('');
  const [elapsed, setElapsed] = useState<number>();
  const [result, setResult] = useState<Blob>();
  const run = (media: Media, edit: Edit, beforeUpload?: () => Promise<void>) =>
    task.run(async ({ signal }) => {
      validateFaceEdit(media, edit);
      if (!ready) throw Error('Set up your paid video connection first.');
      if (
        !window.confirm(
          'Do you have explicit permission from every person whose face or voice appears in these files to upload and modify their likeness and audio for this edit?',
        )
      )
        throw Error('Permission required. Nothing was uploaded.');
      setElapsed(undefined);
      setMessage('Preparing files locally…');
      setResult(undefined);
      setLink('');
      let input: Record<string, unknown>;
      if (edit.kind === 'lipsync') {
        const track = await decodeAudio(edit.audio).catch(() => {
          throw Error('We could not read the recording. Try an MP3 or WAV file with speech.');
        });
        const sound = edit.audio.type.startsWith('video/') ? encodeWav(track) : edit.audio;
        if (sound.size + media.blob.size > limit)
          throw Error('Choose shorter files. The video and audio together must be under 11 MB.');
        input = { audio: await encoded(sound), syncMode: edit.syncMode, lipModel: edit.lipModel };
      } else {
        const {frames} = await mediaTimes(await media.blob.arrayBuffer());
        if (frames.length > 1) {
          const fps = (frames.length - 1) / (frames.at(-1)! - frames[0]!);
          if (fps < 23.976 - .001 || fps > 60.01) throw Error('Choose a clip with 24 to 60 frames per second.');
        }
        input = {
          prompt: edit.prompt,
          facesOnly: edit.facesOnly,
          keepAudio: edit.keepAudio,
          people: await Promise.all(
            edit.people.map(async (p) => ({
              target: p.target,
              rights: p.agreed,
              image: await encoded(p.portrait!.blob),
            })),
          ),
        };
      }
      const video = await encoded(media.blob);
      if (edit.kind === 'recast') await checkReferencePermissions(app.store, edit.people);
      signal.throwIfAborted();
      const started = performance.now();
      setMessage('Sending files…');
      const { url, done } = await runMedia(
        edit.kind,
        { ...input, video, rights: true },
        signal,
        setMessage,
        async () => {
          await beforeUpload?.();
          if (edit.kind === 'recast') await checkReferencePermissions(app.store, edit.people);
        },
      );
      signal.throwIfAborted();
      setElapsed((performance.now() - started) / 1000);
      setLink(url);
      setMessage('Downloading video…');
      try {
        const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (!response.ok) throw Error('Download failed.');
        const blob = await response.blob();
        signal.throwIfAborted();
        if (!blob.size || !blob.type.startsWith('video/')) throw Error('Video missing.');
        const result = await inspect(blob, edit.kind === 'lipsync' ? 'Lip sync' : edit.facesOnly ? 'Face swap' : 'Recast');
        done();
        signal.throwIfAborted();
        if (showResult) setResult(result.blob);
        return result;
      } catch {
        signal.throwIfAborted();
        throw Error('Your video is ready, but this browser could not open it. Download it from the provider link below.');
      }
    });
  const feedback = (
    <>
      {task.busy && (
        <div className="pg-row">
          <span role="status">{message}</span>
          <Button onClick={task.cancel}>Cancel</Button>
        </div>
      )}
      {task.error && <Notice tone="danger">{task.error}</Notice>}
      {task.warning && <Notice tone="warn">{task.warning}</Notice>}
      {!task.busy && link && (
        <a className="btn" href={link} target="_blank" rel="noreferrer">
          Open provider video
        </a>
      )}
    </>
  );
  const status = <>{feedback}{!task.busy && result && <Output blob={result} title="Edited video" />}</>;
  const reset = () => {
    setElapsed(undefined);
    task.cancel();
    setResult(undefined);
    setLink('');
    setMessage('');
  };
  return { run, busy: task.busy, status, feedback, result, elapsed, provider, ready, cancel: task.cancel, reset };
}
