import { Button, Notice } from '@openheygen/ui-theme';
import { FileDown, FileUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { download, fileName, plural } from '../../pages/common/format.ts';
import { messageOf, useTask } from '../../pages/common/use-task.ts';
import { useApp } from '../../services.tsx';
import { useEditor } from '../context.tsx';
import { applyChanges, reviewSheet, type Review, type SheetChange } from './changes.ts';
import { readScriptSheet, writeScriptSheet, type SheetFormat } from './file.ts';
import type { SheetRow } from './rows.ts';
import './script-sheet.css';

const WARNINGS = { edited: 'The text here is not the same as the original in the sheet. Compare both before you keep this.', empty: 'The new text is empty.' };
const DAMAGE = { converted: 'Your spreadsheet app turned the new text into a number or date. Format the cell as text, type it again and import the sheet again.', cut: 'Your spreadsheet app cut off the end of this long script. Edit the CSV file in a text editor instead.' };

export default function ScriptSheet({ onClose }: { onClose: () => void }) {
  const { state, project } = useEditor(); const { toast } = useApp(); const task = useTask();
  const [rows, setRows] = useState<SheetRow[] | null>(null);
  const save = (format: SheetFormat) => task.run(async () => download(await writeScriptSheet(project, format), fileName(`${project.title} script`, format)));
  const read = (file: File | undefined) => { if (!file) return; setRows(null); void task.run(() => readScriptSheet(file)).then((found) => { if (found) setRows(found); }); };
  // Worked out again if the project changes in another tab while this is open.
  const { review, problem } = useMemo((): { review: Review | null; problem: string | null } => {
    try { return { review: rows && reviewSheet(project, rows), problem: null }; } catch (e) { return { review: null, problem: messageOf(e) }; }
  }, [project, rows]);
  const error = task.error ?? problem;
  return <div className="ed-stack">
    <p>Send the script to someone who does not use Studio. They edit the <b>New text</b> column in a spreadsheet, and you choose which changes to keep.</p>
    <div className="ed-row">
      <Button disabled={task.busy} onClick={() => void save('xlsx')}><FileDown size={16} />Download Excel</Button>
      <Button disabled={task.busy} onClick={() => void save('csv')}><FileDown size={16} />Download CSV</Button>
      <label className="btn ss-file"><FileUp size={16} />Import edited sheet<input type="file" className="sr-only" accept=".xlsx,.csv" disabled={task.busy} onChange={(e) => { read(e.target.files?.[0]); e.target.value = ''; }} /></label>
    </div>
    {error ? <Notice tone="danger">{error}</Notice> : null}
    {review ? <Changes review={review} apply={(chosen) => {
      const count = applyChanges(state, chosen);
      toast(`Changed ${plural(count, 'text')}. Undo brings the old text back.`);
      onClose();
    }} /> : null}
  </div>;
}

function Changes({ review: { changes, gone, added, damaged }, apply }: { review: Review; apply: (chosen: SheetChange[]) => void }) {
  // Remembers only what was switched by hand. The rest follows the check.
  const [switched, setSwitched] = useState<Record<string, boolean>>({});
  const on = (change: SheetChange) => switched[change.id] ?? !change.check;
  const chosen = changes.filter(on);
  const redo = chosen.filter((change) => change.redo).length;
  return <>
    <p role="status">{changes.length ? `${plural(changes.length, 'change')} found. ${chosen.length} selected.` : damaged.length ? 'No changes can be applied.' : 'Nothing was changed in this sheet.'}</p>
    {damaged.map(({ scene, part, why }) => <Notice key={`${scene} ${part}`} tone="warn"><b>Scene {scene} · {part}</b> was skipped. {DAMAGE[why]}</Notice>)}
    {gone ? <p className="small muted">{plural(gone, 'row')} skipped, because the scene or layer is no longer in this project.</p> : null}
    {added ? <p className="small muted">{plural(added, 'row')} without an ID skipped. Add new scenes in Studio.</p> : null}
    <ul className="ss-list">{changes.map((change) => <li key={change.id}>
      <label><input type="checkbox" checked={on(change)} onChange={(e) => { const { checked } = e.target; setSwitched((old) => ({ ...old, [change.id]: checked })); }} /> <b>Scene {change.scene}</b> · {change.part}</label>
      {change.check ? <p className="small ss-check">{WARNINGS[change.check]}</p> : null}
      <div className="ss-pair">
        <div><span className="small muted">Now</span><p dir="auto">{change.text || '(empty)'}</p></div>
        <div><span className="small muted">New</span><p dir="auto">{change.next || '(empty)'}</p></div>
      </div>
    </li>)}</ul>
    {redo ? <Notice tone="warn">{redo} finished {redo === 1 ? 'scene' : 'scenes'} will need generating again. Your source may charge for that.</Notice> : null}
    {changes.length ? <div className="ed-row ed-end"><Button variant="primary" disabled={!chosen.length} onClick={() => apply(chosen)}>Apply {plural(chosen.length, 'change')}</Button></div> : null}
  </>;
}
