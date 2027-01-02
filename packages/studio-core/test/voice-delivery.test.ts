import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { generateScene, isTakeCurrent, openStore, scriptTrack, setPitchProcessor, voicePhrases } from '../src/index.ts';
import { fakeDecode, fakeFace, fakeVoice, seed } from './helpers.ts';

test('the last chunk before an inline pause alone receives silence', () => {
  const parts = voicePhrases('One two… Three…', .4, {maxChars:5, maxSeconds:Infinity});
  expect(parts).toEqual([{text:'One',after:0}, {text:'two',after:.4}, {text:'Three',after:.4}]);
  expect(voicePhrases('One… two', undefined, {maxChars:20,maxSeconds:Infinity})).toEqual([{text:'One… two',after:0}]);
  expect(() => voicePhrases('A… B', 9, {maxChars:20,maxSeconds:Infinity})).toThrow(/0.1/);
});

test('a closing mark after the pause stays with the words before it', () => {
  const limits = {maxChars:500, maxSeconds:Infinity};
  expect(voicePhrases('"Wait…" she said. Really…? Yes.', 1, limits)).toEqual([{text:'"Wait"',after:1}, {text:'she said. Really?',after:1}, {text:'Yes.',after:0}]);
  expect(voicePhrases('今天很好…。再见。', 1, limits).map(p=>p.text)).toEqual(['今天很好。','再见。']);
  expect(voicePhrases('Stop…). Go on.', 1, limits).map(p=>p.text)).toEqual(['Stop).','Go on.']);
  // An opening quote or an apostrophe belongs to the words after the pause.
  expect(voicePhrases('He said… "Go" and… \'tis done.', 1, limits).map(p=>p.text)).toEqual(['He said','"Go" and',"'tis done."]);
  expect(voicePhrases('"Wait…" she said.', undefined, limits)).toEqual([{text:'"Wait…" she said.',after:0}]);
});

test.each(['"Wait…" she said.', 'Really…? Yes, really.', '今天很好…。再见。'])('captions wait through the pause when a closing mark follows it: %s', async (script) => {
  const store = await openStore('direction-closing-' + script);
  const scene = await seed(store, {script});
  scene.voice!.pauseSec = 3;
  const take = await generateScene({store, scene, signal:new AbortController().signal, voice:fakeVoice({seconds:()=>1}).bound,
    talkingPhoto:fakeFace({location:'browser'}).bound, resolution:'480p', decodeAudio:fakeDecode});
  expect(take.durationSec).toBe(5); // one second of speech, three of silence, one of speech
  const track = scriptTrack({...scene, take});
  expect(track.words.at(-1)!.start).toBeGreaterThanOrEqual(4);
  expect(track.words.map(w=>w.text).join(' ')).toBe(script.replace('很好', ' 很好').replace('再见', ' 再见'));
});

test('studio embeds actual silence and updates caption offsets while reusing the original voice', async () => {
  const store = await openStore('direction-pause');
  const scene = await seed(store, {script:'Hello… Again.'});
  scene.voice!.pauseSec = .45;
  const voice = fakeVoice({seconds:()=>1});
  const run = () => generateScene({store, scene, signal:new AbortController().signal, voice:voice.bound,
    talkingPhoto:fakeFace({location:'browser'}).bound, resolution:'480p', decodeAudio:fakeDecode});
  const take = await run();
  expect(voice.calls.map(c=>[c.voiceId,c.text])).toEqual([['v1','Hello'],['v1','Again.']]);
  expect(take.durationSec).toBeCloseTo(2.45);
  expect(take.words[0]?.end).toBeCloseTo(1);
  expect(take.words[1]?.start).toBeCloseTo(1.45);
  const wav = await store.assets.get(take.segments[0]!.audioAssetId);
  const samples = new Int16Array(await wav!.blob.arrayBuffer(),44);
  expect(samples.slice(0,1000).every(v=>v!==0)).toBe(true);
  expect(samples.slice(1000)).toEqual(new Int16Array(450));
  scene.voice!.pauseSec = 1;
  expect(await isTakeCurrent({...scene,take})).toBe(false);
  expect((await run()).durationSec).toBe(3);
  scene.voice!.pitch = 2;
  let calls=0;
  setPitchProcessor(async (audio,pitch)=>{calls++;expect(pitch).toBe(2);return audio;});
  try {
    expect((await run()).durationSec).toBe(3);
    expect(calls).toBe(2);
    expect(voice.calls.length).toBe(2);
  } finally {setPitchProcessor();}
});

test('speaker settings travel with each line and invalidate speech cached under other values', async () => {
  const store = await openStore('direction-speaker');
  const scene = await seed(store, {script:'Over here… Follow me.'});
  const voice = fakeVoice({seconds:()=>1});
  scene.voice!.pauseSec = .5;
  const run = () => generateScene({store, scene, signal:new AbortController().signal, voice:voice.bound,
    talkingPhoto:fakeFace({location:'browser'}).bound, resolution:'480p', decodeAudio:fakeDecode});
  const take = await run();
  const tuning = { stability:.85, similarityBoost:.9, style:.15, useSpeakerBoost:false };
  scene.voice!.tuning = tuning;
  expect(await isTakeCurrent({...scene,take})).toBe(false);
  await run();
  expect(voice.calls.map(call => call.tuning)).toEqual([undefined, undefined, tuning, tuning]);
  await run();
  expect(voice.calls.length).toBe(4);
});
