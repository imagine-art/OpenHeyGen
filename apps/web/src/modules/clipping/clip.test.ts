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

test('a two line caption gets a space only in scripts that use them', () => {
  const srt = (text: string) => captions(`1\r\n00:00:01,000 --> 00:00:03,000\r\n${text}\r\n`).map((cue) => cue.text);
  expect(srt('今天天气很好\r\n我们去公园')).toEqual(['今天天气很好我们去公园']);
  expect(srt('<i>こんにちは、</i>\r\n<i>皆さん</i>')).toEqual(['こんにちは、皆さん']);
  expect(srt('Hello\r\nthere &amp;\r\nwelcome')).toEqual(['Hello there & welcome']);
});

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
