/** Draws one video for the local runner, in a browser without a window. Nobody sees this page, so everything is reported back. */
import type { Consent } from '@openheygen/contracts';
import { renderProject, type StudioStore } from '@openheygen/studio-core';
import { messageOf } from '../pages/common/use-task.ts';
import { importProject } from '../pages/projects/project-file.ts';

/** The profile this runs in is empty and is deleted afterwards, so the answer covers this one video only. */
async function confirm(store: StudioStore, { project, unconfirmed }: Awaited<ReturnType<typeof importProject>>, basis: Consent['basis']): Promise<void> {
  const consent: Consent = { basis, attestedAt: Date.now(), note: 'Confirmed by the program that asked for this video' };
  for (const avatar of unconfirmed) await store.avatars.put({ ...avatar, consent });
  for (const id of new Set(project.scenes.map((s) => s.audioAssetId))) {
    const recording = id && await store.assets.get(id);
    if (recording) await store.assets.put({ ...recording, consent });
  }
}

export async function renderForRunner(store: StudioStore, ticket: string, draw = renderProject): Promise<void> {
  const send = (part: string, body: BodyInit) => fetch(`/v1/render-work/${encodeURIComponent(ticket)}/${part}`, { method: 'POST', body });
  try {
    const reply = await fetch(`/v1/render-work/${encodeURIComponent(ticket)}/project`);
    if (!reply.ok) throw new Error('The project could not be collected from the local runner.');
    const basis = reply.headers.get('openheygen-consent') as Consent['basis'];
    const imported = await importProject(store, await reply.text());
    await confirm(store, imported, basis);
    let last = 0;
    const video = await draw({ store, project: imported.project, signal: new AbortController().signal, onProgress: (progress) => {
      if (Date.now() - last < 500) return;
      last = Date.now(); void send('progress', JSON.stringify({ progress })).catch(() => undefined);
    } });
    const sent = await send('video', video.blob);
    if (!sent.ok) throw new Error('The local runner did not accept the finished video.');
  } catch (e) { await send('error', JSON.stringify({ message: messageOf(e) })).catch(() => undefined); }
}
