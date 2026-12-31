import { expect, test } from 'vitest';
import { extractNotes, importSlide, manualSlides, studioSlide, writtenSlides } from '../slides/outline.ts';
import { splitSentences } from '../slides/sentences.ts';

test('notes use verbatim key sentences and preserve narration',()=>{
  const notes='The lecture began. Corals support reef ecosystems. We took a break.';
  const card=extractNotes('# Corals\n'+notes).slides[0]!;
  expect(card).toEqual({heading:'Corals',body:'Corals support reef ecosystems.',script:notes});
});
test('a topic is never turned into invented content or a single generated slide',()=>{
  expect(()=>extractNotes('A presentation about ocean conservation')).toThrow(/two sentences/);
  expect(()=>manualSlides(Array(81).fill('Heading').join('\n\n'))).toThrow(/80/);
});
test('a one-line response preserves the entire narration when deriving a heading',()=>{
  const text='Full narration goes to the speaker without losing a single word.';
  const slide=writtenSlides([text]).slides[0]!;
  expect(slide.script).toBe(text);
  expect(slide.body).toBe(text);
});
test('a paragraph without a heading becomes a title and up to four points, and is spoken in full',()=>{
  const slide=(text:string)=>{const {heading,body,script}=writtenSlides([text]).slides[0]!;expect(script).toBe(text);return [heading,...body.split('\n')];};
  expect(slide('Boil the water. Use fresh water. Wait for the bubbles.')).toEqual(['Boil the water','Use fresh water.','Wait for the bubbles.']);
  expect(slide('Title. One. Two. Three. Four. Five. Six.')).toEqual(['Title','One.','Two.','Three.','Four.']);
  expect(slide('朝の準備。お湯を沸かします。茶葉を入れます。')).toEqual(['朝の準備','お湯を沸かします。','茶葉を入れます。']);
  const long='A '+'very '.repeat(30)+'long opening. Then more.';
  expect(writtenSlides([long]).slides[0]!.body).toBe(long);
});
test('the full stop of a title, an initial, "e.g." or "No. 1" does not end a sentence, but the answer "No." does',()=>{
  expect(splitSentences('Meet Dr. Smith today. He knows tea.')).toEqual(['Meet Dr. Smith today.','He knows tea.']);
  expect(splitSentences('Books by J. K. Rowling. They sell well.')).toEqual(['Books by J. K. Rowling.','They sell well.']);
  expect(splitSentences('Tools help, e.g. Hammers. Use them.')).toEqual(['Tools help, e.g. Hammers.','Use them.']);
  expect(splitSentences('Meet the No. 1 Team. They win.')).toEqual(['Meet the No. 1 Team.','They win.']);
  expect(splitSentences('Is it safe? No. We must act.')).toEqual(['Is it safe?','No.','We must act.']);
  expect(extractNotes('Meet Dr. Smith today. He knows tea well.').slides[0]!.heading).toContain('Dr. Smith');
});
test('a first line that ends a sentence is narrated, not taken as a heading',()=>{
  for (const [first,second] of [
    ['The river is wide.','The boats are slow today.'],['今天天气很好。','我们一起去公园散步，然后回家吃饭，晚上再看一部电影。'],
    ['دریا بہت چوڑا ہے۔','کشتیاں آہستہ چلتی ہیں۔'],['هل النهر واسع؟','القوارب بطيئة اليوم.'],['नदी बहुत चौड़ी है।','नावें धीरे चलती हैं।'],
  ]) expect(extractNotes(first+'\n'+second).slides[0]!.script).toBe(first+' '+second);
  const card=extractNotes('دریا\nدریا بہت چوڑا ہے۔ کشتیاں آہستہ چلتی ہیں۔').slides[0]!;
  expect(card).toMatchObject({heading:'دریا',script:'دریا بہت چوڑا ہے۔ کشتیاں آہستہ چلتی ہیں۔'});
});
test('PDF review retains the rendered image and permits new narration',()=>{
  const picture=new Blob(['sample']);
  const card=importSlide({text:'',script:'a',picture,page:true});
  expect(studioSlide({...card,script:'b'})).toEqual({text:'',script:'b',page:true,picture});
});

test('PDF fallback preserves each source page through reordering and exclusion',async()=>{
  const {uploaded,withArtwork}=await import('../slides/outline.ts');
  const original=uploaded([{text:'First',script:'Speak first.'},{text:'Second',script:'Speak second.'}],'Slides.pptx');
  const moved={...original,slides:[original.slides[1]!,{...original.slides[0]!,excluded:true}]};
  const pictures=['first','second'].map(text=>({text:'',script:'',picture:new Blob([text]),page:true}));
  expect(()=>withArtwork(moved,pictures.slice(0,1))).toThrow(/all 2 pages/);
  const result=withArtwork(moved,pictures);
  expect(result.slides[0]?.picture).toBe(pictures[1]!.picture);
  expect(result.slides[0]?.script).toBe('Speak second.');
  expect(result.slides[1]?.excluded).toBe(true);
  expect(moved.slides[0]?.page).toBeUndefined();
});
