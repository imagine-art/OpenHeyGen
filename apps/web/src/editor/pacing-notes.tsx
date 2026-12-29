import { pacingIssues } from '@openheygen/studio-core';
import { Notice } from '@openheygen/ui-theme';
import { useMemo } from 'react';
import { useEditor } from './context.tsx';

/** Advice only. It never stops an export. */
export function PacingNotes({ onShow }: { onShow: () => void }) {
  const { live, state } = useEditor();
  const issues = useMemo(() => pacingIssues(live), [live]);
  if (!issues.length) return null;
  return <Notice tone="warn"><div className="ed-stack">
    <b>Pacing check</b>
    {issues.map((issue) => <p key={issue.sceneId + issue.kind} className="small">Scene {issue.sceneIndex + 1}: {issue.message}{' '}
      <button type="button" className="ed-quiet" aria-label={`Show scene ${issue.sceneIndex + 1}`} onClick={() => { state.select(issue.sceneId); onShow(); }}>Show</button></p>)}
  </div></Notice>;
}
