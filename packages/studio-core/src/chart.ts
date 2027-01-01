/** Charts on the canvas. The numbers stay in the project, so a chart can be edited, translated and drawn sharp at any size. */
import type { ChartElement, ChartRow, SceneElement } from '@openheygen/contracts';

/** Slices keep this order, so neighbours stay apart for people who see fewer colors. Checked for color blindness side by side. */
export const SLICE_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'] as const;
export const CHART_LIMIT = { rows: 24, slices: SLICE_COLORS.length, label: 80, title: 120, unit: 8, value: 1e15 } as const;
const BUILD_SEC = 1.2;

// Reading numbers that somebody pasted

export interface ChartData { rows: ChartRow[]; prefix: string; suffix: string; /** The heading above the numbers, when the first line had one. */ heading: string }
const CURRENCY = '\\p{Sc}|Rs\\.?|PKR|USD|EUR|GBP|INR';
const UNIT = '%|[\\p{L}°/][\\p{L}\\p{M}°/²³]{0,7}';
/** The space before the separator belongs to the separator. The first split whose second half is a whole number wins, so "Smith, J, 30" and "Item 2, 1,200" both work. */
const SPLITS = /\s*[,;:\t|]\s*|\s+/gu;

function readNumber(raw: string, separator: string): { value: number; prefix: string; suffix: string } | null {
  const text = raw.trim().replace(/^"(.*)"$/u, '$1').replace(/[−–]/gu, '-');
  const found = new RegExp(`^(-?)\\s*(${CURRENCY})?\\s*(-?)([\\d.,’'\\u00a0\\u202f ]*\\d)\\s*(${UNIT})?$`, 'iu').exec(text);
  if (!found || (found[1] && found[3])) return null;
  // A comma or a space between two numbers may be the end of the label, so groups need exactly three digits.
  let digits = found[4]!;
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/u.test(digits)) digits = digits.replaceAll(',', '');
  else if (/^\d{1,3}([.’'\u00a0\u202f]\d{3}){2,}(,\d+)?$/u.test(digits) || /^\d{1,3}([.’'\u00a0\u202f]\d{3})+,\d+$/u.test(digits) || /^\d{1,3}([’'\u00a0\u202f]\d{3})+$/u.test(digits))
    digits = digits.replace(/[.’'\u00a0\u202f]/gu, '').replace(',', '.');
  // "1,5" is one and a half, except where a comma ends the label.
  else if (/^\d+,\d+$/u.test(digits) && !separator.includes(',')) digits = digits.replace(',', '.');
  if (!/^(\d+(\.\d+)?|\.\d+)$/u.test(digits)) return null;
  const value = Number(digits) * (found[1] || found[3] ? -1 : 1);
  return Math.abs(value) <= CHART_LIMIT.value ? { value: value || 0, prefix: found[2] ?? '', suffix: found[5] ?? '' } : null;
}
function readLine(line: string): (ChartRow & { prefix: string; suffix: string }) | null {
  const quoted = /^"((?:[^"]|"")+)"(\s*[,;:\t|]\s*)(.+)$/u.exec(line);
  if (quoted) {
    const number = readNumber(quoted[3]!, quoted[2]!);
    return number && { label: quoted[1]!.replaceAll('""', '"').trim(), ...number };
  }
  for (const split of line.matchAll(SPLITS)) {
    const label = line.slice(0, split.index).trim(); const number = label && readNumber(line.slice(split.index + split[0].length), split[0]);
    if (number) return { label, ...number };
  }
  return null;
}
/** One line for each bar, point or slice: a name, then a number. Cells copied from a spreadsheet and CSV lines work too. */
export function readChart(text: string): ChartData {
  const lines = text.split(/\r?\n/u).map((line, index) => ({ line: line.replace(/[;,\t ]+$/u, '').trim(), at: index + 1 })).filter((l) => l.line);
  const rows: ChartRow[] = []; let prefix = ''; let suffix = ''; let heading = '';
  for (const [index, { line, at }] of lines.entries()) {
    const row = readLine(line);
    if (!row) {
      if (index === 0 && lines.length > 1) { heading = line.split(/[,;\t|]/u).at(-1)!.replace(/^"|"$/gu, '').trim().slice(0, CHART_LIMIT.title); continue; }
      throw new Error(`Line ${at} needs a name and then one number, like "March, 120".`);
    }
    if (row.label.includes('\t')) throw new Error(`Line ${at} has more than two columns. Copy the names and one column of numbers.`);
    if (row.label.length > CHART_LIMIT.label) throw new Error(`Shorten the name on line ${at} to ${CHART_LIMIT.label} letters.`);
    if ((row.prefix && prefix && row.prefix !== prefix) || (row.suffix && suffix && row.suffix !== suffix)) throw new Error(`Line ${at} has another unit than the lines above. Use the same unit for every number.`);
    prefix ||= row.prefix; suffix ||= row.suffix;
    rows.push({ label: row.label, value: row.value });
  }
  if (!rows.length) throw new Error('Add a name and a number on each line, like "March, 120".');
  if (rows.length > CHART_LIMIT.rows) throw new Error(`Use up to ${CHART_LIMIT.rows} lines. More would be too small to read in a video.`);
  return { rows, prefix, suffix, heading };
}
/** The same numbers as text again, for editing. readChart gives back what went in. */
export const writeChart = ({ rows, prefix = '', suffix = '' }: Pick<ChartElement, 'rows' | 'prefix' | 'suffix'>): string => rows.map(({ label, value }) =>
  `${/["\n]/u.test(label) || readLine(`${label}, 1`)?.label !== label ? `"${label.replaceAll('"', '""')}"` : label}, ${value < 0 ? '-' : ''}${prefix}${plain(Math.abs(value))}${suffix}`).join('\n');
const plain = (value: number) => value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });

