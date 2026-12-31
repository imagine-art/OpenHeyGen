import { readWebmElement } from '@openheygen/studio-core';

/** Track presentation times on a common clock. Browser media elements do the actual frame decoding. */
export interface MediaTimes { frames: number[]; hasAudio?: boolean; audioStart: number }
const empty = (): MediaTimes => ({frames:[], audioStart:0});

function align(frames: number[], firstAudio: number | undefined, hasAudio: boolean) {
  frames.sort((a,b) => a-b);
  const zero = Math.min(frames[0] ?? Infinity, firstAudio ?? Infinity);
  if (Number.isFinite(zero)) for (let i=0; i<frames.length; i++) frames[i] = frames[i]! - zero;
  return {frames, hasAudio, audioStart:firstAudio === undefined ? 0 : firstAudio-zero};
}

async function isoTimes(bytes: ArrayBuffer): Promise<MediaTimes> {
  const {createFile,MP4BoxBuffer} = await import('mp4box');
  const file = createFile(false);
  file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(bytes,0),true);
  file.flush();
  const info = file.getInfo(), video = info.videoTracks[0], audio = info.audioTracks[0];
  const samples = video && file.getTrackSamplesInfo(video.id);
  const sound = audio && file.getTrackSamplesInfo(audio.id)?.[0];
  const offset = (track: typeof video) => {
    let start = 0;
    for (const edit of track?.edits ?? []) {
      if (edit.media_time !== -1) return start - edit.media_time/track!.timescale;
      start += edit.segment_duration/track!.movie_timescale;
    }
    return start;
  };
  const delay = offset(video);
  const times = (video && samples) ? samples.map(s => delay + s.cts/video.timescale) : [];
  const first = sound && audio ? offset(audio)+sound.cts/audio.timescale : undefined;
  return align(times, first, !!audio);
}

// Browsers record clusters without a size. Such a cluster lasts until the next element of the segment.
const SEGMENT_PARTS = new Set([0x1f43b675,0x1c53bb6b,0x1254c367,0x1549a966,0x1654ae6b,0x114d9b74,0x1941a469,0x1043a770]);

// Only read the EBML element boundaries, track types and block timestamps. Skip encoded frame bytes.
function webmTimes(data: Uint8Array): MediaTimes {
  let p = 0, scale = 0.001, cluster = 0, firstAudio: number | undefined;
  let picture = 0, sound = 0, entries = 0;
  const frames: number[] = [];
  function trackNumber() {
    const head = data[p++]!;
    if (!head) throw Error('Missing element size');
    const width = Math.clz32(head)-23;
    if (p+width-1>data.length) throw Error('Invalid element size');
    let value = head & (255 >> width);
    for (let i=1;i<width;i++) value = value*256 + data[p++]!;
    return value;
  }
  function number(end: number) {
    if (end-p>8) throw Error('Invalid metadata');
    let n = 0;
    while (p<end) n=n*256+data[p++]!;
    return n;
  }
  function walk(limit: number, depth: number, openCluster = false) {
    if (depth>8) throw Error('Nested metadata');
    let track=0, type=0;
    while (p<limit) {
      if (++entries>4_000_000) throw Error('Overlong metadata');
      const element=readWebmElement(data,p);
      if (!element || element.dataAt>limit) throw Error('Missing metadata');
      const {id,dataAt,size,unknown}=element;
      if (openCluster && SEGMENT_PARTS.has(id)) return;
      p=dataAt;
      const end=unknown ? limit : Math.min(limit,p+size);
      if (id===0x1f43b675 && unknown) {
        // Leaves p at the element that ended the cluster.
        walk(limit,depth+1,true);
        continue;
      }
      if (id===0x18538067 || id===0x1549a966 || id===0x1654ae6b || id===0xae ||
          id===0x1f43b675 || id===0xa0) walk(end,depth+1);
      else if (id===0x2ad7b1) scale=number(end)/1e9;
      else if (id===0xe7) cluster=number(end);
      else if (id===0xd7) track=number(end);
      else if (id===0x83) type=number(end);
      else if (id===0xa3 || id===0xa1) {
        const owner=trackNumber();
        if (p+3>end) throw Error('Incomplete block');
        const relative=((data[p]! << 8 | data[p+1]!) << 16) >> 16;
        const time=(cluster+relative)*scale;
        if (owner===picture) frames.push(time);
        if (owner===sound && firstAudio===undefined) firstAudio=time;
      }
      p=end;
    }
    if (type===1 && !picture) picture=track;
    if (type===2 && !sound) sound=track;
  }
  walk(data.length,0);
  return align(frames,firstAudio,!!sound);
}

export async function mediaTimes(bytes: ArrayBuffer): Promise<MediaTimes> {
  const b=new Uint8Array(bytes);
  try {
    if (b[0]===0x1a && b[1]===0x45 && b[2]===0xdf && b[3]===0xa3) return webmTimes(b);
    if (['ftyp','moov','mdat','wide','free'].includes(String.fromCharCode(...b.subarray(4,8))))
      return await isoTimes(bytes);
  } catch {
    // An incomplete index must not block a file that the browser can decode.
  }
  return empty();
}

export function trimTimes(frames: number[], start: number, end: number, slow: number) {
  if (!frames.length) return undefined;
  const output = [0];
  for (const pts of frames) {
    const t = (pts-start)*slow;
    if (Number.isFinite(t) && t-output.at(-1)! > .000001 && pts < end-.000001) output.push(t);
  }
  return output;
}
