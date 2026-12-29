import { reviewCaptions, CAPTION_REVIEW_LIMITS } from '@openheygen/studio-core';
import { Button } from '@openheygen/ui-theme';
import { useMemo, useState } from 'react';
import { useEditor } from '../context.tsx';

const clock = (seconds: number) => {
  const ms = Math.floor(seconds * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(ms / 60000))}:${pad(Math.floor(ms / 1000) % 60)}.${String(ms % 1000).padStart(3, '0')}`;
};

export function CaptionReview() {
  const { live, player } = useEditor();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  const report = useMemo(() => open ? reviewCaptions(live) : null, [open, live]);
  const items = report?.issues.filter(issue => !selected || issue.kind === selected) ?? [];
  return <section className="ed-stack" aria-label="Caption readability review">
    <Button aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? 'Hide caption review' : 'Review caption readability'}</Button>
    {report && <>
      <p className="small muted" role="status">{report.cues} captions · {report.issues.length} {report.issues.length === 1 ? 'finding' : 'findings'}.
        {report.estimatedScenes > 0 && ` ${report.estimatedScenes} scenes use estimated word times. Review again after generation.`}
      </p>
      <p className="small muted">Check separate subtitle files for cues over {CAPTION_REVIEW_LIMITS.characters} characters, faster than {CAPTION_REVIEW_LIMITS.charactersPerSecond} characters per second or shorter than one second. These are review suggestions, not automatic edits.</p>
      {report.issues.length > 0 ? <>
        <label className="field">Filter findings<select className="input" value={selected} onChange={e => setSelected(e.target.value)}>
          <option value="">All findings</option><option value="missing">Missing text</option><option value="timing">Invalid timing</option><option value="fast">Reading speed</option><option value="short">Short cues</option><option value="long">Long cues</option>
        </select></label>
        {items.length === 0 && <p className="small muted">No findings of this type.</p>}
        <ul>{items.slice(0, 100).map(issue => <li key={`${issue.sceneId}:${issue.cueNumber}:${issue.kind}`}>
          <Button onClick={() => player.scrub(issue.at)}>Scene {issue.sceneNumber} · {clock(issue.at)}</Button>
          <p className="small" style={{ overflowWrap: 'anywhere' }}>{issue.detail}{issue.text && <span className="muted"> — {issue.text}</span>}</p>
        </li>)}</ul>
        {items.length > 100 && <p className="small muted">Showing the first 100 of {items.length} findings. Use the filter or fix earlier cues to narrow the list.</p>}
      </> : <p className="small">{report.cues ? 'No common readability issues found.' : 'No captions to check yet.'}</p>}
    </>}
  </section>;
}
