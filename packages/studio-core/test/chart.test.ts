import type { ChartElement, Project } from '@openheygen/contracts';
import { describe, expect, test } from 'vitest';
import { chartNumber, chartProblem, chartProgress, chartRange, drawChart, layerTexts, readChart, withLayerTexts, writeChart } from '../src/chart.ts';
import { drawFrame, projectText, stillFrameKey } from '../src/compose.ts';
import { createProject, createScene } from '../src/project.ts';

const layer = (patch: Partial<ChartElement> = {}): ChartElement => ({
  id: 'c', type: 'chart', name: 'Chart', chart: 'columns', title: 'Visitors', rows: [{ label: 'March', value: 120 }, { label: 'April', value: -60 }],
  color: '#257de0', ink: '#191919', x: 0.1, y: 0.1, w: 0.6, h: 0.6, from: 0, to: 1, ...patch,
});
const rows = (text: string) => readChart(text).rows.map((r) => [r.label, r.value]);

describe('reading numbers', () => {
  test.each([
    ['March, 120', 'March', 120], ['March\t1,200', 'March', 1200], ['March, 1,200.5', 'March', 1200.5], ['March: 12', 'March', 12], ['Item 2 300', 'Item 2', 300],
    ['Smith, J, 30', 'Smith, J', 30], ['"Smith, J",30', 'Smith, J', 30], ['Jan,"1,200"', 'Jan', 1200], ['Jan, 2025, 30', 'Jan, 2025', 30], ['10:30, 5', '10:30', 5],
    ['März;1.234,5', 'März', 1234.5], ['Mars;1\u202f200', 'Mars', 1200], ['Zürich;1,5', 'Zürich', 1.5], ['Genf;1’200', 'Genf', 1200], ['Loss, -4', 'Loss', -4], ['Loss, −4', 'Loss', -4], ['Item 1, 200', 'Item 1', 200],
  ])('%s', (line, label, value) => { expect(rows(line)).toEqual([[label, value]]); });

  test('units are kept once, and a heading becomes the title', () => {
    expect(readChart('Month\tSales\nJan\t$1,200\nFeb\t-$300')).toEqual({ heading: 'Sales', prefix: '$', suffix: '', rows: [{ label: 'Jan', value: 1200 }, { label: 'Feb', value: -300 }] });
    expect(readChart('A, 12.5%\n\nB, 30%')).toMatchObject({ suffix: '%', heading: '' });
    expect(readChart('A, 5 km\nB, 7')).toMatchObject({ suffix: 'km' });
  });
  test('says which line is wrong', () => {
    expect(() => readChart('A, 1\nB')).toThrow('Line 2');
    expect(() => readChart('\nA, 1\n\nB, 3 kg\nC, 4 m')).toThrow('Line 5 has another unit');
    expect(() => readChart('A\t1\t2')).toThrow('more than two columns');
    expect(() => readChart('  ')).toThrow('Add a name');
    expect(() => readChart(Array.from({ length: 25 }, (_, i) => `Row ${i}, 1`).join('\n'))).toThrow('up to 24');
    expect(() => readChart(`${'x'.repeat(81)}, 1`)).toThrow('Shorten');
  });
  test('editing a chart starts with text that reads back the same', () => {
    for (const text of ['Jan, $1,200\nFeb, -$30.25', 'Item 2, 5%', '"Say ""hi"", 5", 3', '"Jan, 1", 200', 'A, 0.0000001', '年, 3', 'A, 5 km']) {
      const { heading: _, ...data } = readChart(text);
      const { heading: __, ...again } = readChart(writeChart(data));
      expect(again).toEqual(data);
    }
    // A name that would be read as part of the number is put in quotes.
    const odd = [{ label: 'Jan, 1', value: 200 }, { label: 'Q 1', value: 1 }];
    expect(readChart(writeChart({ rows: odd })).rows).toEqual(odd);
  });
});

test('a donut refuses numbers that are not parts of a whole', () => {
  const values = (...list: number[]) => list.map((value, i) => ({ label: `${i}`, value }));
  expect(chartProblem({ chart: 'donut', rows: values(1, -1) })).toMatch('below zero');
  expect(chartProblem({ chart: 'donut', rows: values(0, 0) })).toMatch('above zero');
  expect(chartProblem({ chart: 'donut', rows: values(...Array(9).fill(1)) })).toMatch('up to 8');
  expect(chartProblem({ chart: 'line', rows: values(1) })).toMatch('two numbers');
  expect(chartProblem({ chart: 'columns', rows: values(1, -1) })).toBeNull();
});

