import { expect, test } from 'vitest';
import { highlights } from './segments.ts';
import { focusAt, importWords, phrases, shotTimeline, timedWords } from './takes.ts';

const words = importWords('WEBVTT\n\n00:00.000 --> 00:00.500\n<v Ada>Here!\n\n00:00.500 --> 00:01.250\nLee: Next wave\n\n00:01.250 --> 00:02.000\nLee: please.',2);
const shot = {words,start:.25,end:1.75,focus:50,positions:new Map([['Ada',10],['Lee',90]]),removed:new Set<number>(),width:720,height:1280,style:1};

test('voice tags move the crop on cue boundaries and phrase ranks respond to keywords',()=>{
  expect(focusAt(shot,.49)).toBe(10);
  expect(focusAt(shot,.5)).toBe(90);
  const rows=phrases(words,shot.removed);
  expect(rows.map(row=>row.text)).toEqual(['Here!','Next wave please.']);
  expect(highlights(rows,'',2,2)[0]?.start).toBe(0);
  expect(highlights(rows,'wave',2,2)[0]?.start).toBe(.5);
  expect(highlights(rows,'wave',45,45,30)[0]?.end).toBe(30.5);
});
test('cut and restore a whole timed word without mutating the source or moving the next clip',()=>{
  const removed = new Set([1]);
  expect(shotTimeline({...shot,removed},2).length).toBe(36000);
  expect(phrases(words,removed).map(row=>row.text)).toEqual(['Here!','please.']);
  expect(shotTimeline(shot,2).length).toBe(72000);
  expect(()=>shotTimeline({...shot,removed:new Set([0,1,2])},2)).toThrow();
  expect(timedWords([{text:'Here',timestamp:[.1,null]},{text:'now',timestamp:[.3,.8]}],1)[0]?.end).toBe(.3);
});
test.each(['ہے۔', 'ہے؟', 'है।', 'है॥'])('a clip caption ends after %s',(end)=>{
  const rows=phrases([{start:0,end:.5,text:end,speaker:''},{start:.5,end:1,text:'next',speaker:''}],new Set());
  expect(rows.map(row=>row.text)).toEqual([end,'next']);
});
