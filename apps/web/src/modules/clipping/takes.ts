import { captions, type Cue } from './segments.ts';
import { keepRanges, RATE } from '../../pages/cleanup/speech.ts';
import { toCues, type SpeechPart } from '../../pages/common/transcribe.ts';

export type Word = Cue & { speaker?: string };
export type ClipPreview = {
  position:number; volume:number; muted:boolean; rate:number;
  wordsScroll?:number; transcriptScroll?:number;
};
export type Shot = {
  start:number; end:number; width:number; height:number; style:number; mp4?:boolean;
  words:Word[]; removed:Set<number>; positions:Map<string,number>; focus:number;
};

/** Accept named WebVTT voices and SRT speaker prefixes. Keep original timings for restoration. */
export function importWords(text:string, total:number): Word[] {
  // A tag can hold any name, but in a prefix "That's it: go" is not a speaker. Subtitles never contain \0, so it marks tags.
  const words = captions(text.replace(/<v(?:\.[^\s<>]+)?\s+([^\s<>][^<>]*)>/gi,'\0$1\0: ')).map(cue=>{
    const [,tag,prefix,said] = /^(?:[ ._-]*\0(.+?)\0|([\p{L}\p{M}\p{N} ._-]{1,40})):\s+(.+)/u.exec(cue.text) ?? [];
    const speaker = (tag ?? prefix)?.trim();
    return {...cue, ...(speaker && {speaker}), text:(said ?? cue.text).replaceAll('\0','')};
  }).sort((a,b)=>a.start-b.start);
  if (words.length < (text.match(/-->/g)?.length ?? 0))
    throw Error('Some subtitle times are unreadable. Check the file and add it again.');
  if (!words.length || words.length>20000 || words.some(c=>!c.text || c.end>total+.05 || c.start>=total))
    throw Error('Choose word or sentence subtitles timed to this recording.');
  return words;
}

export function timedWords(parts:SpeechPart[],total:number): Word[] {
  const words = parts.flatMap((p,i) => {
    const [from,to] = p.timestamp;
    const start = from ?? parts[i-1]?.timestamp[1];
    if (start == null) return [];
    return toCues([{text:p.text, timestamp:[start,to ?? parts[i+1]?.timestamp[0] ?? null]}], total);
  }).sort((a,b)=>a.start-b.start);
  if (!words.length) throw Error('No spoken words found. Try importing timed subtitles.');
  return words;
}

/** Join adjacent words of one speaker for ranking and legible captions. */
export function phrases(words: Word[], removed: Set<number>) {
  const rows:Word[]=[];
  for (const [i,word] of words.entries()) {
    if (removed.has(i)) continue;
    const last = rows.at(-1);
    if (!last || last.speaker !== word.speaker || word.start-last.end>.6 || word.end-last.start>5 ||
        /[.!?。？！]$/u.test(last.text) || last.text.length+word.text.length>56) rows.push({...word});
    else {
      last.end = Math.max(last.end,word.end);
      last.text += (/^[,;.!?]/.test(word.text) ? '' : ' ') + word.text;
    }
  }
  return rows;
}

type Range = Pick<Shot,'start'|'end'|'words'|'removed'>;

/** Group only the words kept in the selected range. A phrase can straddle either trim point. */
export function shotCaptions({start,end,words,removed}:Range) {
  const kept = words.filter((word,i)=>!removed.has(i) && word.end>start && word.start<end);
  return phrases(kept,new Set()).map(cue=>({...cue,start:Math.max(cue.start,start),end:Math.min(cue.end,end)}));
}

export function shotTimeline({start,end,words,removed}:Range, total:number) {
  if (!(start>=0 && end>start && end<=total+.001)) throw Error('Choose an interval inside this video.');
  const cuts = words.flatMap((word,i) => removed.has(i) && word.start<end && word.end>start ?
    [{label:word.text,start:Math.max(0,word.start-start),end:Math.min(end,word.end)-start}] : []);
  return keepRanges(cuts,Math.round((end-start)*RATE));
}

export function focusAt(shot:Pick<Shot,'words'|'removed'|'positions'|'focus'>,time:number) {
  const speaker = shot.words.findLast((word,i)=>word.start<=time && !shot.removed.has(i))?.speaker;
  return (speaker ? shot.positions.get(speaker) : undefined) ?? shot.focus;
}

export const initialClips = {
  length:'Auto (0–3 min)', shape:'9:16 Vertical', style:'None', notes:'', speaker:'',
  start:0, end:0, words:[] as Word[], removed:new Set<number>(),
  focus:50, mp4:false, positions:new Map<string,number>(), queue:[] as Shot[],
};
