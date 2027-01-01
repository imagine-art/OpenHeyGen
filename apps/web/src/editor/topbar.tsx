import type { Aspect } from '@openheygen/contracts';
import { buildSrt, scriptTrack } from '@openheygen/studio-core';
import { Button, IconButton, Modal, Notice } from '@openheygen/ui-theme';
import { Captions, Check, CircleHelp, CloudAlert, CloudCheck, CloudUpload, Clapperboard, Copy, FileDown, Image, Languages, Menu, MessageSquare, PanelLeft, Pencil, Redo2, Smartphone, Search, Trash2, Undo2, UserRoundPlus } from 'lucide-react';
import { lazy, Suspense, useCallback, useState } from 'react';
import { FeedbackInbox } from './feedback/panel.tsx';
import { CoverPicker } from './cover-picker.tsx';
import { download, fileName } from '../pages/common/format.ts';
import { duplicateProject, openNew, patchProjects } from '../pages/common/projects.ts';
import { ASPECTS } from '../pages/common/ui.tsx';
import { messageOf } from '../pages/common/use-task.ts';
import { go } from '../router.ts';
import { useApp, useCollection } from '../services.tsx';
import { useQuickFind } from '../shell/quick-find.tsx';
import { Lying } from '../shell/icons.tsx';
import { Mark } from '../shell/mark.tsx';
import { useEditor } from './context.tsx';
import { KitDots } from './controls.tsx';
import type { Generator } from './generator.tsx';
import { MenuItem, Popover } from './menu.tsx';
import { ShareDialog } from './share.tsx';
import type { SaveStatus } from './state.ts';

const Timeline = lazy(() => import('./freecut-adapter.tsx'));

const SAVED: Record<SaveStatus, { text: string; icon: typeof CloudCheck }> = {
  saved: { text: 'Saved', icon: CloudCheck }, unsaved: { text: 'Saving', icon: CloudUpload }, saving: { text: 'Saving', icon: CloudUpload }, failed: { text: 'Not saved', icon: CloudAlert },
};

/** Upright first, the way the shapes stand from narrow to wide. */
const SHAPES = (['9:16', '16:9', '1:1'] as const satisfies Aspect[]).map((v) => ({ ...ASPECTS.find((a) => a.value === v)!, ...(v === '9:16' ? { icon: Smartphone } : v === '16:9' ? { icon: Lying } : {}) }));
const KEYS: Array<[keys: string, what: string]> = [['Ctrl or Cmd + S', 'Save project'], ['Ctrl or Cmd + K', 'Search workspace'], ['Ctrl or Cmd + C / V', 'Copy or paste a focused scene or layer in this project'], ['Space', 'Play or pause'], ['Ctrl or Cmd + Z', 'Undo'], ['Shift + Ctrl or Cmd + Z, Ctrl + Y', 'Redo'], ['Arrow keys', 'Move the selected layer'], ['Alt + arrow keys', 'Resize it'], ['Shift + arrow keys', 'Bigger steps'], ['Enter', 'Edit the selected text'], ['Delete', 'Remove the layer'], ['Escape', 'Select nothing']];

function Title() {
  const { state, project } = useEditor();
  return <label className="ed-title"><span aria-hidden="true">{project.title || 'Untitled Video'}</span><input id="ed-title" data-doc aria-label="Video title" title="Rename" placeholder="Untitled Video" maxLength={120} value={project.title}
    onChange={(e) => state.update((p) => ({ ...p, title: e.target.value }), { key: 'title' })} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    onBlur={() => { if (!project.title.trim()) state.update((p) => ({ ...p, title: 'Untitled Video' }), { key: 'title' }); }} /></label>;
}

