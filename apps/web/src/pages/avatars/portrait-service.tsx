import { useEffect, useState } from 'react';
import { pairedRequest, runMedia } from '../../lib/media.ts';
import { dataUrl } from '../../editor/video-layer.ts';
import { inspect } from '../../modules/common/files.tsx';

export function usePortraitService(active: boolean) {
  const [status, set] = useState<'checking'|'offline'|'ready'|'key'>('checking');
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    set('checking');
    void pairedRequest('/media', { action: 'availability' }, controller.signal)
      .then(async response => {
        if (!response.ok) throw Error();
        const reply = await response.json();
        if (!controller.signal.aborted) set(reply.configured ? 'ready' : 'key');
      })
      .catch(() => { if (!controller.signal.aborted) set('offline'); });
    return () => controller.abort();
  }, [active]);
  const setup = status === 'ready' ? null : status === 'checking' ? <p role="status">Checking connection…</p> :
    <div className="small muted">
      {status === 'key' ? 'Start the desktop studio with your fal key.' : 'Connect the desktop studio to use your fal account.'}
      {' '}<a href="#/settings?advanced=1">Set up AI Sources</a>
      <details><summary>Advanced</summary>Open Start with provider, choose fal, and supply your key in the launcher. If pairing manually, set FAL_KEY before starting the runner.</details>
    </div>;
  return { ready:status === 'ready', setup };
}

export async function remoteLook(image: string, prompt: string, signal: AbortSignal, progress: (status:string)=>void, beforeUpload?:()=>Promise<void>) {
  const result = await runMedia('portrait', { source:image, prompt, rights:true }, signal, progress, beforeUpload);
  progress('Downloading portrait…');
  const response = await fetch(result.url,{credentials:'omit',signal});
  if (!response.ok) throw Error('Could not download the portrait. Try again to collect it without paying twice.');
  const blob = await response.blob();
  result.done();
  return blob;
}

export async function motionClip(photo: Blob, prompt:string, ratio:string, duration:number, signal:AbortSignal, progress:(status:string)=>void, beforeUpload?:()=>Promise<void>) {
  if (photo.size > 11 * 1024 ** 2) throw Error('Choose a portrait under 11 MB.');
  const result = await runMedia('cinematic', { source:await dataUrl(photo), prompt, ratio, duration, rights:true },signal,progress,beforeUpload);
  progress('Downloading video…');
  const response = await fetch(result.url, {credentials:'omit',signal});
  if (!response.ok) throw Error('Could not download the shot. Try again to collect it without paying twice.');
  const blob = await response.blob();
  signal.throwIfAborted();
  await inspect(blob, 'Camera shot');
  result.done();
  return blob;
}
