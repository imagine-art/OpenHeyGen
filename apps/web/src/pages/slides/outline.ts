import MiniSearch from 'minisearch';
import type { VoiceChoice } from '@openheygen/contracts';
import { truncate } from '@openheygen/studio-core';
import { readDocument } from '../common/draft-text.ts';
import { titleFrom } from '../common/script-text.ts';
import { maximum, type Slide } from './read.ts';
import { slideText, splitSentences } from './sentences.ts';

export type Card = Omit<Slide, 'text'> & {
  heading: string; body: string; excluded?: boolean; sourceIndex?: number; notes?: string;
  editable?: Pick<Slide, 'picture' | 'omissions'>;
};
export type PresentationSettings = {
  /** Older reviews inherit the presenter's voice. An explicit null means no voice. */
  voice?: VoiceChoice | null;
  presenterLeft?: boolean;
  captionStyle?: string;
};
export type Deck = PresentationSettings & { title: string; slides: Card[]; sourceCount?: number; theme?: Slide['theme']; brandKitId?: string; avatarId?: string; font?: string };
const blocks = (text: string) => text.trim().replace(/\r\n?/g, '\n').split(/\n\s*\n/).filter(Boolean);

export function deck(slides: Card[], title?: string): Deck {
  if (!slides.length || slides.length > maximum) throw Error('Keep the presentation between 1 and 80 slides.');
  return { title: title?.trim() || titleFrom(slides[0]!.heading), slides };
}
export function uploaded(slides: Slide[], fileName: string): Deck {
  const result = deck(slides.map(importSlide),fileName.replace(/\.[^.]+$/,''));
  for (const card of result.slides) card.notes = card.script;
  if (!/\.pptx$/i.test(fileName)) return result;
  result.theme = slides[0]?.theme;
  result.sourceCount = slides.length;
  result.slides.forEach((card,i) => { card.sourceIndex = i; });
  return result;
}
/** Match on original indices, including when a slide has been reordered or duplicated. */
export function withArtwork(deck: Deck, pages: Slide[]): Deck {
  if (pages.length !== deck.sourceCount || pages.some(p=>!p.page || !p.picture)) {
    throw Error('Choose a PDF of the same presentation with all '+deck.sourceCount+' pages in original order.');
  }
  return {...deck,slides:deck.slides.map(card=>card.sourceIndex===undefined?card:{
    ...card,page:true,picture:pages[card.sourceIndex]!.picture,omissions:undefined,
    editable: card.editable ?? {picture: card.page ? undefined : card.picture, omissions: card.omissions},
  })};
}
export function importSlide({text, hidden, ...source}: Slide): Card {
  const [first = '', ...lines] = text.trim().split(/\r?\n/);
  const heading = truncate(first,100);
  return {...source, heading, body:[first.slice(heading.length),...lines].filter(Boolean).join('\n'), ...(hidden && {excluded:true})};
}
export function studioSlide({heading, body, editable, notes, sourceIndex, excluded, ...source}: Card): Slide {
  return {...source, text: source.page ? '' : [heading.trim(), body.trim()].filter(Boolean).join('\n')};
}
export const selectedSlides = (cards: Card[]) => cards.filter(card => !card.excluded).map(studioSlide);
export function manualSlides(input: string) {
  return deck(blocks(input).map(text => importSlide({text, script:text.split('\n').slice(1).join(' ').trim() || text})));
}
export function writtenSlides(scenes: string[]) {
  return deck(scenes.map(text => {
    const [heading = '', line, ...rest] = text.trim().split(/\r?\n/).map(t=>t.trim()).filter(Boolean);
    if (!line) {
      // Some writers return one paragraph per slide, without a heading of its own.
      const slide = slideText(heading);
      return slide ? { heading:slide.title, body:slide.points.join('\n'), script:heading }
        : { heading:titleFrom(heading), body:heading, script:heading };
    }
    return importSlide({text:heading+'\n'+line, script:rest.join('\n') || line});
  }));
}
export async function readNotes(file: File) {
  if (file.size > 1024 ** 2) throw Error('Choose notes up to 1 MB.');
  if (!/\.(txt|md|markdown)$/i.test(file.name)) return readDocument(file);
  const text = (await file.text()).replace(/^\uFEFF/, '').trim();
  if (!text) throw Error('The notes file is empty.');
  return text;
}

// Rank complete sentences against the heading and the terms repeated within this section.
export type Extractor = (lines: string[], heading: string) => string;
export const summarize: Extractor = (lines, heading) => {
  if (lines.length < 2) return lines[0] ?? '';
  const tokenize = (s:string) => s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  const counts = new Map<string,number>();
  const index = new MiniSearch({fields:['text'],tokenize});
  for (const [id,text] of lines.entries()) {
    index.add({id,text});
    for (const key of new Set(tokenize(text))) counts.set(key,(counts.get(key) ?? 0)+1);
  }
  const keys = [...counts].filter(([,n])=>n>1).sort((a,b)=>b[1]-a[1]).slice(0,8).map(([key])=>key);
  const query = [heading,...keys].join(' ');
  const ranked = index.search(query).map(hit=>hit.id as number);
  const picked = new Set<number>();
  let size = 0;
  for (const id of [...ranked, ...lines.keys()]) {
    const line = lines[id]!;
    if (size + line.length > 190 || picked.has(id)) continue;
    picked.add(id);
    size += line.length+1;
    if (picked.size >= Math.min(2,Math.ceil(lines.length / 3))) break;
  }
  return picked.size ? [...picked].sort((a,b)=>a-b).map(i=>lines[i]!).join(' ') : lines[0]!;
};

/** Extract verbatim material only. A short prompt needs a configured writer. */
export function extractNotes(text: string, extract: Extractor = summarize) {
  if (text.length > 100000) throw Error('Split the notes into sections under 100,000 characters.');
  const paragraphs = blocks(text.replace(/^(?=#{1,6}\s)/gm,'\n\n'));
  const cards: Card[] = [];
  let heading = '', n = 0;
  for (const paragraph of paragraphs) {
    const lines = paragraph.split('\n').map(line=>line.replace(/^\s*[-*+]\s+/, '').trim()).filter(Boolean);
    const first = lines[0] ?? '';
    if (/^#{1,6}\s/.test(first) || (lines.length > 1 && first.length < 70 && !/[.!?。！？]$/.test(first) && !/^[-*+]\s/.test(paragraph))) {
      heading = lines.shift()!.replace(/^#{1,6}\s+/, '');
    }
    const parts = lines.flatMap(splitSentences);
    n += parts.length;
    for (let i=0; i<parts.length; i+=5) {
      const group = parts.slice(i,i+5);
      const title = heading || titleFrom(group[0]!);
      cards.push({heading:truncate(title,100), body:extract(group, heading), script:group.join(' ')});
      if (cards.length > maximum) throw Error('Split the notes into at most 80 slides.');
      heading = '';
    }
  }
  if (n < 2 || text.trim().length < 30) throw Error('Add at least two sentences of notes. To start from a topic, use the script writer.');
  return deck(cards);
}
