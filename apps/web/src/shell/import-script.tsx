import type { Aspect } from '@openheygen/contracts';
import { Button, Field, Modal, Notice } from '@openheygen/ui-theme';
import { FileUp } from 'lucide-react';
import { useState } from 'react';
import { plural } from '../pages/common/format.ts';
import { draftProject, openNew } from '../pages/common/projects.ts';
import { parseScript, titleFrom } from '../pages/common/script-text.ts';
import { AspectPicker } from '../pages/common/ui.tsx';
import { useTask } from '../pages/common/use-task.ts';
import { useApp } from '../services.tsx';

const MAX_BYTES = 1024 * 1024;
export function ImportScript({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Modal title="Import a script" open={open} onClose={onClose} width={620}><Form onClose={onClose} /></Modal>;
}
function Form({ onClose }: { onClose: () => void }) {
  const { store } = useApp();
  const [text, setText] = useState(''); const [name, setName] = useState(''); const [aspect, setAspect] = useState<Aspect>('16:9');
  const task = useTask();
  const scripts = parseScript(text, name);
  const read = (file: File | undefined) => {
    if (!file) return;
    if (!/\.(txt|md|markdown|srt|vtt)$/i.test(file.name)) return task.fail('This file type is not supported. Choose a TXT, MD, SRT or VTT file, or paste the text.');
    if (file.size > MAX_BYTES) return task.fail('This file is over 1 MB. Paste the part you need instead.');
    void task.run(() => file.text()).then((t) => { if (t !== undefined) { setText(t); setName(file.name); } });
  };
  // Stays open when saving fails, so the text is not lost.
  const create = () => task.run(async () => { await openNew(store, draftProject({ title: name.replace(/\.[^.]+$/, '') || titleFrom(scripts[0] ?? ''), aspect, scripts })); return true; }).then((ok) => { if (ok) onClose(); });
  return <>
    <label className="btn sh-file"><FileUp size={17} />Choose a file<input type="file" className="sr-only" accept=".txt,.md,.markdown,.srt,.vtt" onChange={(e) => { read(e.target.files?.[0]); e.target.value = ''; }} /></label>
    <Field label="Script" help="A blank line starts a new scene. Markdown headings, comments and crossed-out text are left out, and so are subtitle times."><textarea className="input" rows={9} value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value) setName(''); }} placeholder="Or paste your script here" /></Field>
    <div className="sh-row sh-between"><AspectPicker value={aspect} onChange={setAspect} /><span className="small muted" aria-live="polite">{scripts.length ? plural(scripts.length, 'scene') : 'No text yet'}</span></div>
    {task.error ? <Notice tone="danger">{task.error}</Notice> : null}
    <Button variant="primary" disabled={!scripts.length || task.busy} onClick={() => void create()}>Open as scenes</Button>
  </>;
}
