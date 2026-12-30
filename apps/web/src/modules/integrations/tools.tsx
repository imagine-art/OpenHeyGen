import { Modal, Button, Notice } from '@openheygen/ui-theme';
import { lazy, Suspense, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp, useCollection } from '../../services.tsx';
import { messageOf, useTask } from '../../pages/common/use-task.ts';
import { useToolDraft } from '../../pages/common/tool-draft.ts';
import { openNew } from '../../pages/common/projects.ts';
import { SceneThumb } from '../../pages/common/scene-thumb.tsx';
import { readDocument } from '../../pages/common/draft-text.ts';
import { paragraphs, titleFrom, readUtf8 } from '../../pages/common/script-text.ts';
import { download, plural } from '../../pages/common/format.ts';
import { go } from '../../router.ts';
import { importSpreadsheet, readSheet, sheetDrafts, starterCSV, type Sheet } from './spreadsheet.ts';
import { availableLayouts, checkedDraft, makeDraft, mapLayout, type Columns, type ImportRow } from './template-sheets.ts';
import './spreadsheet.css';

const RenderBatch = lazy(() => import('./automation.tsx').then(({ RenderBatch }) => ({ default: RenderBatch })));
const Share = lazy(() => import('../../pages/videos/share.tsx').then(({ Share }) => ({ default: Share })));
const formats = {
  Spreadsheets: '.csv,.xlsx',
  Documents: '.txt,.md,.markdown,.vtt,.srt',
  Calendar: '.ics',
};
const intros = {
  Spreadsheets: 'Choose a CSV or the first sheet of an Excel workbook (.xlsx). Each row makes one video.',
  Documents: 'Use a text file, Markdown document or subtitles (.srt or .vtt) to create a video.',
  Calendar: 'Choose a calendar file (.ics) to make a greeting for each meeting.',
  'Automation Tools': 'Make videos from a CSV, the first sheet of an Excel workbook, a calendar or a script. You can send a notice when they finish.',
};
type InputTool = keyof typeof intros;
export const supports = [...Object.keys(intros), 'Cloud Storage', 'Team Chat', 'Email'];

const gardenVisit = 'We meet at the garden gate at nine.\n\nBring a water bottle and a hat for the walk.';
const gardenCalendar = [
  'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20270501', 'SUMMARY:Garden tour', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20270508', 'SUMMARY:Seed exchange', 'END:VEVENT', 'END:VCALENDAR',
].join('\r\n');

export function parseRows(tool: string, text: string) {
  if (tool === 'Calendar') {
    const events = text.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1);
    return events.flatMap(event => {
      const meeting = event.split('END:VEVENT')[0]!;
      if (/^STATUS:CANCELLED\s*$/im.test(meeting)) return [];
      const title = meeting.match(/^SUMMARY[^:\r\n]*:(.+)$/m)?.[1]?.trim().replace(/\\([,;\\])/g, '$1') || 'Meeting';
      const date = meeting.match(/^DTSTART[^:\r\n]*:(\d{4})(\d\d)(\d\d)/m);
      return [{ title, scripts: [`Welcome to ${title}${date ? ' on ' + date.slice(1).join('-') : ''}.`] }];
    });
  }
  if (tool === 'Documents') return [{ title: titleFrom(text), scripts: paragraphs(text) }];
  const sheet = readSheet(text);
  if (sheet.script < 0) throw Error('Use a CSV file with a script column and an optional title column.');
  return sheetDrafts(sheet);
}

interface Props { name: string; close: () => void; sample?: boolean; background?: () => void }
interface SavedImport {
  sheet: Sheet | null;
  label: string;
  entries: ReturnType<typeof parseRows>;
  layoutId: string;
  columns: Columns;
  index: number;
}
export function Connect(props: Props) {
  if (Object.hasOwn(intros, props.name)) return <ImportDrafts {...props} name={props.name as InputTool}/>;
  return <Transfer name={props.name} close={props.close}/>;
}

