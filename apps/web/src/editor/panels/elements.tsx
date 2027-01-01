import { LayerTiming } from '../layer-timing.tsx';
import type { CSSProperties, ReactNode } from 'react';
import { FRAME_SIZE, type SceneElement, type ShapeElement, type TextElement } from '@openheygen/contracts';
import { useCollection } from '../../services.tsx';
import { useState } from 'react';
import { Section } from '../controls.tsx';
import { pictureBox, useEditor } from '../context.tsx';
import { ChartEditor, ChartTiles } from './chart.tsx';

type Preset = Omit<TextElement, 'id' | 'type' | 'from' | 'to' | 'color'>;
const base = { from: 0, to: 1 } as const; const id = () => crypto.randomUUID();

export default function ElementsPanel() {
  const [expanded, setExpanded] = useState(false);
  const { state, scene, project, brandColors, element, player, timeline, sceneIndex } = useEditor(); const kits = useCollection('brandKits'); const kit = project.brandSnapshot ?? kits?.find((k) => k.id === project.brandKitId); const logo = useCollection('assets')?.find((a) => a.id === kit?.logoAssetId);
  const { width, height } = FRAME_SIZE[project.aspect]; const unit = Math.min(width, height) / 720; const px = (v: number) => Math.round(v * unit);
  const accent = brandColors[0] ?? '#00c4ff';
  const add = (...elements: SceneElement[]) => {
    if (elements.length < 2) { state.addElements(scene.id, elements); return; }
    const start = timeline.sceneStarts[sceneIndex] ?? 0;
    const length = (timeline.sceneStarts[sceneIndex + 1] ?? timeline.duration) - start;
    player.seek(Math.min(0.45, length / 2));
    state.addElements(scene.id, elements.map((item) => ({
      ...item, enter: item.type === 'text' ? 'rise' : 'fade', exit: 'fade', transitionMs: 350,
    })));
  };
  const text = (p: Preset): TextElement => ({ ...base, ...p, id: id(), type: 'text', color: '#191919' });
  const shape = (kind: ShapeElement['shape'], name: string, w: number, h: number): ShapeElement => ({ ...base, id: id(), type: 'shape', name, shape: kind, color: accent, x: 0.5 - w / 2, y: 0.5 - h / 2, w, h });
  // Sizes in frame pixels, so a circle is round and a line equally thick in every video shape.
  const w = (pixels: number) => px(pixels) / width; const h = (pixels: number) => px(pixels) / height;
  const presets: Array<{ label: string; className: string; make: () => TextElement }> = [
    { label: 'Title', className: 'ed-as-title', make: () => text({ name: 'Title', text: 'Your title', size: px(72), weight: 800, align: 'center', x: 0.1, y: 0.1, w: 0.8, h: h(110) }) },
    { label: 'Text', className: '', make: () => text({ name: 'Text', text: 'Your text', size: px(30), weight: 400, align: 'left', x: 0.1, y: 0.42, w: 0.5, h: h(120), background: '#ffffff' }) },
  ];
  const nameCard = (back: string, stripe: string | null, ink: string) => {
    const left = 0.06; /* Clear of the captions */ const top = 0.6; const wide = Math.min(0.6, w(440));
    const words = (p: Preset): TextElement => ({ ...text(p), color: ink });
    add({ ...base, id: id(), type: 'shape', shape: 'rect', name: 'Name card', color: back, x: left, y: top, w: wide, h: h(112) },
      ...(stripe ? [{ ...base, id: id(), type: 'shape', shape: 'rect', name: 'Name card stripe', color: stripe, x: left, y: top, w: w(8), h: h(112) } as const] : []),
      words({ name: 'Role', text: 'Role or company', size: px(24), weight: 400, align: 'left', x: left + w(28), y: top + h(64), w: wide - w(44), h: h(34) }),
      words({ name: 'Name', text: 'Full name', size: px(38), weight: 800, align: 'left', x: left + w(28), y: top + h(14), w: wide - w(44), h: h(50) }));
  };
  const box = (name: string, color: string, x: number, y: number, wide: number, high: number): ShapeElement => ({ ...base, id: id(), type: 'shape', shape: 'rect', name, color, x, y, w: wide, h: high });
  const light = (p: Preset): TextElement => ({ ...text(p), color: '#ffffff' });
  const headline = () => { const x = 0.06; const first = Math.min(0.86, w(620)); const second = Math.min(0.7, w(480));
    add(box('Headline bar', '#191919', x, 0.34, first, h(92)), box('Headline bar 2', '#191919', x, 0.34 + h(92), second, h(92)),
      light({ name: 'Second line', text: 'Second line', size: px(52), weight: 800, align: 'left', x: x + w(26), y: 0.34 + h(106), w: second - w(40), h: h(66) }),
      light({ name: 'First line', text: 'Your headline', size: px(52), weight: 800, align: 'left', x: x + w(26), y: 0.34 + h(14), w: first - w(40), h: h(66) })); };
  const caption = () => { const wide = Math.min(0.8, w(640)); const x = 0.5 - wide / 2;
    add(box('Caption bar', '#191919', x, 0.66, wide, h(64)), light({ name: 'Caption', text: 'One line that says it all', size: px(32), weight: 600, align: 'center', x: x + w(16), y: 0.66 + h(11), w: wide - w(32), h: h(44) })); };
  const quote = () => { const wide = Math.min(0.84, w(760)); const x = 0.5 - wide / 2; const y = 0.5 - h(130);
    add(box('Quote card', '#191919', x, y, wide, h(260)), box('Quote mark', accent, 0.5 - w(24), y - h(4), w(48), h(8)),
      light({ name: 'Said by', text: 'Full name', size: px(24), weight: 400, align: 'center', x: x + w(40), y: y + h(196), w: wide - w(80), h: h(34) }),
      light({ name: 'Quote', text: 'Words that are worth repeating.', size: px(40), weight: 600, align: 'center', x: x + w(40), y: y + h(46), w: wide - w(80), h: h(130) })); };
  const cover = (name: string, words: string) => add(box(`${name} background`, '#191919', 0, 0, 1, 1), box(`${name} bar`, accent, 0.5 - w(60), 0.62, w(120), h(8)),
    light({ name: `${name} title`, text: words, size: px(76), weight: 800, align: 'center', x: 0.08, y: 0.42, w: 0.84, h: h(110) }));
  const cards: Array<[label: string, picture: string, make: () => void]> = [['Name Card', 'name', () => nameCard('#ffffff', accent, '#191919')], ['Headline', 'headline', headline], ['Caption', 'caption', caption], ['Quote', 'quote', quote], ['Intro', 'intro', () => cover('Intro', 'Your opening')], ['Outro', 'outro', () => cover('Outro', 'Thank you')], ['Dark Name Card', 'dark', () => nameCard('#191919', null, '#ffffff')]];
  const pictures: Record<string, ReactNode> = { name: <><b>Full name</b>Role</>, dark: <><b>Full name</b>Role</>, headline: <><b>Headline</b><b>Second</b></>, caption: 'One line of words', quote: 'Words that are worth repeating.', intro: <b>Opening</b>, outro: <b /> };
  // Width and height in frame pixels. A line has round ends, so a thick one is a pill.
  const shapes: Array<[name: string, kind: ShapeElement['shape'], wide: number, high: number]> = [['Rectangle', 'rect', 320, 180], ['Square', 'rect', 200, 200], ['Tall Rectangle', 'rect', 160, 280], ['Circle', 'circle', 200, 200], ['Oval', 'circle', 320, 180], ['Pill', 'line', 320, 110], ['Line', 'line', 360, 6], ['Upright Line', 'line', 6, 360], ['Bar', 'rect', 480, 40]];
  return <>
    {element?.type === 'chart' ? <ChartEditor key={element.id} layer={element} /> : null}
    {element && <LayerTiming layer={element} />}
    <Section title="Text"><div className="ed-grid2 ed-texts">{presets.map((p) => <button key={p.label} type="button" className={p.className} title="Double-click text on the canvas to edit it" onClick={() => add(p.make())}>{p.label}</button>)}</div></Section>
    <section className="ed-section"><div className="ed-section-head"><h3>Motion Elements</h3><button type="button" className="ed-showall" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Show less' : 'Show all'}</button></div>
      <div className="ed-grid2 ed-motion">{cards.slice(0, expanded ? cards.length : 4).map(([label, picture, make]) => <button key={label} type="button" className="ed-shape ed-card-tile" title="Add animated layers" onClick={make}><span className={`ed-mo ed-mo-${picture}`} style={{ '--mark': accent } as CSSProperties} aria-hidden="true">{pictures[picture]}</span><em>{label}</em></button>)}</div></section>
    <ChartTiles />
    <Section title="Shapes"><div className="ed-grid3">{shapes.map(([label, kind, wide, high]) => { const k = 46 / Math.max(wide, high); return <button key={label} type="button" className="ed-shape" aria-label={label} title={label} onClick={() => add(shape(kind, label, w(wide), h(high)))}><i style={{ width: Math.max(1.5, wide * k), height: Math.max(1.5, high * k), borderRadius: kind === 'circle' ? '50%' : kind === 'line' ? 99 : 1 }} aria-hidden="true" /></button>; })}</div></Section>
    {kit ? <Section title="Logo">{logo ? <button type="button" className="ed-tilebtn" onClick={() => add({ ...base, id: id(), type: 'image', name: 'Logo', assetId: logo.id, ...pictureBox(project, logo, 0.14), x: 0.82, y: 0.05 })}>Add the {kit.name} logo</button> : <p className="small muted">{kit.name} has no logo. <a href="#/brand">Add one in Brand kit</a>.</p>}</Section> : null}
  </>;
}