export function TopBar({ generator, onGenerate }: { generator: Generator; onGenerate: () => void }) {
  const { state, snap, project, player, sceneIndex, live, problems, openTool } = useEditor(); const { store, toast } = useApp(); const kits = useCollection('brandKits');
  const [cover, setCover] = useState<{ index: number; time: number } | null>(null);
  const [feedback, setFeedback] = useState(false);
  const [cutting, setCutting] = useState(false);
  const closeCut = useCallback(() => setCutting(false), []);
  const openCut = () => {
    if (generator.busy) return toast('Finish the current video before opening the timeline.');
    player.pause();
    setCutting(true);
  };
  const [deleting, setDeleting] = useState(false); const [sharing, setSharing] = useState(false); const [unsaved, setUnsaved] = useState<string | null>(null); const [leaving, setLeaving] = useState<string | null>(null);
  const kit = project.brandSnapshot ?? kits?.find((k) => k.id === project.brandKitId);
  const { text, icon: SaveIcon } = snap.conflict ? SAVED.failed : SAVED[snap.save];
  const bad = text === 'Not saved'; const ready = generator.busy || !problems.size || project.scenes.some((s) => !problems.get(s.id)?.length);
  const saveAndLeave = async (path:string) => {
    await state.flush();
    const current = state.getSnapshot();
    if (current.save !== 'saved' || current.conflict) setUnsaved(path);
    else go(path);
  };
  const leave = (path:string) => {
    if (path === 'studio/'+encodeURIComponent(project.id)) return;
    if (generator.busy) setLeaving(path);
    else if (snap.save === 'failed' || snap.conflict) setUnsaved(path);
    else void saveAndLeave(path);
  };
  const find = useQuickFind(leave);
  const rename = () => requestAnimationFrame(() => { const el = document.querySelector<HTMLInputElement>('#ed-title'); el?.focus(); el?.select(); });
  const duplicate = () => state.flush().then(() => openNew(store, duplicateProject(project))).catch((e: unknown) => toast(messageOf(e)));
  const captions = (vtt = false) => {
    const srt = buildSrt(live,vtt);
    if (!srt) { toast('There are no words to caption yet. Write a script first.'); return; }
    download(new Blob([srt], { type: vtt ? 'text/vtt' : 'application/x-subrip' }), fileName(project.title, vtt ? 'vtt' : 'srt'));
    if (live.scenes.some((s) => s.script && ['estimated', 'mixed'].includes(scriptTrack(s).source))) toast('Some word times are estimated. Check the captions against your video.');
  };
  const remove = async () => {
    generator.cancel(); setDeleting(false);
    try { await state.flush(); await patchProjects(store, [project.id], { trashedAt: Date.now() }); await state.abandon(); toast(`Moved "${project.title}" to the trash`); go('projects'); } catch (e) { toast(messageOf(e)); }
  };
  return <header className="ed-top">
    <button type="button" className="ed-back" aria-label="Back to projects" title="Back to projects" onClick={() => leave('projects')}><i><Mark size={17} /></i><span>Projects</span><PanelLeft size={16} strokeWidth={1.6} aria-hidden="true" /></button>
    <Popover menu label="Project menu" className="icon-btn ed-menu" width={250} trigger={<Menu size={20} strokeWidth={1.8} />}>{(close) => { const then = (job: () => void) => () => { close(); job(); }; return <>
      <MenuItem icon={<Search size={15}/>} onClick={then(find.show)}>Search workspace</MenuItem>
      <MenuItem icon={<Clapperboard size={15} />} onClick={then(openCut)}>Video timeline</MenuItem>
      <MenuItem icon={<Pencil size={15} />} onClick={then(rename)}>Rename</MenuItem>
      <MenuItem icon={<Copy size={15} />} onClick={then(() => { if (generator.busy) toast('Wait for the current work to finish, then duplicate.'); else void duplicate(); })}>Duplicate</MenuItem>
      <MenuItem icon={<Copy size={15}/>} onClick={then(()=>{void state.flush().then(async()=>{
        const current=state.getSnapshot();
        if (current.conflict || current.save!=='saved') throw Error('Save your changes before creating a template.');
        const {saveRevision}=await import('../pages/templates/variables.ts');
        await saveRevision(store,current.project);
        toast('Saved in My Templates');
      }).catch(e=>toast(messageOf(e)))})}>Save as template</MenuItem>
      <MenuItem icon={<Languages size={15} />} onClick={then(() => leave(`translate?project=${encodeURIComponent(project.id)}`))}>Make a translated copy</MenuItem>
      <MenuItem icon={<Captions size={15} />} onClick={then(()=>captions())}>Export captions (SRT)</MenuItem>
      <MenuItem icon={<Captions size={15} />} onClick={then(()=>captions(true))}>Export WebVTT (.vtt)</MenuItem>
      <MenuItem icon={<Image size={15} />} onClick={then(() => {
        player.pause();
        setCover({ index: sceneIndex, time: player.getSnapshot().time });
      })}>Choose cover image</MenuItem>
      <MenuItem icon={<FileDown size={15} />} onClick={then(() => setSharing(true))}>Share project file</MenuItem>
      <MenuItem icon={<UserRoundPlus size={15} />} onClick={then(() => leave('projects?invite=1'))}>Invite people</MenuItem>
      <MenuItem icon={<MessageSquare size={15} />} onClick={then(() => openTool('interactivity', 'comments'))}>Comments</MenuItem>
      <MenuItem icon={<MessageSquare size={15} />} onClick={then(() => { player.pause(); setFeedback(true); })}>Feedback inbox</MenuItem>
      <MenuItem icon={<Trash2 size={15} />} danger onClick={then(() => setDeleting(true))}>Move to trash</MenuItem>
    </>; }}</Popover>
    <Title />
    <div className="ed-shapes" role="group" aria-label="Video shape">{SHAPES.map(({ value, name, icon: Icon }) => <button key={value} type="button" aria-label={`${name} ${value}`} title={`${name} ${value}`} aria-pressed={value === project.aspect} onClick={() => state.update((p) => (p.aspect === value ? p : { ...p, aspect: value }))}><Icon size={17} aria-hidden="true" /></button>)}</div>
    <IconButton className="ed-round" label="Undo" disabled={!snap.canUndo} onClick={() => state.undo()}><Undo2 size={17} /></IconButton>
    <IconButton className="ed-round" label="Redo" disabled={!snap.canRedo} onClick={() => state.redo()}><Redo2 size={17} /></IconButton>
    <IconButton className={`ed-save ${bad ? 'bad' : ''}`} label={text === 'Saved' ? 'Saved in this browser. Save now' : text + '. Save now'} aria-busy={text === 'Saving'} onClick={() => void state.saveNow()}><SaveIcon size={16} /></IconButton><span className="sr-only" role="status">{text}</span>
    {kit ? <button type="button" className="ed-brand" aria-label={`Brand System: ${kit.name}`} title={kit.name} onClick={() => openTool('brand')}><KitDots kit={kit} /><span>Brand System</span></button> : null}
    <div className="ed-top-end">
      <Button className="ed-cut" disabled={generator.busy} onClick={openCut}><Clapperboard size={16} />Timeline</Button>
      <Popover label="Help" className="ed-round" width={300} trigger={<CircleHelp size={17} />}>{() => <div className="ed-form"><h3>Keyboard</h3><dl className="ed-keys">{KEYS.map(([keys, what]) => <div key={keys}><dt>{keys}</dt><dd>{what}</dd></div>)}</dl></div>}</Popover>
      <Button variant="primary" className={`ed-generate ${ready ? '' : 'pale'}`} title={ready ? undefined : 'Something is still missing. Press to see what.'} onClick={onGenerate}>{generator.label ? null : <Check size={16} />}{generator.label ?? 'Generate'}</Button>
      <button type="button" onClick={() => leave('home?ask=1')} className="ed-ask" aria-label="Ask Vee"><i><Mark size={20} /></i><span>Ask Vee</span></button>
    </div>

    {cutting && <Suspense fallback={<span role="status">Opening timeline…</span>}>
      <Timeline close={closeCut} generate={() => { closeCut(); onGenerate(); }} />
    </Suspense>}
    {find.dialog}
    <Modal title="Choose cover image" width={680} open={cover !== null} onClose={() => setCover(null)}>
      {cover && <CoverPicker project={project} initial={cover} />}
    </Modal>
    <Modal title="Feedback inbox" width={780} open={feedback} onClose={() => setFeedback(false)}>
      {feedback && <FeedbackInbox project={project} selectScene={id=>{state.select(id); setFeedback(false);}} changeNotes={fn=>state.setNotes(fn)} />}
    </Modal>
    <ShareDialog open={sharing} onClose={() => setSharing(false)} />
    <Modal title="Move this project to the trash?" open={deleting} onClose={() => setDeleting(false)}>
      <p>"{project.title}" waits in the trash until you restore it or delete it for ever. Videos you already exported are kept.</p>
      {generator.busy ? <Notice tone="warn">This stops the current scene or export. A scene that was already sent may still be charged by your AI source.</Notice> : null}
      <div className="ed-row ed-end"><Button onClick={() => setDeleting(false)}>Keep it</Button><Button variant="danger" onClick={() => void remove()}>Move to trash</Button></div>
    </Modal>
    <Modal title="Leave without saving?" open={unsaved !== null} onClose={() => setUnsaved(null)}>
      <Notice tone="warn">Your latest changes are not saved in this browser. If you leave now, they are lost.</Notice>
      <div className="ed-row ed-end"><Button className="btn-danger" onClick={() => void state.abandon().then(()=>go(unsaved ?? 'projects'))}>Leave and lose them</Button><Button variant="primary" onClick={() => setUnsaved(null)}>Stay here</Button></div>
    </Modal>
    <Modal title="Leave while work is running?" open={leaving !== null} onClose={() => setLeaving(null)}>
      <Notice tone="warn">Leaving stops the current scene or export. Finished scenes are kept. A scene that was already sent may still be charged by your AI source.</Notice>
      <div className="ed-row ed-end"><Button onClick={() => { generator.cancel(); setLeaving(null); void saveAndLeave(leaving ?? 'projects'); }}>Stop and leave</Button><Button variant="primary" onClick={() => setLeaving(null)}>Stay here</Button></div>
    </Modal>
  </header>;
}
