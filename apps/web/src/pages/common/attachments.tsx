import type { Project } from '@openheygen/contracts';
import type { StudioStore } from '@openheygen/studio-core';
import { Notice } from '@openheygen/ui-theme';
import { FileText, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { plural } from './format.ts';
import { cleanPicture, PICTURE_TYPES } from './photo.ts';
import { draftProject, openNew, type Draft } from './projects.ts';
import { parseScript, titleFrom, readUtf8 } from './script-text.ts';
import { useTask } from './use-task.ts';
import './attachments.css';

export type Attachment = { id: string; name: string } & ({ picture: Blob; sceneIndex?:number } | { scripts: string[] });
const formats = [...PICTURE_TYPES, '.txt', '.md', '.markdown', '.srt', '.vtt'].join(',');

async function readFile(file: File): Promise<Attachment> {
  const entry = { id: crypto.randomUUID(), name: file.name };
  if (PICTURE_TYPES.includes(file.type)) return { ...entry, picture: await cleanPicture(file) };
  if (!/\.(txt|md|markdown|srt|vtt)$/i.test(file.name)) throw new Error('Choose a JPEG, PNG, WebP, TXT, Markdown, SRT or VTT file.');
  if (file.size > 1024 * 1024) throw new Error('Choose a document up to 1 MB.');
  const scripts = parseScript(await readUtf8(file), file.name);
  if (!scripts.length) throw new Error(`No script found in ${file.name}. Check the text or choose another file.`);
  return { ...entry, scripts };
}

/** Save only at submission. Until then removing a file or leaving the page writes nothing. */
export async function openWithFiles(store: StudioStore, draft: Draft & { brandKitId?: string | null }, files: Attachment[],
  signal: AbortSignal, style?: (project: Project) => void,
  onReady: (store: StudioStore, project: Project) => Promise<void> = openNew) {
  const scripts = [...draft.scripts ?? [], ...files.flatMap((f) => 'scripts' in f ? f.scripts : [])];
  const pictures = files.filter((f) => 'picture' in f);
  while (scripts.length < pictures.length) scripts.push('');
  if (scripts.length > 1000) throw new Error('This project has over 1,000 scenes. Split your script into smaller projects.');
  const title = draft.title ?? titleFrom(scripts[0] || pictures[0]?.name.replace(/\.[^.]+$/, '') || '');
  const project = draftProject({ ...draft, title, scripts });
  project.brandKitId = draft.brandKitId ?? null;
  const saved = new Map<Blob, string>();
  try {
    for (const [i, picture] of pictures.entries()) {
      signal.throwIfAborted();
      const assetId = saved.get(picture.picture) ?? (await store.addAsset({ kind: 'image', name: picture.name, blob: picture.picture })).id;
      saved.set(picture.picture, assetId);
      const scene = project.scenes[picture.sceneIndex ?? i]!;
      scene.background = { kind: 'image', assetId };
      scene.layout = { mode: 'circle', x: 0.8, y: 0.62, scale: 0.75, radius: 0 };
    }
    signal.throwIfAborted();
    style?.(project);
    await onReady(store, project);
  } catch (error) {
    await Promise.allSettled([...saved.values()].map((id) => store.assets.remove(id)));
    throw error;
  }
}

function Preview({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const src = URL.createObjectURL(blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [blob]);
  return <img src={url} alt="" />;
}

export function useAttachments(disabled: boolean, onAttach: () => void, note='Script mode uses your words first, then document text.', initial:Attachment[] = []) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Attachment[]>(initial);
  const task = useTask();
  const busy = disabled || task.busy;
  const add = async (selection: File[]) => {
    const batch = await task.run(async ({ signal }) => {
      const entries: Attachment[] = [];
      for (const file of selection) {
        signal.throwIfAborted();
        entries.push(await readFile(file));
      }
      return entries;
    });
    if (batch?.length) {
      setFiles((current) => [...current, ...batch]);
      onAttach();
    }
  };
  const picker = <>
    <input hidden type="file" ref={input} multiple accept={formats} disabled={busy} aria-label="Attach pictures and documents"
      onChange={(e) => { const selection = Array.from(e.target.files ?? []); e.target.value = ''; void add(selection); }} />
    {files.length ? <div className="pg-attachments">
      <ul aria-label="Attached files">{files.map((f) => <li key={f.id}>
        {'picture' in f ? <Preview blob={f.picture} /> : <FileText size={18} aria-hidden="true" />}
        <span title={f.name}>{f.name}</span>
        {'scripts' in f ? <small>{plural(f.scripts.length, 'scene')}</small> : null}
        <button type="button" className="icon-btn" aria-label={`Remove ${f.name}`} disabled={busy} onClick={() => setFiles((list) => list.filter((entry) => entry !== f))}><X size={14} aria-hidden="true" /></button>
      </li>)}</ul>
      <small>{note} Pictures become scene backgrounds in order. You can edit each scene in Studio.</small>
    </div> : null}
    {task.busy ? <small role="status">Reading files…</small> : null}
    {task.error ? <Notice tone="danger">{task.error}</Notice> : null}
  </>;
  const replace = (items:Attachment[])=>{ task.cancel();setFiles(items); };
  return { files, replace, error:task.error, attached: files.length > 0, busy, picker, add, choose: (kind?:'assets'|'documents'|unknown) => {if(input.current){input.current.accept=kind==='assets'?PICTURE_TYPES.join(','):kind==='documents'?'.txt,.md,.vtt,.srt,.markdown':formats;input.current.click()}} };
}
