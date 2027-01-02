import { expect, test } from 'vitest';
import { frame, issue, limit, minimum, renderClips } from './clip.ts';
import { captions, highlights } from './segments.ts';
import { initialClips, type Shot } from './takes.ts';

const media = {name:'Test.webm',blob:new Blob(),width:960,height:540,video:true,seconds:121};
const doc = {media,shape:'9:16 Vertical', crop:80};
const shot:Shot = {
  ...initialClips, width:720,height:1280,end:1,style:1,focus:80,
  words:[{start:0,end:1,text:'Opening'},{start:60,end:61,text:'The right ingredients'}],
};

test('the crop slider only moves the cropped axis', () => {
  expect(frame(doc)).toMatchObject({width:720,height:1280,position:{x:.8,y:.5},axis:'horizontal'});
  expect(frame({...doc,shape:'16:9 Wide'})).toMatchObject({width:1280,height:720,axis:null,position:{x:.5,y:.5}});
  expect(frame({...doc,shape:'1:1 Square',media:{...media,width:540,height:960}}))
    .toMatchObject({width:720,height:720,position:{x:.5,y:.8},axis:'vertical'});
});

test('a keyword prioritises the matching caption and the selected length sets clip boundaries', () => {
  expect(highlights(shot.words,'ingredients',121,limit('15 seconds'),minimum('15 seconds'))).toEqual([
    {start:59,end:74,text:'The right ingredients'}, {start:0,end:15,text:'Opening'},
  ]);
  expect(highlights(shot.words,'ingredients',121,limit('30s – 60s'),minimum('30s – 60s'))[0])
    .toEqual({start:60,end:90,text:'The right ingredients'});
});

test('validate every range before starting a batch, including caption coverage', async () => {
  const silent = {...shot,start:2,end:3};
  expect(issue(media,shot)).toBe('');
  expect(issue(media,{...silent,style:0})).toBe('');
  expect(issue(media,{...shot,removed:new Set([0])})).toMatch(/no subtitles/);
  await expect(renderClips(media,[shot,silent],new AbortController().signal,()=>{})).rejects.toThrow(/no subtitles/);
  await expect(renderClips(media,[shot,{...shot,start:1,end:122}],new AbortController().signal,()=>{})).rejects.toThrow(/later end/);
  await expect(renderClips(media,[shot],AbortSignal.abort(),()=>{})).rejects.toMatchObject({name:'AbortError'});
});

test('timed subtitles are read as words, without their codes', () => {
  const vtt = [
    'WEBVTT', '',
    '00:00:01.000 --> 00:00:03.000 line:10%', '&rlm;مرحبا بكم&nbsp;جميعا', '',
    '00:00:03.000 --> 00:00:05.000', 'It&#39;s &quot;fine&quot;, Tom &amp; Jerry caf&#xe9; &unknown;', '',
    '00:00:05.000 --> 00:00:07.000', '<v Amina><i>Hello</i> <00:00:05.500><c.loud>there</c></v>', '',
  ].join('\n');
  expect(captions(vtt).map((cue) => cue.text)).toEqual(['مرحبا بكم جميعا', 'It\'s "fine", Tom & Jerry café &unknown;', 'Hello there']);
  const srt = '1\n00:00:01,000 --> 00:00:03,000\n{\\an8}<font color="#fff">Up here</font>\n\n2\n00:00:03,000 --> 00:00:05,000\nif a < b and b > c\n\n3\n00:00:05,000 --> 00:00:06,000\nType &lt;b&gt; for bold';
  expect(captions(srt)).toEqual([
    { start: 1, end: 3, text: 'Up here' }, { start: 3, end: 5, text: 'if a < b and b > c' }, { start: 5, end: 6, text: 'Type <b> for bold' },
  ]);
});
