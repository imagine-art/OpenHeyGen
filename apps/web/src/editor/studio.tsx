/** The studio: opens one project and lays out the script, canvas, tools and scenes around it. */
import type { Scene } from '@openheygen/contracts';
import { BRAND, Button, EmptyState, Notice } from '@openheygen/ui-theme';
import { buildTimeline } from '@openheygen/studio-core';
import { ArrowLeft, FileQuestion, Trash2, TriangleAlert, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Loading } from '../pages/common/ui.tsx';
import { duplicateProject, openNew, patchProjects } from '../pages/common/projects.ts';
import { messageOf } from '../pages/common/use-task.ts';
import { go, useRoute } from '../router.ts';
import { useApp, useCollection } from '../services.tsx';
import { EditorContext, findProblems, resolutionFor, voiceSourceFor, useEditor, type Editor, type View } from './context.tsx';
import { useFrameImages, useLiveProject } from './frames.tsx';
import { useGenerator } from './generator.tsx';
import { GenerateModal } from './generate-modal.tsx';
import { Player } from './player.ts';
import { positionFor, type Position } from './position.ts';
import { ScriptPanel } from './script-panel.tsx';
import { stopSound } from './sound.ts';
import { Stage } from './stage.tsx';
import { openProject, type EditorState } from './state.ts';
import { Strip } from './strip.tsx';
import { tools, type ToolId } from './tools.ts';
import { draftLease } from '../pages/team/client.ts';
import { TopBar } from './topbar.tsx';
import './editor.css';

const BUSY = 'Work is still running. Wait for it to finish, or cancel it first.';
const TeamSync = lazy(()=>import('../pages/team/sync.tsx').then(module=>({default:module.TeamSync})));
type Opened = { kind: 'loading' } | { kind: 'missing' } | { kind: 'trashed'; title: string } | { kind: 'failed'; message: string } | { kind: 'open'; state: EditorState; position: Position };

export default function Studio() {
  const { id } = useRoute(); const { store } = useApp(); const [opened, setOpened] = useState<Opened>({ kind: 'loading' }); const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true; let detach: (() => void) | undefined;
    setOpened({ kind: 'loading' });
    openProject(store, id ?? '').then((state) => {
      if (!live) return;
      const project = state?.getSnapshot().project;
      if (project?.trashedAt) { document.title = `${project.title} - ${BRAND.name}`; setOpened({ kind: 'trashed', title: project.title }); return; }
      if (!state || !project) { setOpened({ kind: 'missing' }); return; }
      const position = positionFor(project);
      state.select(position.initial.sceneId, position.initial.elementId);
      detach = state.attach();
      setOpened({ kind: 'open', state, position });
    }, (e: unknown) => { if (live) setOpened({ kind: 'failed', message: messageOf(e) }); });
    return () => { live = false; detach?.(); stopSound(); };
  }, [store, id, again]);
  const restore = () => patchProjects(store, [id ?? ''], { trashedAt: null }).then(() => setAgain((n) => n + 1), (e: unknown) => setOpened({ kind: 'failed', message: messageOf(e) }));

  if (opened.kind === 'loading') return <Loading label="Opening the project" />;
  if (opened.kind === 'open') return <Workspace key={opened.state.getSnapshot().project.id} state={opened.state} position={opened.position} />;
  if (opened.kind === 'trashed') return <main className="ed-missing"><EmptyState icon={<Trash2 />} title="This project is in the trash" action={<div className="ed-row"><Button variant="primary" onClick={() => void restore()}>Restore and open</Button><Button onClick={() => go('trash')}>Go to the trash</Button></div>}>Restore "{opened.title}" to work on it again.</EmptyState></main>;
  return <main className="ed-missing"><EmptyState icon={<FileQuestion />} title={opened.kind === 'missing' ? 'This project is not in this browser' : 'This project could not be opened'} action={<Button variant="primary" onClick={() => go('projects')}>See your projects</Button>}>
    {opened.kind === 'missing' ? 'It may have been deleted, or it was made in another browser or on another device. Projects are saved only where you make them.' : opened.message}</EmptyState></main>;
}