/** Why this kind of chart cannot show these numbers, or null. */
export function chartProblem({ chart, rows }: Pick<ChartElement, 'chart' | 'rows'>): string | null {
  if (chart === 'donut') {
    if (rows.some((r) => r.value < 0)) return 'A donut shows parts of a whole, so it has no place for numbers below zero. Choose columns or bars.';
    if (!rows.some((r) => r.value > 0)) return 'A donut needs at least one number above zero.';
    if (rows.length > CHART_LIMIT.slices) return `A donut shows up to ${CHART_LIMIT.slices} parts. Add the small ones together, or choose bars.`;
  }
  return chart === 'line' && rows.length < 2 ? 'A line needs at least two numbers.' : null;
}

// Words in layers, so every feature that reads text on screen finds the words in a chart too

export function layerTexts(layer: SceneElement): string[] {
  return layer.type === 'text' ? [layer.text] : layer.type === 'chart' ? [layer.title, ...layer.rows.map((r) => r.label)] : [];
}
/** texts has the order and length of layerTexts. */
export function withLayerTexts<T extends SceneElement>(layer: T, texts: readonly string[]): T {
  if (layer.type === 'text') return { ...layer, text: texts[0] ?? layer.text };
  if (layer.type !== 'chart') return layer;
  // A project file accepts no longer ones, and a translation can be longer than the original.
  return { ...layer, title: (texts[0] ?? layer.title).slice(0, CHART_LIMIT.title), rows: layer.rows.map((r, i) => ({ ...r, label: (texts[i + 1] ?? r.label).slice(0, CHART_LIMIT.label) })) };
}
/** Everything a chart paints, for loading the right alphabets. */
export const layerLetters = (layer: SceneElement): string => layerTexts(layer).join('') + (layer.type === 'chart' ? `0123456789.,-…${layer.prefix ?? ''}${layer.suffix ?? ''}` : '');

// Layout and painting

interface Box { x: number; y: number; width: number; height: number }
type Ctx = CanvasRenderingContext2D;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 0 when the layer appears, 1 when everything is drawn. */
export function chartProgress(layer: Pick<ChartElement, 'build'>, time: number, length: number): number {
  if (layer.build === false) return 1;
  const t = clamp(time / Math.max(0.001, Math.min(BUILD_SEC, length / 2)), 0, 1);
  return 1 - (1 - t) ** 3;
}
export function chartNumber({ rows, prefix = '', suffix = '' }: Pick<ChartElement, 'rows' | 'prefix' | 'suffix'>, value: number): string {
  // As many decimals as the longest number somebody typed, so 2 and 2.5 line up and a counting number does not jump about.
  const digits = Math.min(4, Math.max(0, ...rows.map((r) => plain(Math.abs(r.value)).split('.')[1]?.length ?? 0)));
  const text = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const space = /^\p{L}{2}/u.test(suffix) ? ' ' : '';
  return `${value < 0 && /[1-9]/u.test(text) ? '-' : ''}${prefix}${/\p{L}$/u.test(prefix) ? ' ' : ''}${text}${space}${suffix}`;
}
/** Bars always start at zero. A line may start higher, because its shape is what matters. */
export function chartRange({ chart, rows }: Pick<ChartElement, 'chart' | 'rows'>): { low: number; high: number } {
  const values = rows.map((r) => r.value); const min = Math.min(...values); const max = Math.max(...values);
  if (chart !== 'line') return { low: Math.min(0, min), high: Math.max(0, max) || (min < 0 ? 0 : 1) };
  const room = (max - min) * 0.12 || Math.abs(max) * 0.12 || 1;
  return { low: min >= 0 ? Math.max(0, min - room) : min - room, high: max + room };
}

