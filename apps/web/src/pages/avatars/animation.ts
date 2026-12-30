import type { Aspect, Avatar } from '@openheygen/contracts';
import { checkPermission } from '@openheygen/studio-core';
import { runMedia } from '../../lib/media.ts';
import { inspect } from '../../modules/common/files.tsx';
import { dataUrl } from '../../modules/common/html.ts';
import type { AppServices } from '../../services.tsx';

export function animationReady(app: AppServices) {
  const provider = app.providers.find(p => p.imageRunner?.provider === 'fal');
  return !!provider && app.isReady(provider);
}

export async function animatePortrait(
  app: AppServices, avatar: Avatar, options: { prompt: string; aspect: Aspect; seconds: number },
  signal: AbortSignal, report: (text: string) => void, showLink: (url: string) => void,
) {
  if (!animationReady(app)) throw Error('Connect your fal account in AI Sources first.');
  const { prompt, aspect, seconds } = options;
  if (!prompt.trim() || prompt.length > 2000) throw Error('Describe the movement in up to 2,000 characters.');
  const photo = await app.store.assets.get(avatar.photoAssetId);
  if (!photo) throw Error('The portrait was removed. Choose another avatar.');
  report('Preparing your portrait…');
  const verify = async () => {
    await checkPermission(app.store, avatar, 'derive');
    await checkPermission(app.store, avatar, 'share');
    signal.throwIfAborted();
  };
  await verify();
  const source = await dataUrl(photo.blob, signal);
  const { url, done } = await runMedia('animate', {
    source, prompt: prompt.trim(), ratio: aspect, frames: 16 * seconds + 1,
  }, signal, report, verify);
  await verify();
  showLink(url);
  report('Downloading the clip…');
  try {
    const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw Error('Download failed.');
    const clip = await inspect(await response.blob(), 'Motion shot');
    done();
    signal.throwIfAborted();
    return clip.blob;
  } catch {
    signal.throwIfAborted();
    throw Error('Your clip is ready, but this browser could not open it. Use the fal link below to save it.');
  }
}
