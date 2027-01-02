/** A chapter list for the page a video is published on. Names changed here leave with the copy or the file. The project stays as it is. */
import { buildChapters, chapterList, chapterProblem, chaptersVtt, isSilentScene } from '@openheygen/studio-core';
import { Button, Modal, Notice } from '@openheygen/ui-theme';
import { Copy, FileDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { download, fileName } from '../pages/common/format.ts';
import { useApp } from '../services.tsx';
import { useEditor } from './context.tsx';
import './chapters.css';

export function ChaptersDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Modal title="Chapters" open={open} onClose={onClose} width={520}><Chapters /></Modal>;
}

function Chapters() {
  const { live, project } = useEditor(); const { toast } = useApp();
  const made = useMemo(() => buildChapters(live), [live]);
  const [names, setNames] = useState<Record<number, string>>({});
  /** Shown for selecting by hand when the browser does not let a page copy. */
  const [manual, setManual] = useState(false);
  const chapters = made.map((chapter, i) => ({ ...chapter, title: names[i] ?? chapter.title }));
  const list = chapterList(chapters);
  const times = list.split('\n').map((line) => line.slice(0, line.indexOf(' ')));
  const problem = chapterProblem(chapters);
  const estimated = live.scenes.some((scene) => !scene.take && !isSilentScene(scene));
  const copy = async () => {
    try { await navigator.clipboard.writeText(list); toast('Chapter list copied'); }
    catch { setManual(true); }
  };
  const save = () => download(new Blob([chaptersVtt(chapters)], { type: 'text/vtt' }), fileName(`${project.title} chapters`, 'vtt'));

  if (!chapters.length) return <p>Add a scene to make chapters.</p>;
  return <div className="ed-chapters">
    <p>Each chapter starts with a scene. A scene shorter than 10 seconds stays in the chapter before it. Rename a chapter here, then paste the list into your video description.</p>
    <ol className="ed-chapter-list">{chapters.map((chapter, i) => <li key={chapter.start}>
      <time>{times[i]}</time>
      <input className="input" data-focus={i === 0 ? '' : undefined} aria-label={`Name of the chapter at ${times[i]}`} maxLength={100} value={chapter.title} placeholder={`Chapter ${i + 1}`}
        onChange={(e) => setNames({ ...names, [i]: e.target.value })} />
    </li>)}</ol>
    {problem ? <Notice tone="warn">{problem}</Notice> : null}
    {estimated ? <Notice tone="hint">Some scenes are not generated yet, so their length is an estimate. Generate the video before you publish these times.</Notice> : null}
    {manual ? <label className="field"><span>Your browser did not allow copying. Select these lines and copy them.</span>
      <textarea className="input" readOnly rows={Math.min(8, chapters.length)} value={list} onFocus={(e) => e.currentTarget.select()} /></label> : null}
    <div className="ed-row ed-end">
      <Button onClick={save}><FileDown size={16} />Download WebVTT chapters</Button>
      <Button variant="primary" onClick={() => void copy()}><Copy size={16} />Copy list</Button>
    </div>
  </div>;
}