const font = (weight: number, size: number, family: string) => `${weight} ${size}px ${family}`;
function shorten(ctx: Ctx, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  const letters = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment);
  while (letters.length && ctx.measureText(`${letters.join('').trimEnd()}…`).width > width) letters.pop();
  return letters.length ? `${letters.join('').trimEnd()}…` : '';
}
/** The largest size up to `size` at which every text fits, but never below a readable share of it. */
function sizeFor(ctx: Ctx, texts: string[], width: number, size: number, weight: number, family: string): number {
  ctx.font = font(weight, size, family);
  const widest = Math.max(1, ...texts.map((t) => ctx.measureText(t).width));
  return size * clamp(width / widest, 0.62, 1);
}
/** The names under columns or a line. Long lists show every second name, or fewer, because a row of cut-off names says nothing. */
function namesBelow(ctx: Ctx, rows: ChartElement['rows'], area: Box, unit: number, family: string): { size: number; draw: () => void } {
  const slot = area.width / rows.length;
  const size = sizeFor(ctx, rows.map((r) => r.label), slot * 0.92, unit, 400, family);
  const draw = () => {
    ctx.font = font(400, size, family); ctx.textAlign = 'center';
    const widest = Math.max(...rows.map((r) => ctx.measureText(r.label).width));
    const step = rows.length > 8 ? clamp(Math.ceil(widest / (slot * 0.92)), 1, Math.ceil(rows.length / 4)) : 1;
    for (let i = 0; i < rows.length; i += step) {
      const text = shorten(ctx, rows[i]!.label, slot * step * 0.92); const half = ctx.measureText(text).width / 2;
      ctx.fillText(text, clamp(area.x + slot * (i + 0.5), area.x + half, Math.max(area.x + half, area.x + area.width - half)), area.y + area.height - size * 0.7);
    }
  };
  return { size, draw };
}
function bar(ctx: Ctx, x: number, y: number, width: number, height: number, corners: [number, number, number, number]): void {
  if (width <= 0 || height <= 0) return;
  ctx.beginPath(); ctx.roundRect(x, y, width, height, corners); ctx.fill();
}

export function drawChart(ctx: Ctx, layer: ChartElement, box: Box, progress: number, family: string): void {
  const unit = clamp(Math.min(box.height * 0.07, box.width * 0.05), 7, 40);
  if (layer.background) { ctx.fillStyle = layer.background; ctx.beginPath(); ctx.roundRect(box.x, box.y, box.width, box.height, unit * 0.7); ctx.fill(); }
  const pad = layer.background ? unit : 0;
  const area = { x: box.x + pad, y: box.y + pad, width: box.width - pad * 2, height: box.height - pad * 2 };
  ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (layer.title.trim()) {
    const size = sizeFor(ctx, [layer.title], area.width, unit * 1.5, 800, family);
    ctx.font = font(800, size, family); ctx.fillStyle = layer.ink; ctx.textAlign = 'left';
    ctx.fillText(shorten(ctx, layer.title, area.width), area.x, area.y + unit * 0.9);
    area.y += unit * 2.5; area.height -= unit * 2.5;
  }
  if (area.width <= 0 || area.height <= 0 || !layer.rows.length || chartProblem(layer)) return;
  const paint = { columns: drawColumns, bars: drawBars, line: drawLine, donut: drawDonut }[layer.chart];
  paint(ctx, layer, area, progress, unit, family);
}

