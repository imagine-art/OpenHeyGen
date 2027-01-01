/** What the page knows about the chosen AI sources, in words. */
import type { ProviderAdapter, Stage, Voice, VoiceChoice } from '@openheygen/contracts';
import { Notice } from '@openheygen/ui-theme';
import { Info } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { BoundProvider } from '@openheygen/studio-core';
import { useApp, type AppServices } from '../../services.tsx';
import { localVoice, localVoiceId } from '../../lib/voice/local.ts';
import { portraitId } from '../../lib/portrait.ts';
import { useTask } from './use-task.ts';
import { money } from './format.ts';

export function confirmNewCharge() {
  return window.confirm('The service did not confirm the previous request. Check your provider history first. Start a new request and accept a possible second charge?');
}

/** A new confirmation for each description. The approval never comes from imported project data. */
export function approveImage(source:BoundProvider) {
  const {manifest,image}=source.adapter;
  if (!image) throw Error('Choose an image source first.');
  if (manifest.location!=='remote') return true;
  return window.confirm('Send this description to '+manifest.name+'? '+manifest.dataSent+
    '\nEstimate: '+money(image.estimate())+
    '\nContinue only if you have permission to share this text and accept any charges. Cancelling may still cost money.');
}

export const STAGE_NAMES: Record<Stage, string> = { voice: 'Voice', 'talking-photo': 'Animation', script: 'Script writing', translate: 'Translation', image: 'Image creation' };

export type SourceState = { kind: 'ready' | 'incomplete'; provider: ProviderAdapter } | { kind: 'none' };
export function sourceState(app: AppServices, stage: Stage): SourceState {
  const provider = app.providers.find((p) => p.manifest.id === app.settings.sources[stage] && p.manifest.stages.includes(stage));
  return provider ? { kind: app.isReady(provider) ? 'ready' : 'incomplete', provider } : { kind: 'none' };
}
/** Says what is missing and where to fix it. Renders nothing once the stage is ready. */
export function SetupNotice({ stage, purpose, children }: { stage: Stage; purpose: string; children?: string }) {
  const state = sourceState(useApp(), stage);
  if (state.kind === 'ready') return null;
  if (state.kind === 'incomplete' && [localVoiceId, portraitId].includes(state.provider.manifest.id))
    return <Notice tone="hint" icon={<Info size={17} />}>
      Connect this computer and finish setting up {state.provider.manifest.name}.{' '}
      <a className="link-out" href={`#/settings?stage=${stage}`}>Open setup</a>.{children ? ` ${children}` : ''}
    </Notice>;
  return <Notice tone="hint" icon={<Info size={17} />}>
    {state.kind === 'none' ? `${purpose} needs an AI source.` : `${state.provider.manifest.name} is chosen, but its key or address is missing.`}{' '}
    <a className="link-out" href={`#/settings?stage=${stage}`}>{state.kind === 'none' ? 'Choose one in AI sources' : 'Add it in AI sources'}</a>.{children ? ` ${children}` : ''}
  </Notice>;
}
export function DataNote({ stage }: { stage: Stage }) {
  const state = sourceState(useApp(), stage);
  if (state.kind !== 'ready') return null;
  const { name, dataSent, location } = state.provider.manifest;
  return <p className="small muted">Uses {name}. {dataSent}{location === 'remote' ? ' This may be charged to your account there.' : ''}</p>;
}

export function voiceChoice(providerId: string, voice: Voice): VoiceChoice { return { providerId, voiceId: voice.id, name: voice.name, speed: 1, volume: 1, ...(voice.language ? { language: voice.language } : {}) }; }
/** Licence limits of what the sources have installed. Asking is free and starts no work. */
export function useLicences(sources: Array<BoundProvider | null>): string[] {
  const [found, setFound] = useState<string[]>([]);
  const used = sources.filter((s) => s !== null && s.adapter.notices !== undefined);
  const key = JSON.stringify(used.map((s) => [s!.adapter.manifest.id, s!.credentials]));
  useEffect(() => {
    const stop = new AbortController();
    void Promise.all(used.map(async (s) => { await s!.adapter.prepare?.({ credentials: s!.credentials, signal: stop.signal }); return s!.adapter.notices!(); }))
      .then((all) => { if (!stop.signal.aborted) setFound([...new Set(all.flat())]); }, () => { /* The source reports its own problem when it is used. */ });
    return () => stop.abort();
    // key stands for the sources, which are new objects on every render.
  }, [key]);
  return found;
}
/** Voices from the chosen source. voices is undefined until the list has arrived. */
export function useVoices(includeOfflineLocal = false) {
  const app = useApp();
  const source = app.bound('voice') ?? (includeOfflineLocal && app.settings.sources.voice === localVoiceId
    ? {adapter:localVoice, credentials:{}} : null);
  const key = source ? JSON.stringify([source.adapter.manifest.id, source.credentials]) : '';
  const [list, setList] = useState<{ key: string; voices: Voice[] }>();
  const { run, busy, error, cancel } = useTask();
  const reload = useCallback(() => {
    setList(undefined);
    const stage = source?.adapter.voice;
    if (source && stage) void run((ctx) => stage.listVoices({ credentials: source.credentials, ...ctx })).then((voices) => { if (voices) setList({key, voices}); });
    else cancel();
    // key stands for source, which is a new object on every render.
  }, [key, run, cancel]);
  useEffect(reload, [reload]);
  return { source, voices: list?.key === key ? list.voices : undefined, loading: busy, error, reload };
}