function LayoutPreview({ row }: { row: ImportRow }) {
  const project = useMemo(() => makeDraft(row), [row]);
  const [scene, select] = useState(0);
  const index = Math.min(project.scenes.length - 1, scene);
  return <div className="sheet-preview">
    <SceneThumb project={project} scene={index} />
    <label>Preview scene
      <select className="input" value={index} onChange={event => select(Number(event.target.value))}>
        {row.scripts.map((_, i) => <option key={i} value={i}>Scene {i + 1}</option>)}
      </select>
    </label>
  </div>;
}

function ImportDrafts({ name, close, sample, background }: Props & { name: InputTool }) {
  const app = useApp();
  const task = useTask();
  const automatic = name === 'Automation Tools';
  const spreadsheet = name === 'Spreadsheets' || automatic;
  const [sheet, map] = useState<Sheet | null>(() => sample && spreadsheet ? readSheet(starterCSV) : null);
  const [label, describe] = useState(sample ? 'Example spreadsheet' : '');
  const [entries, set] = useState<ReturnType<typeof parseRows>>([]);
  const projects = useCollection('projects');
  const layouts = useMemo(() => availableLayouts(projects ?? []), [projects]);
  const [layoutId, chooseLayout] = useState('');
  const [columns, match] = useState<Columns>({});
  const layout = layouts.find(option => option.id === layoutId)?.project;
  const mapping = useMemo(() => {
    if (!sheet || !layoutId) return;
    if (!layout) return { rows: [], slots: [], errors: ['This template is missing. Choose another one.'] };
    try { return mapLayout(sheet, layout, columns); }
    catch (reason) { return { rows: [], slots: [], errors: [messageOf(reason)] }; }
  }, [columns, layout, layoutId, sheet]);
  const rows: ImportRow[] = useMemo(() => mapping?.rows ?? (sheet ? sheetDrafts(sheet) : entries), [sheet, mapping, entries]);
  const [index, preview] = useState(0);
  const [render, prepare] = useState<ImportRow[]>();
  const [saved, count] = useState<number>();
  const draft = useToolDraft<SavedImport | null>('integration-' + name, null);
  const current = rows[index] ?? rows[0];
  const oversized = rows.findIndex(row => row.scripts.length > 1000);
  const long = rows.findIndex(row => row.scripts.join('\n\n').length > 2000);
  const silent = rows.some(row => row.scripts.some(script => !script.trim()));
  const accept = automatic ? Object.values(formats).join(',') : formats[name];

  function reopen(snapshot: SavedImport) {
    task.cancel();
    map(snapshot.sheet);
    describe(snapshot.label);
    set(snapshot.entries);
    chooseLayout(snapshot.layoutId);
    match(snapshot.columns);
    preview(snapshot.index);
  }
  async function saveImport() {
    if (await draft.save({ sheet, label, entries, layoutId, columns, index })) {
      app.toast('Saved the import and column choices in this browser.');
    }
  }

  const read = (file: File) => task.run(async ({ signal }) => {
    set([]);
    map(null);
    match({});
    chooseLayout('');
    preview(0);
    describe('');
    if (file.size > 1024 * 1024) throw Error('Choose a file up to 1 MB.');
    if (!accept.split(',').some(ext => file.name.toLowerCase().endsWith(ext)))
      throw Error('Choose a file in one of these formats ' + accept.split(',').join(', ') + '.');
    if (/\.(csv|xlsx)$/i.test(file.name)) {
      const input = await importSpreadsheet(file, signal);
      signal.throwIfAborted();
      map(input);
    } else {
      const result = /\.ics$/i.test(file.name)
        ? parseRows('Calendar', await readUtf8(file))
        : parseRows('Documents', await readDocument(file));
      signal.throwIfAborted();
      if (!result.length || result.length > 100) throw Error('Choose a file with 1 to 100 entries.');
      set(result);
    }
    describe(file.name);
  });

  function example() {
    task.cancel();
    preview(0);
    match({});
    chooseLayout('');
    describe(spreadsheet ? 'Example spreadsheet' : name === 'Calendar' ? 'Example calendar' : 'Example script');
    if (spreadsheet) map(readSheet(starterCSV));
    else set(parseRows(name, name === 'Calendar' ? gardenCalendar : gardenVisit));
  }

  const create = (all: boolean) => task.run(async ({ signal }) => {
    if (!current) return;
    if (!all) {
      count(undefined);
      return openNew(app.store, await checkedDraft(app.store, current, signal));
    }
    const ids: string[] = [];
    count(0);
    try {
      for (const row of rows) {
        signal.throwIfAborted();
        const project = await checkedDraft(app.store, row, signal);
        await app.store.projects.put(project);
        ids.push(project.id);
        count(ids.length);
      }
      signal.throwIfAborted();
    } catch (error) {
      await Promise.allSettled(ids.map(id => app.store.projects.remove(id)));
      throw error;
    }
    app.toast(`Saved ${rows.length} drafts in Projects`);
    go('projects');
  });

  if (render) return createPortal(
    <Suspense fallback={<Modal title="Video setup" open onClose={() => prepare(undefined)}><p role="status">Opening video settings…</p></Modal>}>
      <RenderBatch rows={render} close={close} back={() => prepare(undefined)} />
    </Suspense>, document.body,
  );

  return (
    <Modal open title={name} onClose={close}>
      <div className="pg-stack sheet-intake">
        <p>{intros[name]} Use up to 1 MB and 100 entries. A blank line in a script starts a new scene.</p>
        <input type="file" aria-label={name === 'Spreadsheets' ? 'Import CSV or Excel' : 'Import ' + name}
          accept={accept} disabled={task.busy || draft.saving} onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void read(file);
          }}/>
        <div className="sheet-actions">
          <Button disabled={task.busy} onClick={example}>{spreadsheet ? 'Use example CSV' : 'Use example'}</Button>
          {spreadsheet && <Button onClick={() => download(new Blob([starterCSV], { type: 'text/csv;charset=utf-8' }), 'video-scripts.csv')}>
            Download example CSV
          </Button>}
        </div>
        {draft.saved && draft.value && <div className="sheet-actions">
          <Button disabled={task.busy || draft.saving} onClick={() => reopen(draft.value!)}>
            Reopen saved import · {draft.value.label}
          </Button>
          <Button disabled={task.busy || draft.saving} onClick={() => {
            if (confirm('Delete this saved import? Projects and the current preview will stay.')) void draft.clear();
          }}>Delete saved import</Button>
        </div>}
        {draft.error && <Notice tone="warn">{draft.error}</Notice>}
        {label && <strong>{label}</strong>}
        {sheet && <>
          <label>Make videos from
            <select className="input" value={layoutId} disabled={task.busy} onChange={e => {
              preview(0);
              match({});
              chooseLayout(e.target.value);
            }}>
              <option value="">A script column</option>
              {layouts.map(item => <option key={item.id} value={item.id}>Template · {item.name}</option>)}
            </select>
          </label>
          {!layoutId && label === 'Example spreadsheet' &&
            <small>Choose the Quick update template to see how these columns fill titles and narration.</small>}
          <div className="sheet-columns">
            {mapping?.slots.map(slot => (
              <label key={slot.key}>{slot.label} · {slot.kind}
                <select className="input" disabled={task.busy} value={slot.column} onChange={e => {
                  match({ ...columns, [slot.key]: Number(e.target.value) });
                  preview(0);
                }}>
                  <option value="-1">Choose a column</option>
                  {sheet.headers.map((header, i) => <option key={i} value={i}>{header}</option>)}
                </select>
              </label>
            ))}
            {(['script', 'title'] as const).filter(key => !mapping || key === 'title').map(key => (
              <label key={key}>{key === 'script' ? 'Script column' : 'Title column'}
                <select disabled={task.busy} className="input" value={sheet[key]} onChange={e => {
                  const column = Number(e.target.value);
                  preview(0);
                  map({ ...sheet, [key]: column });
                }}>
                  <option value="-1">{key !== 'title' ? 'Choose a column' : mapping ? 'Use template name and number' : 'Use the first words'}</option>
                  {sheet.headers.map((header, i) => <option key={i} value={i}>{header}</option>)}
                </select>
              </label>
            ))}
          </div>
          {mapping ? (mapping.errors.length > 0 && <Notice tone="warn">
            {rows.length > 0 && <p>Only the {plural(rows.length, 'valid row')} below will be included.</p>}
            <div className="sheet-errors">{mapping.errors.map((error, i) => <p key={i}>{error}</p>)}</div>
          </Notice>) : sheet.script < 0 ? <Notice>Choose the column that contains the words to say.</Notice>
            : sheet.script === sheet.title ? <Notice tone="warn">Choose different columns for the script and title.</Notice>
            : !rows.length ? <Notice tone="warn">That column has no scripts. Choose a different column.</Notice>
            : rows.length < sheet.data.length && <Notice tone="warn">Skipped {sheet.data.length - rows.length} entries without a script.</Notice>}
        </>}
        {label && <>
          <small>Save the imported text and column choices in this browser before leaving to set up a voice or presenter.</small>
          <div className="sheet-actions">
            <Button disabled={!draft.ready || draft.saving || task.busy} onClick={() => void saveImport()}>
              {draft.saving ? 'Saving…' : draft.value ? 'Replace saved import' : 'Save import'}
            </Button>
          </div>
        </>}
        {oversized >= 0 ? <Notice tone="danger">Draft {oversized + 1} has more than 1,000 scenes. Split it into smaller projects and import again.</Notice>
          : current && <>
            {rows.length > 1 ? <label>Draft to preview
              <select value={rows[index] ? index : 0} className="input" disabled={task.busy} onChange={e => preview(Number(e.target.value))}>
                {rows.map((row, i) => <option key={i} value={i}>{i + 1}. {row.title}</option>)}
              </select>
            </label> : <strong>{current.title}</strong>}
            {current.template && <LayoutPreview row={current} />}
            <ol aria-label="Scene preview" key={index}>
              {current.scripts.map((script, i) => <li key={i} dir="auto">{script}</li>)}
            </ol>
            {long >= 0 ? <Notice>Draft {long + 1} is over the 2,000 character batch limit. Shorten it or edit in Studio.</Notice>
              : silent ?
                <Notice>This template includes a silent scene. Open in Studio to edit or export it.</Notice>
              : <p>Choose a presenter and voice next. Review costs before rendering. You can also save drafts for free.</p>}
            <div className="sheet-actions">
              {long < 0 && !silent &&
                <Button variant="primary" disabled={task.busy || draft.saving} onClick={() => prepare(rows)}>Set up {plural(rows.length, 'video')}</Button>}
              <Button variant={long < 0 ? 'default' : 'primary'} disabled={task.busy} onClick={() => void create(false)}>Open in Studio</Button>
              {rows.length > 1 && <Button disabled={task.busy} onClick={() => void create(true)}>Create {rows.length} drafts</Button>}
            </div>
          </>}
        {task.busy && <p role="status">{!label ? 'Reading file…' : saved === undefined ? 'Opening Studio…' : `Saving drafts · ${saved} of ${rows.length}`}</p>}
        {task.error && <Notice tone="danger">{task.error}</Notice>}
        {background && <Button disabled={task.busy} onClick={background}>Schedule delivery or receive signed requests</Button>}
      </div>
    </Modal>
  );
}