test('bars start at zero, a line follows its numbers', () => {
  const values = [{ label: 'a', value: 1000 }, { label: 'b', value: 1100 }];
  expect(chartRange({ chart: 'bars', rows: values })).toEqual({ low: 0, high: 1100 });
  expect(chartRange({ chart: 'columns', rows: [{ label: 'a', value: 0 }] })).toEqual({ low: 0, high: 1 });
  expect(chartRange({ chart: 'line', rows: values }).low).toBe(988);
  expect(chartRange({ chart: 'line', rows: [{ label: 'a', value: 5 }, { label: 'b', value: 5 }] })).toMatchObject({ low: 4.4, high: 5.6 });
});

test('numbers keep their decimals and unit while they count', () => {
  const data = { rows: [{ label: 'a', value: 1234.5 }, { label: 'b', value: 2 }], prefix: '$', suffix: '' };
  expect([1234.5, 2, -0.01].map((v) => chartNumber(data, v))).toEqual(['$1,234.5', '$2.0', '$0.0']);
  expect(chartNumber({ rows: [{ label: 'a', value: -5 }], suffix: 'km' }, -5)).toBe('-5 km');
  expect(chartNumber({ rows: [{ label: 'a', value: 5 }], suffix: '%' }, 5)).toBe('5%');
});

test('grows once, in no more than half of its time on screen', () => {
  expect([0, 1.2, 9].map((t) => chartProgress({}, t, 10))).toEqual([0, 1, 1]);
  expect(chartProgress({}, 0.5, 1)).toBe(1); expect(chartProgress({ build: false }, 0, 10)).toBe(1);
});

/** Records what is painted and where. Letters are half as wide as they are high. */
function paint(e: ChartElement, progress: number, box = { x: 100, y: 50, width: 640, height: 360 }) {
  const texts: Array<{ text: string; from: number; to: number; y: number }> = []; const fills: Array<{ x: number; y: number; w: number; h: number }> = []; const arcs: number[][] = []; const lines: number[][] = []; let last: number[] = [];
  const state: Record<string, unknown> = { font: '', textAlign: 'left', globalAlpha: 1 };
  const wide = (text: string) => text.length * parseFloat(/([\d.]+)px/.exec(String(state.font))![1]!) * 0.5;
  const ctx = new Proxy(state, { get: (t, k: string) => t[k] ?? ((...a: never[]) => {
    if (k === 'measureText') return { width: wide(a[0]!) };
    if (k === 'roundRect') last = a.slice(0, 4);
    if (k === 'fill' && last.length) { fills.push({ x: last[0]!, y: last[1]!, w: last[2]!, h: last[3]! }); last = []; }
    if (k === 'arc') arcs.push(a);
    if (k === 'lineTo') lines.push(a);
    if (k === 'fillText') { const [text, x, y] = a as unknown as [string, number, number]; const w = wide(text); const from = state.textAlign === 'center' ? x - w / 2 : state.textAlign === 'right' ? x - w : x; texts.push({ text, from, to: from + w, y }); }
    return undefined;
  }), set: (t, k: string, v) => { t[k] = v; return true; } });
  drawChart(ctx as unknown as CanvasRenderingContext2D, e, box, progress, 'sans-serif');
  return { texts, fills, arcs, lines };
}

