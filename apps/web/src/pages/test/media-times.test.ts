import { expect, test } from 'vitest';
import { addWebmDuration, readWebmElement } from '@openheygen/studio-core';
import { mediaTimes, trimTimes } from '../../modules/common/media-times.ts';
import { speechSamples } from '../common/transcribe.ts';

const element = (id:number[], data:number[]) => [...id,0x80|data.length,...data];
const number = (id:number,n:number) => element([id],[n]);
const header = element([0x1a,0x45,0xdf,0xa3],[]);
const segment = [0x18,0x53,0x80,0x67];
const cluster = [0x1f,0x43,0xb6,0x75];
const info = [0x15,0x49,0xa9,0x66];

test('fixed WebM duration keeps the complete index and encoded packet offsets', async()=>{
  const timing = element(info,[...element([0x2a,0xd7,0xb1],[0x0f,0x42,0x40]), ...element([0x44,0x89],Array(8).fill(0))]);
  const body = element(cluster,[...number(0xe7,100),...element([0xa3],[0x81,0,3,0x80,0x44,0x89])]);
  const bytes = new Uint8Array([...header,...element(segment,[...timing,...body])]);
  const file = new Blob([bytes],{type:'video/webm'});
  expect(await addWebmDuration(file,1.2)).toBe(file);
  const updated = await addWebmDuration(file,1.2,true);
  expect(updated.size).toBe(file.size);
  const output = new Uint8Array(await updated.arrayBuffer());
  const cursor = output.length-body.length-8;
  expect(new DataView(output.buffer).getFloat64(cursor)).toBe(1200);
  expect(output.slice(cursor+8)).toEqual(bytes.slice(cursor+8));
  expect(output.slice(0,cursor)).toEqual(bytes.slice(0,cursor));
  expect(readWebmElement(new Uint8Array([0xd7,1,255]),0)).toBeNull();
});

test('WebM block timestamps include negative relative time and a delayed audio track', async()=>{
  const track=(n:number)=>element([0xae],[...number(0xd7,n),...number(0x83,n)]);
  const block=(track:number,t:number)=>element([0xa3],[0x80+track,t>>8&255,t&255,0x80,0]);
  const data=[...header,...segment,0xff,...element([0x16,0x54,0xae,0x6b],[...track(1),...track(2)]),
    ...element(cluster,[...number(0xe7,70),...block(1,-70),...block(1,-30),...block(2,10),...block(1,45)])];
  const times=await mediaTimes(new Uint8Array(data).buffer);
  expect(times.hasAudio).toBe(true);
  expect(times.audioStart).toBeCloseTo(.08);
  expect(times.frames.map(t=>Math.round(t*1000))).toEqual([0,40,115]);
  const audio={numberOfChannels:2,sampleRate:100,length:2,getChannelData:(c:number)=>new Float32Array([.2+c*.2,.6])} as AudioBuffer;
  const mono=speechSamples(audio,.12,times.audioStart);
  expect(mono.slice(0,8)).toEqual(new Float32Array(8));
  expect(mono[8]).toBeCloseTo(.3);
  expect(mono[9]).toBeCloseTo(.6);
  expect(mono[10]).toBe(0);
});

test('a long browser recording keeps every frame time, although its clusters have no size', async()=>{
  const track=(n:number)=>element([0xae],[...number(0xd7,n),...number(0x83,n)]);
  const block=(track:number,t:number)=>element([0xa3],[0x80+track,t>>8&255,t&255,0x80,0]);
  const open=[0x01,0xff,0xff,0xff,0xff,0xff,0xff,0xff];
  const seconds=Array.from({length:40},(_,i)=>i);
  // MediaRecorder starts a new cluster every few seconds and never goes back to write its length.
  const clusters=seconds.flatMap(s=>[...cluster,...open,...element([0xe7],[s*1000>>8,s*1000&255]),
    ...block(1,0),...block(2,20),...block(1,500)]);
  const cues=element([0x1c,0x53,0xbb,0x6b],[]);
  const data=[...header,...segment,...open,...element([0x16,0x54,0xae,0x6b],[...track(1),...track(2)]),...clusters,...cues];
  const times=await mediaTimes(new Uint8Array(data).buffer);
  expect(times.hasAudio).toBe(true);
  expect(times.audioStart).toBeCloseTo(.02);
  expect(times.frames.map(t=>Math.round(t*1000))).toEqual(seconds.flatMap(s=>[s*1000,s*1000+500]));
});

test('variable source timing keeps its first partial frame and removes duplicates after trim',()=>{
  const result=trimTimes([0,.042,.092,.16,.16,.4,.7],.07,.4,2);
  expect(result).toHaveLength(3);
  expect(result?.[0]).toBe(0);
  expect(result?.[1]).toBeCloseTo(.044);
  expect(result?.[2]).toBeCloseTo(.18);
  expect(trimTimes([],0,2,1)).toBeUndefined();
});
