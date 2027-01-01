import type { Project, SceneNote } from '@openheygen/contracts';
import { Button } from '@openheygen/ui-theme';
import { useState } from 'react';
import { download, fileName } from '../../pages/common/format.ts';
import { feedbackThreads, filterThreads, resolveRoots, type Filter, type Kind } from './model.ts';
import { feedbackCsv } from './export.ts';
import './panel.css';

interface Props { project: Project; selectScene(id: string): void; changeNotes(fn: (notes: SceneNote[]) => SceneNote[]): void; }
export function FeedbackInbox({project, selectScene, changeNotes}: Props) {
  const [status, setStatus] = useState<Filter>('open');
  const [kind, setKind] = useState<Kind>('all');
  const [query, setQuery] = useState('');
  const [scene, setScene] = useState('all');
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const threads = feedbackThreads(project);
  const visible = filterThreads(threads,status,kind,query).filter(thread=>scene==='all' || thread.root.sceneId===scene);
  const selected = visible.filter(t=>checked.has(t.root.id));
  const visibleIds = new Set(visible.map(t=>t.root.id));
  const selectedIds = new Set(selected.map(t=>t.root.id));
  const toggle = (id: string) => setChecked(prior=>{const next = new Set(prior); if(next.has(id)) next.delete(id); else next.add(id); return next;});
  const selectAll = () => setChecked(prior=>{
    const next=new Set(prior);
    for(const id of visibleIds) { if(selected.length===visible.length) next.delete(id); else next.add(id); }
    return next;
  });
  const setDone = (done: boolean) => {
    if (!selected.length) return;
    changeNotes(all => resolveRoots(all,selectedIds,done));
    setChecked(new Set());
  };
  const exportSelected = () => {
    if (!selected.length) return;
    download(new Blob([feedbackCsv(selected)],{type:'text/csv;charset=utf-8'}),fileName(project.title+' feedback','csv'));
  };
  return <div className="ed-feedback ed-stack">
    <p className="small muted">Review feedback from every scene in one place. Your private notes and collaborators' comments stay local unless you explicitly export them.</p>
    <div className="ed-row ed-feedback-filters">
      <label className="field">Search<input type="search" className="input" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Scene, message, name" /></label>
      <label className="field">Scene<select className="input" value={scene} onChange={e=>setScene(e.target.value)}>
        <option value="all">Every scene</option>
        {project.scenes.map((item,i)=><option key={item.id} value={item.id}>Scene {i+1} ({threads.filter(t=>t.root.sceneId===item.id && !t.root.done).length} open)</option>)}
      </select></label>
      <label className="field">Status<select className="input" value={status} onChange={e=>setStatus(e.target.value as Filter)}>
        <option value="open">Open</option><option value="resolved">Resolved</option><option value="all">All</option>
      </select></label>
      <label className="field">Kind<select className="input" value={kind} onChange={e=>setKind(e.target.value as Kind)}>
        <option value="all">All feedback</option><option value="comment">Comments</option><option value="note">Private notes</option>
      </select></label>
    </div>
    <p role="status">{threads.filter(t=>!t.root.done).length} open · {visible.length} visible · {selected.length} selected</p>
    <div className="ed-row ed-feedback-actions">
      <Button disabled={!visible.length} onClick={selectAll}>{visible.length > 0 && selected.length===visible.length ? 'Clear visible selection' : 'Select visible'}</Button>
      <Button disabled={!selected.some(t=>!t.root.done)} onClick={()=>setDone(true)}>Resolve selected</Button>
      <Button disabled={!selected.some(t=>t.root.done)} onClick={()=>setDone(false)}>Reopen selected</Button>
      <Button disabled={!selected.length} onClick={exportSelected}>Export selected CSV</Button>
    </div>
    <ul className="ed-feedback-list">
      {visible.map(thread=><li key={thread.root.id}>
        <div className="ed-row">
          <input type="checkbox" checked={checked.has(thread.root.id)} onChange={()=>toggle(thread.root.id)} aria-label={`Select feedback in scene ${thread.sceneNumber}: ${thread.root.text}`} />
          <button type="button" className="ed-link" onClick={()=>selectScene(thread.root.sceneId)}>Scene {thread.sceneNumber}</button>
          <span className="small muted">{thread.kind==='note'?'Private note':'Comment'} · {thread.root.done?'Resolved':'Open'}</span>
        </div>
        <strong>{thread.root.author ?? 'My note'}</strong>
        <p>{thread.root.text}</p>
        {!!thread.replies.length && <details><summary>{thread.replies.length} replies</summary>
          {thread.replies.map(reply=><div className="ed-feedback-reply" key={reply.id}><strong>{reply.author}</strong><p>{reply.text}</p></div>)}
        </details>}
      </li>)}
      {!visible.length && <li>No matching feedback.</li>}
    </ul>
    <p className="small muted">Resolving or reopening selected threads is one project edit. Hidden selections are not changed or exported.</p>
  </div>;
}
