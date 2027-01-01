/** Makes a chart from numbers somebody types or pastes, and edits the one that is selected. */
import { FRAME_SIZE, type ChartElement, type ChartKind } from '@openheygen/contracts';
import { CHART_LIMIT, chartProblem, readChart, writeChart } from '@openheygen/studio-core';
import { Notice } from '@openheygen/ui-theme';
import { useEffect, useId, useRef, useState } from 'react';
import { ColorField, FileButton, Section } from '../controls.tsx';
import { useEditor } from '../context.tsx';
import './chart.css';

const KINDS: Array<{ kind: ChartKind; label: string; example: string; title: string; picture: string }> = [
  { kind: 'columns', label: 'Columns', title: 'Visitors each month', example: 'January, 120\nFebruary, 180\nMarch, 260', picture: 'M4 20V13h5v7zM10.5 20V9h5v11zM17 20V4h5v16z' },
  { kind: 'bars', label: 'Bars', title: 'What people asked for', example: 'Longer opening hours, 46%\nMore parking, 31%\nA new menu, 23%', picture: 'M4 4h17v4H4zM4 10h11v4H4zM4 16h7v4H4z' },
  { kind: 'line', label: 'Line', title: 'Members since the start', example: '2022, 210\n2023, 340\n2024, 390\n2025, 620', picture: 'M3 17l6-5 4 3 8-10 1.6 1.3L13.4 18 9.2 14.7 4.3 18.7z' },
  { kind: 'donut', label: 'Donut', title: 'Where the money goes', example: 'People, 55%\nRent, 25%\nEverything else, 20%', picture: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8z' },
];

export function ChartTiles() {
  const { state, scene, project, brandColors, player, timeline, sceneIndex } = useEditor();
  const add = ({ kind, label, title, example }: (typeof KINDS)[number]) => {
    const { rows, prefix, suffix } = readChart(example); const frame = FRAME_SIZE[project.aspect]; const w = project.aspect === '16:9' ? 0.5 : 0.84; const h = Math.min(0.6, (w * frame.width * 0.62) / frame.height);
    const length = (timeline.sceneStarts[sceneIndex + 1] ?? timeline.duration) - (timeline.sceneStarts[sceneIndex] ?? 0);
    // Show the finished chart, not the empty one it grows from.
    player.seek(Math.min(1.3, length * 0.6));
    state.addElements(scene.id, [{ id: crypto.randomUUID(), type: 'chart', chart: kind, name: `${label} chart`, title, rows, ...(prefix && { prefix }), ...(suffix && { suffix }),
      color: brandColors.find((c) => /^#[0-9a-f]{6}$/i.test(c)) ?? '#257de0', ink: '#191919', background: '#ffffff', from: 0, to: 1, x: 0.5 - w / 2, y: 0.5 - h / 2, w, h }]);
  };
  return <Section title="Charts"><div className="ed-grid2 ed-charts">{KINDS.map((k) => <button key={k.kind} type="button" className="ed-shape ed-chart-tile" title={`Add a ${k.label.toLowerCase()} chart`} onClick={() => add(k)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={k.picture} fill="currentColor" /></svg><em>{k.label}</em></button>)}</div></Section>;
}

/** Give it the layer id as key, so another chart starts with its own text. */
export function ChartEditor({ layer }: { layer: ChartElement }) {
  const { state, scene } = useEditor(); const help = useId();
  const stored = writeChart(layer); const [draft, setDraft] = useState(stored); const [problem, setProblem] = useState<string | null>(null);
  // What this box last wrote or read. Anything else came from undo or find and replace, and is shown.
  const known = useRef(stored);
  useEffect(() => { if (known.current !== stored) { known.current = stored; setDraft(stored); setProblem(null); } }, [stored]);
  const set = (patch: Partial<ChartElement>, key: string) => state.updateElement(scene.id, layer.id, patch, { key: `${key}:${layer.id}` });
  const type = (text: string) => {
    setDraft(text);
    try {
      const { rows, prefix, suffix, heading } = readChart(text); const wrong = chartProblem({ chart: layer.chart, rows });
      if (wrong) throw new Error(wrong);
      setProblem(null); known.current = writeChart({ rows, prefix, suffix });
      if (known.current !== stored) set({ rows, prefix, suffix, ...(heading && !layer.title.trim() && { title: heading }) }, 'rows');
    } catch (error) { setProblem((error as Error).message); }
  };
  return <section className="ed-section ed-chart"><h3>Chart</h3>
    <div className="ed-chart-kinds" role="group" aria-label="Kind of chart">{KINDS.map((k) => { const wrong = chartProblem({ chart: k.kind, rows: layer.rows });
      return <button key={k.kind} type="button" aria-pressed={k.kind === layer.chart} disabled={!!wrong && k.kind !== layer.chart} title={wrong ?? k.label} onClick={() => set({ chart: k.kind }, 'kind')}>{k.label}</button>; })}</div>
    <label className="field"><span>Title</span><input className="input" data-doc maxLength={CHART_LIMIT.title} value={layer.title} onChange={(e) => set({ title: e.target.value }, 'title')} /></label>
    <label className="field"><span>Names and numbers</span><textarea className="input" data-doc rows={Math.min(12, Math.max(5, layer.rows.length + 1))} value={draft} spellCheck={false} aria-invalid={!!problem} aria-describedby={help} onChange={(e) => type(e.target.value)} /></label>
    <p id={help} className="small muted">One on each line, like “March, $1,200” or “Rent, 25%”. You can paste two columns from a spreadsheet.</p>
    {problem ? <Notice tone="warn">{problem} The video keeps the last numbers that worked.</Notice> : null}
    <FileButton accept=".csv,.tsv,.txt,text/csv,text/plain" onFiles={async ([file]) => {
      if (!file) return;
      if (file.size > 100_000) throw new Error('Choose a smaller file, with one name and one number on each line.');
      type(await file.text());
    }}>Open a CSV file</FileButton>
    {layer.chart === 'donut' ? null : <ColorField label="Chart color" value={layer.color} onChange={(color) => set({ color }, 'color')} />}
    <ColorField label="Text color" value={layer.ink} onChange={(ink) => set({ ink }, 'ink')} />
    <label className="ed-switchrow">Card behind the chart<input type="checkbox" checked={!!layer.background} onChange={(e) => set({ background: e.target.checked ? '#ffffff' : undefined }, 'card')} /></label>
    {layer.background ? <ColorField label="Card color" value={layer.background} onChange={(background) => set({ background }, 'background')} /> : null}
    <label className="ed-switchrow">Grow when it appears<input type="checkbox" checked={layer.build !== false} onChange={(e) => set({ build: e.target.checked }, 'build')} /></label>
  </section>;
}