describe('painting', () => {
  test('columns stand on zero, and their heights match the numbers', () => {
    const { fills, texts } = paint(layer(), 1); const [up, down] = fills;
    expect(up!.h / down!.h).toBeCloseTo(2); expect(up!.y + up!.h).toBeCloseTo(down!.y);
    expect(texts.map((t) => t.text)).toEqual(['Visitors', '120', '-60', 'March', 'April']);
    expect(paint(layer(), 0.5).fills[0]!.h).toBeCloseTo(up!.h / 2);
  });
  test('bars grow to both sides of zero', () => {
    const [up, down] = paint(layer({ chart: 'bars' }), 1).fills;
    expect(up!.w / down!.w).toBeCloseTo(2); expect(down!.x + down!.w).toBeCloseTo(up!.x);
  });
  test('a line is drawn from the left and marks only the numbers that matter', () => {
    const line = layer({ chart: 'line', title: '', rows: [3, 9, 4, 1, 5].map((value, i) => ({ label: `${2020 + i}`, value })) });
    const numbers = (p: number) => paint(line, p).texts.map((t) => t.text).filter((t) => t.length === 1);
    expect(numbers(1).sort()).toEqual(['1', '3', '5', '9']); expect(numbers(0)).toEqual(['3']);
  });
  test('the number of a low point is under the line, and two close ones do not cover each other', () => {
    const { texts, arcs } = paint(layer({ chart: 'line', title: '', rows: [3, 9, 19, 18].map((value, i) => ({ label: `Day ${i}`, value })) }), 1);
    const [last, top, first] = arcs; const at = (text: string) => texts.find((t) => t.text === text)!.y;
    expect(at('18')).toBeGreaterThan(last![1]!); expect(at('19')).toBeLessThan(top![1]!); expect(at('3')).toBeGreaterThan(first![1]!);
  });
  test('a long list shows fewer names instead of cutting all of them off', () => {
    const list = Array.from({ length: 24 }, (_, i) => ({ label: `${i}:00 hours`, value: i + 100 }));
    const names = paint(layer({ rows: list }), 1).texts.map((t) => t.text).filter((t) => t.includes(':'));
    expect(names.length).toBeGreaterThanOrEqual(4); expect(names.length).toBeLessThan(24); expect(names.join()).not.toContain('…');
  });
  test('the parts of a donut fill the circle in order', () => {
    const donut = layer({ chart: 'donut', rows: [{ label: 'a', value: 3 }, { label: 'b', value: 1 }, { label: 'none', value: 0 }] });
    const parts = (p: number) => paint(donut, p).arcs.filter((a) => a[4] !== Math.PI * 2);
    expect(parts(1)).toHaveLength(2); expect(parts(1)[0]![4]! - parts(1)[0]![3]!).toBeCloseTo(Math.PI * 1.5, 0);
    expect(parts(0.5)).toHaveLength(1); expect(parts(0)).toHaveLength(0);
  });
  test.each(['columns', 'bars', 'line', 'donut'] as const)('%s stay inside their box, whatever the names', (chart) => {
    for (const box of [{ x: 100, y: 50, width: 640, height: 360 }, { x: 10, y: 10, width: 260, height: 700 }, { x: 0, y: 0, width: 900, height: 120 }]) for (const count of [2, 8, ...(chart === 'donut' ? [] : [24])]) {
      const list = Array.from({ length: count }, (_, i) => ({ label: `A very long name for number ${i} of the chart`, value: chart === 'donut' ? i + 1 : (i - 1) * 1234 }));
      const { texts, fills } = paint(layer({ chart, rows: list, background: '#ffffff', title: 'A title that is much too long for a chart of this size, and then some more' }), 1, box);
      for (const t of texts) { expect(t.from).toBeGreaterThanOrEqual(box.x - 0.5); expect(t.to).toBeLessThanOrEqual(box.x + box.width + 0.5); expect(t.y).toBeGreaterThan(box.y); expect(t.y).toBeLessThan(box.y + box.height); }
      for (const f of fills) { expect(f.x).toBeGreaterThanOrEqual(box.x - 0.5); expect(f.x + f.w).toBeLessThanOrEqual(box.x + box.width + 0.5); expect(f.y + f.h).toBeLessThanOrEqual(box.y + box.height + 0.5); }
    }
  });
});

describe('in a project', () => {
  const project = (e: ChartElement): Project => ({ ...createProject(), scenes: [{ ...createScene(), silentDurationSec: 10, elements: [e] }] });
  test('export paints every frame while it grows, and reuses the picture after that', () => {
    const key = (t: number, e = layer()) => stillFrameKey(project(e), 0, t);
    expect(key(0.2)).not.toBe(key(0.3)); expect(key(1.19)).not.toBe(key(1.3)); expect(key(2)).toBe(key(5));
    expect(key(0.2, layer({ build: false }))).toBe(key(0.3, layer({ build: false })));
    // A chart that starts later grows from there.
    const late = layer({ from: 0.5 }); expect(key(1, late)).toBe(key(2, late)); expect(key(5.2, late)).not.toBe(key(5.4, late));
  });
  test('its words are loaded, found and replaced like other text on screen', () => {
    expect(projectText(project(layer({ title: 'Über', suffix: '€' })))).toMatch(/Ü.*€/su);
    expect(layerTexts(layer())).toEqual(['Visitors', 'March', 'April']);
    expect(withLayerTexts(layer(), ['Gäste', 'März', 'x'.repeat(100)])).toMatchObject({ title: 'Gäste', rows: [{ label: 'März', value: 120 }, { label: 'x'.repeat(80), value: -60 }] });
  });
  test('a chart that is hidden is not painted', () => {
    const seen: string[] = []; const ctx = new Proxy({ canvas: { width: 1280, height: 720 }, measureText: () => ({ width: 1 }) } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? ((text: unknown) => { if (k === 'fillText') seen.push(String(text)); }), set: (t, k: string, v) => { t[k] = v; return true; } });
    const draw = (e: ChartElement) => { seen.length = 0; drawFrame(ctx as unknown as CanvasRenderingContext2D, { ...project(e), aiLabel: false }, 0, 5, new Map()); return seen.includes('Visitors'); };
    expect([draw(layer()), draw(layer({ hidden: true }))]).toEqual([true, false]);
  });
});
