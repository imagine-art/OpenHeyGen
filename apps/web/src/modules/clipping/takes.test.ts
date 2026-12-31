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
test.each([
  ['a class on the tag','<v.loud.first Ali Khan>Hello','Ali Khan'],
  ['an apostrophe',"<v Pat O'Brien>Hello</v>","Pat O'Brien"],
  ['other marks','<v Q&amp;A: Host (London)>Hello','Q&A: Host (London)'],
  ['a dash before the tag','- <v Ann>Hello','Ann'],
  ['vowel signs','<v प्रिया>Hello','प्रिया'],
  ['a prefix with vowel signs','प्रिया: Hello','प्रिया'],
])('a speaker name is kept out of the caption: %s',(_name,line,speaker)=>{
  expect(importWords('WEBVTT\n\n00:00.000 --> 00:01.000\n'+line,1)).toEqual([{start:0,end:1,text:'Hello',speaker}]);
});
test('words before a colon stay in the caption, and a second voice in a cue is shown',()=>{
  const read=(line:string)=>importWords('1\n00:00:00,000 --> 00:00:01,000\n'+line,1)[0];
  expect(read("That's the plan: go")).toEqual({start:0,end:1,text:"That's the plan: go"});
  expect(read('<v Ann>Hi <v Bob>Hey')).toEqual({start:0,end:1,text:'Hi Bob: Hey',speaker:'Ann'});
  expect(read('(music) <v Bob>Hey')).toEqual({start:0,end:1,text:'(music) Bob: Hey'});
});
test('cut and restore a whole timed word without mutating the source or moving the next clip',()=>{
  const removed = new Set([1]);
  expect(shotTimeline({...shot,removed},2).length).toBe(36000);
  expect(phrases(words,removed).map(row=>row.text)).toEqual(['Here!','please.']);
  expect(shotTimeline(shot,2).length).toBe(72000);
  expect(()=>shotTimeline({...shot,removed:new Set([0,1,2])},2)).toThrow();
  expect(timedWords([{text:'Here',timestamp:[.1,null]},{text:'now',timestamp:[.3,.8]}],1)[0]?.end).toBe(.3);
});