function Transfer({ name, close }: Props) {
  const videos = useCollection('exports');
  const [id, select] = useState('');
  const [sharing, share] = useState(false);
  const video = videos?.find(v => v.id === id);
  if (sharing && video) return <Suspense fallback={<p role="status">Opening sharing options…</p>}>
    <Share video={video} close={() => share(false)}/>
  </Suspense>;
  return <Modal open title={name} onClose={close}>
    <div className="pg-stack sheet-intake">
      <p>{name === 'Cloud Storage' ? 'Download a finished video, then save it in a synced folder.'
        : name === 'Email' ? 'Download a video to attach to an email or choose a mail app in the system share menu.'
        : 'Send a video with a chat app in the system share menu, or download the file to attach it.'}</p>
      {!videos ? <p role="status">Loading videos…</p> : !videos.length ? <a href="#/projects">Open Projects to export a video</a> : <>
        <label>Finished video
          <select className="input" value={id} onChange={e => select(e.target.value)}>
            <option value="">Select a finished video</option>
            {videos.map(v => <option value={v.id} key={v.id}>{v.title} · {new Date(v.createdAt).toLocaleString()}</option>)}
          </select>
        </label>
        <Button variant="primary" disabled={!video} onClick={() => share(true)}>Review sharing options</Button>
      </>}
    </div>
  </Modal>;
}