function Workspace({ state, position }: { state: EditorState; position: Position }) {
  const { initial } = position;
  const app = useApp(); const { store, toast } = app;
  const snap = useSyncExternalStore(state.subscribe, state.getSnapshot); const { project } = snap;
  const shared = useMemo(()=>!!draftLease(project.id),[project.id]);
  const avatarList = useCollection('avatars'); const avatars = useMemo(() => avatarList ?? [], [avatarList]); const assets = useCollection('assets'); const kits = useCollection('brandKits');
  const [{ tool, page }, setPanel] = useState<{ tool: ToolId | null; page: string | null }>({ tool: initial.tool, page: initial.page }); const [head, setHead] = useState<ReactNode>(null); const [view, setView] = useState<View>(initial.view); const [generating, setGenerating] = useState(false);
  const live = useLiveProject(project); const images = useFrameImages(store, live, avatars);
  const timeline = useMemo(() => buildTimeline(live), [live]);
  const player = useRef<Player>(null);
  player.current ??= new Player(store, live, snap.sceneId, (id) => state.select(id), (e) => toast(messageOf(e)), initial);
  const p = player.current;
  useEffect(() => { p.sync(live, snap.sceneId); }, [p, live, snap.sceneId]);
  useEffect(() => {
    position.update({ sceneId: snap.sceneId, elementId: snap.elementId, tool, page, view });
  }, [position, snap.sceneId, snap.elementId, tool, page, view]);
  const savePosition = useCallback(() => {
    const { time, rate, volume } = p.getSnapshot();
    position.update({ time, rate, volume });
    try { position.save(); } catch { toast('Studio could not remember your place. Check your browser storage.'); }
  }, [position, p, toast]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') savePosition(); };
    addEventListener('pagehide', savePosition);
    document.addEventListener('visibilitychange', hide);
    return () => {
      removeEventListener('pagehide', savePosition);
      document.removeEventListener('visibilitychange', hide);
      savePosition();
    };
  }, [savePosition]);
  useEffect(() => () => p.destroy(), [p]);
  useEffect(() => { document.title = `${project.title || 'Untitled Video'} - ${BRAND.name}`; }, [project.title]);

  const sceneIndex = Math.max(0, project.scenes.findIndex((s) => s.id === snap.sceneId)); const scene = project.scenes[sceneIndex]!;
  const face = app.bound('talking-photo'); const voiceFor = (s: Scene) => voiceSourceFor(app, s);
  const openTool = useCallback((id: ToolId | null, to: string | null = null) => { setPanel({ tool: id, page: to }); if (id) setView('tools'); }, []);
  const editor: Editor = {
    state, snap, position, player: p, project, live, timeline, scene, sceneIndex, avatars, assets, images, face, voiceFor, tool, page, openTool, setHead, view, setView,
    element: scene.elements.find((e) => e.id === snap.elementId) ?? null, resolution: resolutionFor(app, face),
    brandColors: project.brandSnapshot?.colors ?? kits?.find((k) => k.id === project.brandKitId)?.colors ?? [],
    problems: useMemo(() => findProblems(project, avatarList, voiceFor, face, assets), [project.scenes, avatarList, assets, app.settings, app.credentialsFor]),
    setTiming: () => {
      if (!scene.script.trim()) { openTool('layers'); return; }
      setView('script'); requestAnimationFrame(() => document.getElementById('ed-time-from')?.focus());
    },
    fix: ({ code }, sceneId) => {
      if (generator.busy && (code === 'no-consent' || code === 'no-voice-provider' || code === 'no-animation-provider')) { toast(BUSY); return; }
      if (code === 'no-consent') { go('avatars'); return; }
      if (code === 'no-voice-provider' || code === 'no-animation-provider') { go(`settings?stage=${code === 'no-voice-provider' ? 'voice' : 'talking-photo'}`); return; }
      state.select(sceneId);
      if (code === 'missing-recording') {
        setView('script');
        toast('Upload a replacement recording from the scene menu, or remove the old one and choose a voice.');
        return;
      }
      if (code === 'no-recording-consent') { setView('script'); toast('Press the warning sign beside the recording to confirm whose voice it is.'); return; }
      if (code !== 'no-script') { openTool('avatar', code === 'no-avatar' ? 'replace' : null); return; }
      setView('script'); requestAnimationFrame(() => document.getElementById(`ed-script-${sceneId}`)?.focus());
    },
  };
  const generator = useGenerator(editor);
  // The window may be closed while work goes on, so say how it ended.
  const { exporting } = generator; const watched = useRef(false); watched.current = generating;
  useEffect(() => {
    if (watched.current) return;
    if (exporting.kind === 'done') toast('Your video is ready. Press Generate to download it.');
    if (exporting.kind === 'failed') toast(`The export stopped. ${exporting.message}`);
  }, [exporting.kind, toast]);
  const working = useRef(false); const { rows, active } = generator;
  useEffect(() => {
    if (working.current && !generator.generating && !watched.current) {
      const statuses = [...active].map(id => rows.get(id)?.kind);
      const bad = statuses.filter(r => r === 'failed').length;
      const stopped = statuses.some(r => r === 'cancelled' || r === 'stopped');
      toast(bad ? `${bad === 1 ? '1 scene' : `${bad} scenes`} could not be made. Press Generate to see why.` : stopped ? 'Generation stopped. Press Generate to review your scenes.' : 'Your scenes are finished.');
    }
    working.current = generator.generating;
  }, [generator.generating, rows, active, toast]);
  const unsaved = snap.save === 'failed' || snap.conflict !== null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement; if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
      const typing = target.isContentEditable || /^(TEXTAREA|SELECT)$/.test(target.tagName) || (target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'color', 'file'].includes(target.type));
      const command = (e.ctrlKey || e.metaKey) && !e.altKey;
      const key = e.key.toLowerCase();
      if (command && !e.shiftKey && key === 's') {
        e.preventDefault();
        if (e.repeat) return;
        if (typing && !target.closest('[data-doc]')) target.blur();
        savePosition();
        void state.saveNow().then(() => {
          const saved = state.getSnapshot();
          if (saved.save === 'saved' && !saved.conflict) toast('Project saved in this browser.');
        }, (error: unknown) => toast(messageOf(error)));
        return;
      }
      // Project text uses the project's history. Other fields, such as a search box, keep the browser's own undo.
      if ((!typing || target.closest('[data-doc]')) && command && (key === 'z' || (!e.shiftKey && key === 'y'))) {
        e.preventDefault();
        if (e.shiftKey || key === 'y') state.redo(); else state.undo();
        return;
      }
      // Keep browser shortcuts for text, fields, menus and selected page content.
      if (!typing && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && !e.repeat
        && target.closest('.ed-tile,.ed-box,.ed-more') && !target.closest('[popover]') && !window.getSelection()?.toString()) {
        const {sceneId:selectedId,elementId,clipKind}=state.getSnapshot();
        // Tab can move focus to a different scene without changing the playhead.
        const sceneId=target.closest<HTMLElement>('[data-scene-id]')?.dataset.sceneId ?? selectedId;
        const layer=target.closest('.ed-box') ? elementId??undefined : undefined;
        if (key==='c' && state.copy(sceneId,layer)) {
          e.preventDefault();toast(layer?'Layer copied in Studio.':'Scene copied in Studio.');return;
        }
        if (key==='v' && state.paste(sceneId)) {
          e.preventDefault();
          requestAnimationFrame(()=>document.querySelector<HTMLElement>(clipKind==='layer'?'.ed-box.on':'.ed-tile[aria-current=true]')?.focus({preventScroll:true}));
          return;
        }
      }
      // Space presses a button reached by keyboard. After a mouse click on one, it plays.
      const pressing = target.closest('[popover]') || (target.closest('button, a, input, label') && target.matches(':focus-visible'));
      if (e.key === ' ' && !typing && !pressing) { e.preventDefault(); p.toggle(); }
    };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  }, [state, p, toast, savePosition]);

  return <EditorContext value={editor}><div className="ed" data-view={view} onClickCapture={(e) => { if ((generator.busy || unsaved) && (e.target as HTMLElement).closest('a[href^="#/"]')) { e.preventDefault(); toast(generator.busy ? BUSY : 'Your latest changes are not saved yet. Save them first, or leave with the arrow at the top.'); } }}>
    <TopBar generator={generator} onGenerate={() => setGenerating(true)} />
    {shared && <Suspense fallback={<Loading label="Opening team controls"/>}><TeamSync busy={generator.busy} /></Suspense>}
    {unsaved ? <SaveNotice /> : null}
    <nav className="ed-views" aria-label="Studio sections">{([['script', 'Script'], ['canvas', 'Canvas'], ['tools', 'Tools']] as const).map(([v, label]) =>
      <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); if (v === 'tools' && !tool) setPanel({ tool: 'avatar', page: null }); }}>{label}</button>)}</nav>
    <div className={`ed-body ${tool ? 'with-panel' : ''}`}>
      <ScriptPanel />
      <main className="ed-centre"><Stage /><Strip /></main>
      <Tools head={head} />
    </div>
    <GenerateModal open={generating} onClose={() => setGenerating(false)} generator={generator} />
  </div></EditorContext>;
}

