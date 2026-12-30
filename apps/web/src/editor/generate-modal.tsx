/** Shows what will be made, by whom and for how much, before anything is sent. */
import { FRAME_SIZE, type ProviderManifest } from '@openheygen/contracts';
import { audioRenderProblems, canExport, EXPORT_TAB_HINT, isSilentScene, isTakeCurrent, exportFormats, type ExportFormat } from '@openheygen/studio-core';
import { Button, Chip, Modal, Notice, ProgressBar, Segmented } from '@openheygen/ui-theme';
import { Check, Download, RotateCcw, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { download, fileName, plural } from '../pages/common/format.ts';
import { useLicences } from '../pages/common/sources.tsx';
import { messageOf, useTask } from '../pages/common/use-task.ts';
import { useApp } from '../services.tsx';
import { useTeam } from '../pages/team/client.ts';
import { brandRule, checkPresenters, policyIssue } from '../pages/brand/policy.ts';
import { useEditor } from './context.tsx';
import { chargedBy, costLabel, describeCost, planScenes, stopsExport, totalCost, type RowStatus, type ScenePlan } from './generate.ts';
import { AiLabelSwitch } from './controls.tsx';
import type { Generator } from './generator.tsx';
import { clock } from './geometry.ts';

export function GenerateModal({ open, onClose, generator }: { open: boolean; onClose: () => void; generator: Generator }) {
  return <Modal title="Render and export" open={open} onClose={onClose} width={640}><Content generator={generator} onClose={onClose} /></Modal>;
}

function usePlans(): { plans: ScenePlan[] | null; exportable: boolean; audioExportable: boolean; audioProblems: string[]; error: string | null } {
  const { project, avatars, assets, resolution, face, voiceFor } = useEditor(); const { settings, store } = useApp();
  const team = useTeam();
  // Never offer the previous version's Generate or Export buttons while checking edited inputs.
  const version = useMemo(()=>({}),[project, avatars, assets, resolution, settings, face?.adapter, team]);
  const [result, setResult] = useState<{ version: object; plans: ScenePlan[] | null; exportable: boolean; audioExportable: boolean; audioProblems: string[]; error: string | null }>();
  useEffect(() => {
    if (!assets) return;
    let live = true;
    const inventory = new Map(assets.map(a=>[a.id,a]));
    Promise.all([
      planScenes({ project, avatars, assets, inventory, resolution, face, voiceFor }),
      Promise.all(project.scenes.map(scene => isSilentScene(scene) || isTakeCurrent(scene))),
      audioRenderProblems(project, store),
      // Presenter validation is relevant to video, not to the soundtrack.
      checkPresenters(project, brandRule(team, project.id), avatars, inventory).then(() => true, () => false),
    ])
      .then(([plans, current, audioProblems, presentersReady]) => {
        if (live) setResult({
          version,
          plans,
          exportable: presentersReady && current.every(Boolean) && plans.every(p=>!p.repair && !stopsExport(p.problems)),
          audioExportable: audioProblems.length === 0,
          audioProblems,
          error: null,
        });
      }, (e: unknown) => {
        if (live) setResult({
          version,
          plans: null,
          exportable: false,
          audioExportable: false,
          audioProblems: [],
          error: messageOf(e),
        });
      });
    return () => { live = false; };
    // voiceFor and face are new on every render. The settings they come from are not.
  }, [version]);
  return result?.version === version ? result : { plans: null, exportable: false, audioExportable: false, audioProblems: [], error: null };
}

function Content({ generator, onClose }: { generator: Generator; onClose: () => void }) {
  const { face, resolution, fix, project, openTool } = useEditor(); const app = useApp(); const { updateSettings } = app; const { plans, exportable, audioExportable, audioProblems, error } = usePlans();
  const issue = policyIssue(project,brandRule(useTeam(),project.id));
  const { rows, generating, exporting, audioExport } = generator;
  const needed = plans?.filter((p) => p.state === 'needed') ?? []; const blocked = plans?.filter((p) => p.state === 'blocked') ?? [];
  const usesFace = needed.some(p => p.scene.avatarId);
  const licences = useLicences([needed.find(p => p.voice)?.voice ?? null, usesFace ? face : null]);
  const sources = useMemo(() => {
    const used = new Map<string, { manifest: ProviderManifest; jobs: string[] }>();
    const add = (manifest: ProviderManifest | undefined, job: string) => { if (!manifest) return; const e = used.get(manifest.id) ?? { manifest, jobs: [] }; if (!e.jobs.includes(job)) e.jobs.push(job); used.set(manifest.id, e); };
    for (const p of needed) { add(p.voice?.adapter.manifest, 'Voice'); if (p.scene.avatarId) add(face?.adapter.manifest, 'Photo'); }
    return [...used.values()];
  }, [plans, face?.adapter]);
  // An export already under way stays visible whatever the scenes look like now.
  const showExport = !generating && (exportable || exporting.kind === 'running' || exporting.kind === 'failed');
  const showAudioExport = !generating && !error;
  const exports = <>
    {showExport ? <ExportBox generator={generator} ready={exportable} outdated={needed.length > 0} /> : null}
    {showAudioExport ? <AudioExportBox generator={generator} ready={audioExportable} problems={audioProblems} /> : null}
    {exporting.kind === 'done' ? <Exported generator={generator} /> : null}
    {audioExport.kind === 'done' && audioExport.project === project ? <AudioExported audio={audioExport.audio} /> : null}
  </>;
  if (issue && !generator.busy) return <>
    <Notice tone="danger">{issue}</Notice>
    <Button onClick={()=>{onClose();openTool('brand');}}>Review team rules</Button>
  </>;
  if (error) return <><Notice tone="danger">{error}</Notice>{exports}</>;
  if (!plans) return <p className="muted" role="status">Checking your scenes</p>;

  const cost = describeCost(totalCost(needed.map((p) => p.estimate)), needed.length);
  const notes = [...new Set(needed.map((p) => p.estimate?.note).filter(Boolean))];
  const charging = [...new Set(plans.flatMap((p) => (rows.has(p.scene.id) ? chargedBy(p, face) : [])))];
  const resolutions = usesFace && face && face.adapter.manifest.location !== 'browser' ? face.adapter.talkingPhoto?.resolutions ?? [] : [];
  return <>
    {canExport() ? null : <Notice tone="warn">This browser cannot record video or export a file. Use a current version of Chrome, Edge, Firefox or Safari before you pay for scenes.</Notice>}
    <p className="muted">{blocked.length ? `${plural(blocked.length, 'scene')} ${blocked.length === 1 ? 'needs' : 'need'} fixing first.` : needed.length ? `${plural(needed.length, 'scene')} to generate. Scenes that are up to date are not made again.` : 'Every scene is up to date.'}</p>
    <ul className="ed-plan">{plans.map((p) => <PlanRow key={p.scene.id} plan={p} status={rows.get(p.scene.id)} busy={generator.busy} onRun={(resend) => void generator.run([p], { fresh: p.state === 'ready', resend })} onFix={(problem) => { onClose(); fix(problem, p.scene.id); }} />)}</ul>

    {generating ? <div className="ed-row"><p className="small muted ed-grow">You can close this window and keep editing. Stay in the studio until it is done.{charging.length ? ` Cancelling does not undo a charge for work already sent to ${charging.join(' or ')}.` : ''}</p><Button onClick={generator.cancel}>Cancel</Button></div> : needed.length ? <>
      {resolutions.length > 1 ? <div className="ed-row"><b>Resolution</b><Segmented label="Resolution" value={resolution} onChange={(r) => updateSettings({ resolution: r })} options={resolutions.map((r) => ({ value: r, label: r }))} /></div> : null}
      <dl className="ed-sources">{sources.map(({ manifest: m, jobs }) => <div key={m.id}><dt>{jobs.join(' and ')}: {m.name}</dt><dd className="small muted">{m.dataSent}</dd></div>)}</dl>
      <div className="ed-total"><div><b>Estimated cost: {cost}</b>{notes.map((n) => <p key={n} className="small muted">{n}</p>)}</div>
        <Button variant="primary" disabled={generator.busy} onClick={() => void generator.run(needed)}>Generate {plural(needed.length, 'scene')}</Button></div>
    </> : null}

    {licences.map((n) => <Notice key={n} tone="warn">{n}</Notice>)}
    {exports}
  </>;
}

function PlanRow({ plan, status, busy, onRun, onFix }: { plan: ScenePlan; status: RowStatus | undefined; busy: boolean; onRun: (resend: boolean) => void; onFix: (p: ScenePlan['problems'][number]) => void }) {
  const { scene, index, state, problems, estimate } = plan; const words = scene.script.replace(/\s+/g, ' ').trim();
  const running = status?.kind === 'running' ? status : null; const failed = status?.kind === 'failed' ? status : null; const cancelled = status?.kind === 'cancelled' ? status : null;
  return <li>
    <span className="ed-badge">{index + 1}</span>
    <div className="ed-grow">
      <p className="ed-clip">{words || (scene.audioAssetId ? 'Recording' : isSilentScene(scene) ? 'Visual scene' : 'No script yet')}</p>
      {isSilentScene(scene) && <p className="small muted">No narration · {Number(scene.silentDurationSec.toFixed(3))} seconds</p>}
      {running ? <><p className="small muted" role="status">{running.step}</p><ProgressBar value={running.fraction ?? 0} label={`Scene ${index + 1} progress`} /></> : null}
      {plan.repair && !running && !problems.length ? <p className="small ed-problem">Part of the saved take is missing. Generate this scene to recover it.</p> : null}
      {failed ? <p className="small ed-bad" role="alert">{failed.message}</p> : null}
      {cancelled ? <p className="small ed-problem" role="status">{cancelled.message}</p> : null}
      {problems.map((p) => <p key={p.code} className="small ed-problem"><TriangleAlert size={13} /><span>{p.message}</span><button type="button" onClick={() => onFix(p)}>Fix</button></p>)}
    </div>
    {running ? null : failed && !busy && state!=='blocked' && !isSilentScene(scene) ? <Button onClick={() => onRun(failed.unconfirmed ?? false)}><RotateCcw size={14} />{failed.unconfirmed ? 'Send again' : 'Retry'} ({costLabel(estimate).toLowerCase()})</Button>
      : state === 'ready' ? <span className="ed-row"><Chip tone="ok"><Check size={12} />Up to date</Chip>{estimate && !busy ? <Button aria-label={`Make scene ${index + 1} again`} title="Replaces the voice and face with a new version" onClick={() => onRun(false)}><RotateCcw size={14} />Make again ({costLabel(estimate).toLowerCase()})</Button> : null}</span> : state === 'blocked' ? <Chip tone="warn">Needs fixing</Chip>
      : status?.kind === 'waiting' ? <Chip>Waiting</Chip> : <span className="small muted">{status?.kind === 'stopped' ? 'Not started. ' : ''}{costLabel(estimate)}</span>}
  </li>;
}

function ExportBox({ generator, ready, outdated }: { generator: Generator; ready: boolean; outdated: boolean }) {
  const { timeline,project } = useEditor(); const { exporting } = generator;
  const formats = exportFormats();
  const [format,choose] = useState<ExportFormat|undefined>(formats[0]);
  const {width,height} = FRAME_SIZE[project.aspect];
  return <section className="ed-export">
    <div className="ed-grow"><b>{exporting.kind === 'running' ? 'Exporting' : ready ? 'Ready to export' : 'Not ready to export again'}</b>
      <p className="small muted">Video length {clock(timeline.duration)}. {EXPORT_TAB_HINT}{outdated ? ' Your scenes were made with other settings. You can export them as they are.' : ''}</p></div>
    {ready && formats.length>0 && exporting.kind!=='running' && <div className="ed-row">
      <span className="small muted">{width} × {height} px</span>
      {formats.length>1 ? <Segmented label="Video file type" value={format ?? formats[0]!} onChange={choose}
        options={formats.map(f=>({value:f,label:f==='mp4'?'MP4':'WebM'}))}/> : <b>{format==='mp4'?'MP4':'WebM'}</b>}
    </div>}
    {exporting.kind === 'running' ? <Button onClick={generator.cancel}>Cancel</Button> : !ready ? null : <Button disabled={generator.busy} variant={outdated ? 'default' : 'primary'} onClick={() => void generator.exportVideo(format)}>Export video</Button>}
    {ready && exporting.kind !== 'running' ? <AiLabelSwitch /> : null}
    {ready && format && exporting.kind !== 'running' && <RunnerFile format={format}/>}
    {exporting.kind === 'running' ? <ProgressBar value={exporting.fraction} label="Export progress" /> : null}
    {exporting.kind === 'failed' ? <Notice tone="danger">{exporting.message}</Notice> : null}
  </section>;
}

function AudioExported({ audio }: { audio: { blob: Blob; name: string; durationSec: number } }) {
  return <Notice icon={<Check size={17} />}><div className="ed-grow"><b>WAV soundtrack ready</b>
    <p className="small muted">{clock(audio.durationSec)} · {audio.name} · 48 kHz stereo PCM</p>
    <Button onClick={() => download(audio.blob, audio.name)}><Download size={14} />Download WAV</Button>
  </div></Notice>;
}

function RunnerFile({ format }: {format: ExportFormat}) {
  const {project}=useEditor(), {store}=useApp(), task=useTask();
  const save=()=>task.run(async ({signal})=>{
    const {renderFile}=await import('./render-file.ts');
    const blob=await renderFile(store,project,format);
    signal.throwIfAborted();
    download(blob,fileName(project.title,'render.json'));
  });
  return <details className="small" style={{flexBasis:'100%'}}>
    <summary>Advanced · Render in the local runner</summary>
    <p>For a long video, save this job and run it on the same computer. It includes media, fonts and permission records. Keep it private.</p>
    <Button disabled={task.busy} onClick={()=>void save()}>{task.busy?'Preparing…':'Save render file'}</Button>
    <p>In the OpenHeyGen folder, use the downloaded filename in this command.</p>
    <code style={{overflowWrap:'anywhere'}}>npm run render -- video.render.json result.{format}</code>
    {task.error && <Notice tone="danger">{task.error}</Notice>}
  </details>;
}

function AudioExportBox({ generator, ready, problems }: { generator: Generator; ready: boolean; problems: string[] }) {
  const { timeline } = useEditor();
  const { audioExport } = generator;

  return <section className="ed-export">
    <div className="ed-grow">
      <b>{audioExport.kind === 'running' ? 'Exporting soundtrack' : ready ? 'Ready to export soundtrack' : 'Soundtrack not ready'}</b>
      <p className="small muted">Audio length {clock(timeline.duration)}. Export as 48 kHz stereo PCM WAV.</p>
    </div>

    {!ready ? problems.map((problem, index) => <Notice key={index} tone="warn">{problem}</Notice>) : null}

    {audioExport.kind === 'running'
      ? <><ProgressBar value={audioExport.fraction} label="WAV export progress" /><Button onClick={generator.cancel}>Cancel WAV export</Button></>
      : ready
        ? <Button disabled={generator.busy} onClick={() => void generator.exportAudio()}>Export soundtrack (WAV)</Button>
        : null}

    {audioExport.kind === 'failed' ? <Notice tone="danger">{audioExport.message}</Notice> : null}
  </section>;
}

function Exported({ generator: { exporting } }: { generator: Generator }) {
  const { project } = useEditor();
  if (exporting.kind !== 'done') return null;
  const { video } = exporting;
  return <Notice icon={<Check size={17} />}><div className="ed-stack">
    <p>{video.name} is ready ({clock(video.durationSec)}). {video.saved ? <>It is also in <a href="#/videos">Videos</a>.</> : 'Your browser had no room to keep a copy, so download it now.'}{project !== exporting.project ? ' You have edited the project since.' : ''}</p>
    <Button variant="primary" onClick={() => download(video.blob, video.name)}><Download size={15} />Download</Button></div></Notice>;
}