type Paint = (ctx: Ctx, layer: ChartElement, area: Box, progress: number, unit: number, family: string) => void;

const drawColumns: Paint = (ctx, layer, area, progress, unit, family) => {
  const { rows, ink, color } = layer; const slot = area.width / rows.length; const { low, high } = chartRange(layer);
  const numbers = rows.map((r) => chartNumber(layer, r.value));
  const names = namesBelow(ctx, rows, area, unit, family); const sums = sizeFor(ctx, numbers, slot * 0.96, unit, 600, family);
  const top = area.y + (high > 0 ? sums * 1.5 : 0); const bottom = area.y + area.height - names.size * 1.7 - (low < 0 ? sums * 1.5 : 0);
  const scale = Math.max(1, bottom - top) / (high - low); const zero = top + high * scale; const width = Math.min(slot * 0.62, unit * 5); const round = Math.min(unit * 0.3, width / 2);
  rows.forEach((row, i) => {
    const centre = area.x + slot * (i + 0.5); const long = Math.abs(row.value) * scale * progress; const up = row.value >= 0;
    ctx.fillStyle = color; bar(ctx, centre - width / 2, up ? zero - long : zero, width, long, up ? [round, round, 0, 0] : [0, 0, round, round]);
    ctx.fillStyle = ink; ctx.textAlign = 'center';
    ctx.font = font(600, sums, family); ctx.fillText(shorten(ctx, chartNumber(layer, row.value * progress), slot), centre, up ? zero - long - sums * 0.8 : zero + long + sums * 0.8);
  });
  names.draw();
  axis(ctx, ink, unit, area.x, zero, area.x + area.width, zero);
};

const drawBars: Paint = (ctx, layer, area, progress, unit, family) => {
  const { rows, ink, color } = layer; const slot = area.height / rows.length; const { low, high } = chartRange(layer);
  const names = Math.min(unit, slot * 0.62); const gap = names * 0.6;
  ctx.font = font(400, names, family);
  const side = Math.min(area.width * 0.36, Math.max(...rows.map((r) => ctx.measureText(r.label).width)));
  ctx.font = font(600, names, family);
  const room = (negative: boolean) => Math.max(0, ...rows.filter((r) => r.value < 0 === negative).map((r) => ctx.measureText(chartNumber(layer, r.value)).width + gap));
  const left = area.x + side + gap + room(true); const right = area.x + area.width - room(false);
  const scale = Math.max(1, right - left) / (high - low); const zero = left - low * scale; const thick = Math.min(slot * 0.66, unit * 2.4); const round = Math.min(unit * 0.3, thick / 2);
  rows.forEach((row, i) => {
    const middle = area.y + slot * (i + 0.5); const long = Math.abs(row.value) * scale * progress; const up = row.value >= 0;
    ctx.fillStyle = color; bar(ctx, up ? zero : zero - long, middle - thick / 2, long, thick, up ? [0, round, round, 0] : [round, 0, 0, round]);
    ctx.fillStyle = ink; ctx.font = font(600, names, family); ctx.textAlign = up ? 'left' : 'right';
    ctx.fillText(chartNumber(layer, row.value * progress), up ? zero + long + gap * 0.7 : zero - long - gap * 0.7, middle);
    ctx.font = font(400, names, family); ctx.textAlign = 'right'; ctx.fillText(shorten(ctx, row.label, side), area.x + side, middle);
  });
  axis(ctx, ink, unit, zero, area.y, zero, area.y + area.height);
};

