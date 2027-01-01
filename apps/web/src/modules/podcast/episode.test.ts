import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { openStore } from '@openheygen/studio-core';
import { buildEpisode, updateEpisode, writerDialogue, type Episode } from './episode.ts';
import { reviewDialogue, turns } from './script.ts';
import { addGuest, guestId, withGuestPortraits } from './grants.ts';

const take={inputHash:'hash',segments:[],createdAt:100,words:[],durationSec:1,talkingPhotoProviderId:'still'};
const episode:Episode={
  cast:[{name:'Person A',pic:'maker',at:'',language:'English',id:'a'},
    {name:'Person B',pic:'presenter',at:'',language:'Spanish',id:'b'}],
  topic:'Intro',own:true,layout:'9:16 Tall',length:'1 min',scene:'',shots:'Alternating sides',quality:'720p',
  script:'Host: Hello!\nGuest: Hola!',takes:{0:take,1:take},
};
afterEach(()=>vi.unstubAllGlobals());
it('keeps real writer output and explicitly labels missing turns before review',()=>{
  const dialogue=reviewDialogue(['First\nSecond','**Guest:** Third','Fourth']);
  expect(turns(dialogue)).toEqual([{speaker:0,text:'First'},{speaker:1,text:'Second'},
    {speaker:1,text:'Third'},{speaker:0,text:'Fourth'}]);
  expect(()=>turns('Guest: ')).toThrow(/dialogue/);
});
it('reads a written draft whose speaker labels use a full-width colon',()=>{
  const spoken=[{speaker:1,text:'今天聊什么？'},{speaker:0,text:'聊聊咖啡。'}];
  expect(turns(writerDialogue(['Guest：今天聊什么？','Host：聊聊咖啡。']))).toEqual(spoken);
  expect(turns(writerDialogue(['**Guest：** 今天聊什么？\n**Host：** 聊聊咖啡。']))).toEqual(spoken);
  expect(turns(reviewDialogue(['Guest：今天聊什么？','聊聊咖啡。']))).toEqual(spoken);
});
it('keeps unaffected takes, moves cast and sets camera, portrait, language and background',()=>{
  const before=buildEpisode(episode,'picture');
  expect(before.aspect).toBe('9:16');
  expect(before.scenes[1]).toMatchObject({avatarId:'b',language:'Spanish',script:'Hola!',
    background:{kind:'image',assetId:'picture'},layout:{x:.67},take});
  const edited=updateEpisode(episode,{script:'Host: Welcome!\nGuest: Hola!'});
  expect(edited.takes).toEqual({1:take});
  const swapped=updateEpisode(edited,{cast:[episode.cast[1],episode.cast[0]]});
  expect(swapped.takes).toEqual({});
  expect(buildEpisode(swapped).scenes.map(s=>s.avatarId)).toEqual(['b','a']);
  expect(updateEpisode(episode,{layout:'16:9 Wide'}).takes).toEqual(episode.takes);
  expect(updateEpisode(episode,{quality:'480p'}).takes).toEqual({});
});
it('does not fetch an imported guest reference and does not retain a photo after withdrawal',async()=>{
  const raw=await openStore('guest-access');
  const store=withGuestPortraits(raw);
  const read=vi.fn(()=>Promise.resolve(Response.json({name:'Guest',approved:100,mime:'image/png',image:btoa('test')})));
  vi.stubGlobal('fetch',read);
  const id=guestId('test');
  expect(await store.assets.get(id)).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
  await addGuest(store,'test',new AbortController().signal);
  expect((await store.assets.get(id))?.blob.size).toBe(4);
  expect(await raw.assets.get(id)).toBeUndefined();
  read.mockResolvedValue(Response.json({message:'withdrawn'},{status:403}));
  expect(await store.assets.get(id)).toBeUndefined();
  expect(await store.assets.list()).toEqual([]);
});
