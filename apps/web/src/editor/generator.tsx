/** Runs generation and export. Lives in the studio, not the window, so closing the window does not stop paid work. */
import { ProviderError, type Progress } from '@openheygen/contracts';
import { generateScene, renderAudioProject, renderProject, usesMotion, type ExportFormat } from '@openheygen/studio-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { storeVideo } from '../pages/videos/file.ts';
import { fileName } from '../pages/common/format.ts';
import { messageOf } from '../pages/common/use-task.ts';
import { useApp } from '../services.tsx';
import type { Editor } from './context.tsx';
import { photoSource, runScenes, type RowStatus, type ScenePlan } from './generate.ts';
import { takeInputs } from './state.ts';
import { oldJobs, settleOldJob } from './old-jobs.ts';

export interface Exported { blob: Blob; name: string; durationSec: number; saved: boolean }
export type ExportState = { kind: 'idle' } | { kind: 'running'; fraction: number } | { kind: 'done'; video: Exported; project: Editor['project'] } | { kind: 'failed'; message: string };
export interface AudioFile { blob: Blob; name: string; durationSec: number }
export type AudioExportState = { kind: 'idle' } | { kind: 'running'; fraction: number } | { kind: 'done'; audio: AudioFile; project: Editor['project'] } | { kind: 'failed'; message: string };
export interface Generator {
  active: ReadonlySet<string>; rows: ReadonlyMap<string, RowStatus>; generating: boolean; exporting: ExportState; audioExport: AudioExportState; busy: boolean;
  /** Short progress for the button in the top bar, or null when nothing is running. */
  label: string | null;
  /** fresh makes finished scenes again, and pays again. */
  /** resend goes ahead with work that may already have been sent and charged. */
  run(plans: ScenePlan[], how?: { fresh?: boolean; resend?: boolean }): Promise<void>; exportVideo(format?: ExportFormat): Promise<void>; exportAudio(): Promise<void>; cancel(): void;
}

export function useGenerator(ed: Editor): Generator {
  const { store } = useApp(); const { state, face, resolution } = ed;
  const [rows, setRows] = useState<ReadonlyMap<string, RowStatus>>(() => new Map([...oldJobs(state.getSnapshot().project)].map(([id, message]) => [id, { kind: 'failed', message, unconfirmed: true }]))); const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState<ExportState>({ kind: 'idle' });
  const [audioExport, setAudioExport] = useState<AudioExportState>({ kind: 'idle' });
  const [active, setActive] = useState<Set<string>>(()=>new Set());
  const job = useRef<AbortController | null>(null);
  const busy = generating || exporting.kind === 'running' || audioExport.kind === 'running';
  useEffect(() => () => job.current?.abort(), []);
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn); return () => removeEventListener('beforeunload', warn);
  }, [busy]);

  const run = async (plans: ScenePlan[], how: { fresh?: boolean; resend?: boolean } = {}) => {
    if (busy || job.current || !plans.length || plans.some(p=>p.state==='blocked')) return;
    const { signal } = job.current = new AbortController(); const ownerId = state.getSnapshot().project.id;
    setActive(new Set(plans.map(p=>p.scene.id)));
    setGenerating(true);
    setRows(previous=>new Map([...previous].filter(([,status])=>status.kind==='failed' || status.kind==='cancelled')));
    if (how.resend) for (const { scene } of plans) settleOldJob(ownerId, scene.id);
    const asked = oldJobs(state.getSnapshot().project);
    try {
      await runScenes(plans, {
        signal, face, onRow: (id, status) => setRows((r) => new Map(r).set(id, status)),
        onTake: ({ scene }, take) => { state.setTake(scene.id, scene, take); void state.flush(); },
        generate: async ({ scene, voice }, onProgress: (p: Progress & { step: string }) => void) => {
          const current = state.getSnapshot().project.scenes.find(s=>s.id===scene.id);
          const source = photoSource(scene, face);
          if (!source) throw Error('Set up a source for this presenter, then try again.');
          const ignore = !usesMotion(source);
          if (!current || takeInputs(current,ignore)!==takeInputs(scene,ignore))
            throw Error('This scene changed before its turn. Review it and generate the new version.');
          const old = asked.get(scene.id); if (old) throw new ProviderError(source.adapter.manifest.id, 'unconfirmed', old);
          return generateScene({ store, scene, voice, talkingPhoto: source, resolution, signal, onProgress, ownerId, ...how });
        },
      });
    } finally { job.current = null; setGenerating(false); }
  };
  const exportVideo = async (format?: ExportFormat) => {
    if (busy || job.current) return;
    const { signal } = job.current = new AbortController(); const { project } = state.getSnapshot();
    setExporting({ kind: 'running', fraction: 0 });
    try {
      const { blob, mimeType, durationSec } = await renderProject({ store, project, signal, ...(format ? { format } : {}), onProgress: (fraction) => { if (!signal.aborted) setExporting({ kind: 'running', fraction }); } });
      const name = fileName(project.title, mimeType.includes('mp4') ? 'mp4' : 'webm');
      // Offer the download even if the browser has no space for a saved copy.
      const saved = await storeVideo(store,project,{blob,mimeType,durationSec}).then(()=>true,()=>false);
      setExporting({ kind: 'done', project, video: { blob, name, durationSec, saved } });
    } catch (e) { setExporting(signal.aborted ? { kind: 'idle' } : { kind: 'failed', message: messageOf(e) }); }
    finally { job.current = null; }
  };
  const exportAudio = async () => {
    if (busy || job.current) return;
    const { signal } = job.current = new AbortController();
    const { project } = state.getSnapshot();
    setAudioExport({ kind: 'running', fraction: 0 });
    try {
      const { blob, durationSec } = await renderAudioProject({ store, project, signal,
        onProgress: (fraction) => { if (!signal.aborted) setAudioExport({ kind: 'running', fraction }); } });
      setAudioExport({ kind: 'done', project, audio: { blob, durationSec, name: fileName(project.title, 'wav') } });
    } catch (e) {
      setAudioExport(signal.aborted ? { kind: 'idle' } : { kind: 'failed', message: messageOf(e) });
    } finally { job.current = null; }
  };
  const cancel = useCallback(() => job.current?.abort(), []);

  const progress = [...rows].filter(([id])=>active.has(id)).map(([,status])=>status);
  const settled = progress.filter((r) => r.kind !== 'waiting' && r.kind !== 'running').length;
  const label = generating ? `Scene ${Math.min(settled + 1, active.size)} of ${active.size}` : exporting.kind === 'running' ? `Exporting ${Math.round(exporting.fraction * 100)}%` : audioExport.kind === 'running' ? `Mixing WAV ${Math.round(audioExport.fraction * 100)}%` : null;
  return { active, rows, generating, exporting, audioExport, busy, label, run, exportVideo, exportAudio, cancel };
}