function Tools({ head }: { head: ReactNode }) {
  const { tool, page, openTool } = useEditor(); const active = tools.find((t) => t.id === tool); const panel = useRef<HTMLElement>(null);
  // The button that changed the page may be gone or hidden by now, so keep the keyboard inside the panel.
  useEffect(() => { const at = document.activeElement; if (tool && (at === document.body || at?.closest('[hidden]'))) panel.current?.focus({ preventScroll: true }); }, [page]);
  const close = () => { openTool(null); document.getElementById(`ed-tool-${tool}`)?.focus(); };
  // Once opened, AI Tools stays on the page, hidden, so that work it has sent is not stopped.
  const [keepAi, setKeepAi] = useState(false); if (tool === 'ai' && !keepAi) setKeepAi(true);
  const ai = tools.find((t) => t.id === 'ai')!;
  return <aside className="ed-tools" aria-label="Tools">
    {active || keepAi ? <section ref={panel} tabIndex={-1} className="ed-panel" aria-label={active?.label} style={active ? undefined : { display: 'none' }}>
      {active ? <div className="ed-panel-head">{page ? <button type="button" className="ed-mini" aria-label={`Back to ${active.label}`} title="Back" onClick={() => openTool(tool)}><ArrowLeft size={15} /></button> : null}
        <h2>{head ?? active.label}</h2><button type="button" className="ed-mini" aria-label={`Close ${active.label}`} title="Close" onClick={close}><X size={20} strokeWidth={1.5} /></button></div> : null}
      <div className="ed-panel-body">
        {active && active.id !== 'ai' ? <Suspense fallback={<Loading />}><active.Panel key={active.id} /></Suspense> : null}
        {keepAi ? <div hidden={tool !== 'ai'}><Suspense fallback={<Loading />}><ai.Panel /></Suspense></div> : null}
      </div>
    </section> : null}
    <div className="ed-rail" role="toolbar" aria-label="Tools">{tools.map(({ id, label, icon: Icon, ...t }) =>
      <button key={id} id={`ed-tool-${id}`} type="button" className={`ed-rail-btn ${'pinned' in t ? 'pinned' : ''}`} aria-pressed={id === tool} onClick={() => openTool(id === tool ? null : id)}><i><Icon size={'pinned' in t ? 14 : 16} fill={'full' in t ? 'currentColor' : 'none'} aria-hidden="true" /></i><span>{label}</span></button>)}</div>
  </aside>;
}