const drawLine: Paint = (ctx, layer, area, progress, unit, family) => {
  const { rows, ink, color } = layer; const slot = area.width / rows.length; const { low, high } = chartRange(layer);
  const names = namesBelow(ctx, rows, area, unit, family);
  const top = area.y + unit * 1.6; const bottom = area.y + area.height - names.size * 1.7; const scale = Math.max(1, bottom - unit * 1.2 - top) / (high - low);
  const points = rows.map((r, i) => ({ x: area.x + slot * (i + 0.5), y: top + (high - r.value) * scale }));
  axis(ctx, ink, unit, area.x, bottom, area.x + area.width, bottom);
  // Draws on from the left, and stops part-way between two points.
  const reach = progress * (points.length - 1); const whole = Math.floor(reach); const a = points[whole]!; const b = points[whole + 1];
  const end = b ? { x: a.x + (b.x - a.x) * (reach - whole), y: a.y + (b.y - a.y) * (reach - whole) } : a;
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, unit * 0.22);
  ctx.beginPath(); ctx.moveTo(points[0]!.x, points[0]!.y); for (const p of points.slice(1, whole + 1)) ctx.lineTo(p.x, p.y); ctx.lineTo(end.x, end.y); ctx.stroke();
  const values = rows.map((r) => r.value); const marked = new Set([0, rows.length - 1, values.indexOf(Math.max(...values)), values.indexOf(Math.min(...values))]);
  const taken: Array<{ from: number; to: number; y: number }> = [];
  // The last number is the one people look for, so it gets its place first.
  for (const i of [...marked].sort((p, q) => q - p)) {
    if (i > reach + 1e-6) continue;
    const { x, y } = points[i]!; const text = chartNumber(layer, values[i]!);
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, Math.max(3, unit * 0.32), 0, Math.PI * 2); ctx.fill();
    ctx.font = font(600, unit, family); const half = ctx.measureText(text).width / 2;
    const centre = clamp(x, area.x + half, Math.max(area.x + half, area.x + area.width - half));
    // Away from the line: under a point whose neighbours are higher, above any other.
    const near = [points[i - 1], points[i + 1]].filter((p) => p !== undefined); const under = near.length > 0 && near.every((p) => p.y < y);
    const place = { from: centre - half - unit * 0.3, to: centre + half, y: y + unit * (under ? 1.05 : -1.05) };
    if (taken.some((t) => place.from < t.to && place.to > t.from && Math.abs(place.y - t.y) < unit * 1.1)) continue;
    taken.push(place);
    ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.fillText(text, centre, place.y);
  }
  ctx.fillStyle = ink; names.draw();
};

const drawDonut: Paint = (ctx, layer, area, progress, unit, family) => {
  const { rows, ink } = layer; const total = rows.reduce((sum, r) => sum + r.value, 0);
  const beside = area.width >= area.height; const row = Math.min(unit * 1.7, (beside ? area.height : area.height * 0.45) / rows.length);
  const size = beside ? Math.min(area.height, area.width * 0.48) : Math.min(area.width, area.height - row * rows.length - unit);
  if (size <= 0) return;
  const radius = size / 2; const x = beside ? area.x + radius : area.x + area.width / 2; const y = beside ? area.y + area.height / 2 : area.y + radius;
  const thick = radius * 0.42; const gap = rows.filter((r) => r.value > 0).length > 1 ? Math.max(2, unit * 0.14) / (radius - thick / 2) : 0;
  ctx.lineCap = 'butt'; ctx.lineWidth = thick;
  let from = 0;
  rows.forEach((r, i) => {
    const to = from + r.value / total; const last = Math.min(to, progress);
    if (last > from) {
      const turn = (part: number) => part * Math.PI * 2 - Math.PI / 2; const start = turn(from) + gap / 2;
      // A very small part stays visible as a thin line.
      ctx.strokeStyle = SLICE_COLORS[i]!; ctx.beginPath(); ctx.arc(x, y, radius - thick / 2, start, Math.max(start + 0.01, turn(last) - gap / 2)); ctx.stroke();
    }
    from = to;
  });
  const left = beside ? area.x + size + unit * 1.6 : area.x; const top = beside ? y - (row * rows.length) / 2 : area.y + size + unit; const right = area.x + area.width; const letters = Math.min(unit, row * 0.72);
  rows.forEach((r, i) => {
    const middle = top + row * (i + 0.5); const text = chartNumber(layer, r.value);
    ctx.fillStyle = SLICE_COLORS[i]!; ctx.beginPath(); ctx.arc(left + letters * 0.4, middle, letters * 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = ink; ctx.font = font(600, letters, family); ctx.textAlign = 'right'; ctx.fillText(text, right, middle);
    const room = right - left - ctx.measureText(text).width - letters * 2; ctx.font = font(400, letters, family); ctx.textAlign = 'left'; ctx.fillText(shorten(ctx, r.label, room), left + letters * 1.3, middle);
  });
};

function axis(ctx: Ctx, ink: string, unit: number, x1: number, y1: number, x2: number, y2: number): void {
  ctx.save(); ctx.globalAlpha *= 0.35; ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1, unit * 0.06);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore();
}