function SaveNotice() {
  const { state, snap, project } = useEditor(); const { store, toast } = useApp(); const { conflict } = snap;
  const attempt = (job: () => Promise<unknown>) => void job().catch((e: unknown) => toast(messageOf(e)));
  const message = conflict === 'deleted' ? 'This project was deleted somewhere else. Saving is paused.'
    : conflict === 'newer' ? 'This project was changed in another tab. Saving is paused so nothing gets overwritten.'
    : 'This browser could not save your latest changes.';
  return <div className="ed-conflict"><Notice tone="warn" icon={<TriangleAlert size={17} />}><div className="ed-row">
    <p className="ed-grow">{message}</p>
    {conflict ? <>
      {conflict === 'newer' ? <Button onClick={() => attempt(async () => { if (!await state.loadLatest()) throw new Error('The other version could not be opened. Save yours as a copy instead.'); })}>Load the other version</Button> : null}
      <Button onClick={() => attempt(() => openNew(store, duplicateProject(project)))}>Save mine as a copy</Button>
      <Button onClick={() => attempt(() => state.keepMine())}>{conflict === 'deleted' ? 'Keep this project' : 'Replace it with mine'}</Button>
    </> : <Button onClick={() => void state.flush()}>Save again</Button>}
  </div></Notice></div>;
}
