import { addWebmDuration } from '@openheygen/studio-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTask } from '../pages/common/use-task.ts';

type Kind = 'microphone' | 'screen';
export interface Captured {blob:Blob; seconds:number; microphone:boolean; sharedAudio:boolean; sharedAudioRequested:boolean}

function captureError(kind: Kind, error:unknown) {
  const name = error instanceof DOMException ? error.name : '';
  const mic = kind === 'microphone';
  if (name === 'NotAllowedError' || name === 'AbortError') return new Error(mic
    ? 'The microphone is blocked. Allow it in your browser settings for this site, then try again.'
    : 'Screen sharing was cancelled or blocked. Choose a tab or window to share, or import a video.');
  if (name === 'NotFoundError') return new Error(mic ? 'No microphone was found. Connect one, then try again.' : 'No screen is available to share.');
  if (name === 'NotReadableError') return new Error(mic
    ? 'Another app is using the microphone. Close it, then try again.'
    : 'Check that your browser can record the screen in system settings, then try again.');
  return error;
}

/** Mixes multiple input sources into one audio track for MediaRecorder. */
export async function mixAudioTracks(input: readonly MediaStreamTrack[], signal?: AbortSignal, providedContext?: AudioContext): Promise<{track:MediaStreamTrack; dispose:()=>void}> {
  if (!input.length) throw new Error('No audio sources are available to mix.');
  if (input.length === 1) return {track:input[0]!, dispose:()=>{}};
  const context = providedContext ?? new AudioContext();
  const sources: MediaStreamAudioSourceNode[] = [];
  let destination: MediaStreamAudioDestinationNode | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    signal?.removeEventListener('abort', dispose);
    for (const source of sources) source.disconnect();
    destination?.stream.getTracks().forEach(track => track.stop());
    if (context.state !== 'closed') void context.close().catch(() => {});
  };
  signal?.addEventListener('abort', dispose, {once:true});
  try {
    signal?.throwIfAborted();
    await context.resume();
    signal?.throwIfAborted();
    destination = context.createMediaStreamDestination();
    for (const track of input) {
      const source = context.createMediaStreamSource(new MediaStream([track]));
      source.connect(destination);
      sources.push(source);
    }
    const track = destination.stream.getAudioTracks()[0];
    if (!track) throw new Error('The browser did not create a mixed audio track.');
    return {track, dispose};
  } catch (error) {
    dispose();
    if (signal?.aborted) throw signal.reason;
    throw new Error('The browser could not combine the microphone and shared audio. Try recording with only one audio source.', {cause:error});
  }
}

const second = (signal:AbortSignal) => new Promise<void>((resolve,reject)=>{
  const stop=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},1000);
  signal.addEventListener('abort',stop,{once:true});
});

/** One recorder per request. A track granted after cancellation is released before it can start. */
export function useCapture(kind:Kind) {
  const {run,cancel,busy,error,fail} = useTask();
  const current = useRef<MediaRecorder | undefined>(undefined);
  const [since,startClock] = useState<number>();
  const [seconds,show] = useState(0);
  const [paused,mark] = useState(false);
  const [count,setCount] = useState(0);
  const [notice,setNotice] = useState<string>();
  const pause = useRef<{ at?:number; skipped:number }>({skipped:0});
  const elapsed = (start:number) => ((pause.current.at ?? performance.now()) - start - pause.current.skipped) / 1000;
  const toggle = () => {
    const capture=current.current;
    if(capture?.state==='recording') {
      capture.pause(); pause.current.at=performance.now(); mark(true);
    } else if(capture?.state==='paused') {
      capture.resume();
      pause.current.skipped+=performance.now()-(pause.current.at ?? performance.now());
      pause.current.at=undefined; mark(false);
    }
  };
  const discard = useCallback(()=>{cancel();startClock(undefined);show(0);setCount(0);setNotice(undefined);},[cancel]);
  const finish = useCallback(()=>{
    const capture=current.current;
    if(capture && capture.state!=='inactive') capture.stop();
  },[]);
  useEffect(()=>{
    if(!busy)return;
    const hide=()=>{ discard(); fail('Recording cancelled because Studio was hidden. Return to this tab and try again.'); };
    const watch=()=>{ if(document.hidden) hide(); };
    document.addEventListener('visibilitychange',watch);
    window.addEventListener('pagehide',hide);
    return ()=>{document.removeEventListener('visibilitychange',watch);window.removeEventListener('pagehide',hide);};
  },[discard,busy,fail]);
  useEffect(()=>{
    if(since===undefined)return;
    const timer=setInterval(()=>show(Math.floor(elapsed(since))),200);
    return ()=>clearInterval(timer);
  },[since]);
  /** countFrom waits that many seconds after permission is given. Nothing is recorded until it ends. */
  const record = (microphone=kind==='microphone',countFrom=0,includeSharedAudio=false)=>run(async({signal}):Promise<Captured>=>{
    if(!navigator.mediaDevices || typeof MediaRecorder==='undefined') throw new Error('This browser cannot record. Upload a file instead.');
    const wantsSharedAudio=kind==='screen' && includeSharedAudio;
    const tracks: MediaStreamTrack[]=[];
    let recorder:MediaRecorder|undefined;
    let mixContext:AudioContext|undefined;
    let disposeMix:(()=>void)|undefined;
    const release=()=>{
      if(recorder && recorder.state!=='inactive') recorder.stop();
      for(const track of tracks) track.stop();
      if(disposeMix) { disposeMix(); disposeMix=undefined; }
      else if(mixContext && mixContext.state!=='closed') void mixContext.close().catch(()=>{});
      mixContext=undefined;
    };
    const request = async (source:Kind):Promise<MediaStream>=>{
      let stream:MediaStream;
      try {
        stream=source==='screen' ? await navigator.mediaDevices.getDisplayMedia({video:true,audio:wantsSharedAudio})
          : await navigator.mediaDevices.getUserMedia({audio:true,video:false});
      } catch(e) { throw captureError(source,e); }
      const acquired=stream.getTracks();
      // Permission prompts can resolve after the user cancels. Release late grants
      // before throwing, because the abort listener ran before these tracks existed.
      if(signal.aborted || document.hidden) {
        acquired.forEach(track=>track.stop());
        signal.throwIfAborted();
        throw new Error('Return to the Studio tab to record.');
      }
      tracks.push(...acquired);
      return stream;
    };
    signal.addEventListener('abort',release,{once:true});
    setNotice(undefined);
    try {
      // Create/resume synchronously from the Record button gesture, before permission prompts.
      if(wantsSharedAudio && microphone) {
        mixContext=new AudioContext();
        void mixContext.resume().catch(()=>{});
      }
      let videoTrack:MediaStreamTrack|undefined;
      let sharedTrack:MediaStreamTrack|undefined;
      let microphoneTrack:MediaStreamTrack|undefined;
      if(kind==='screen') {
        const display=await request('screen');
        videoTrack=display.getVideoTracks()[0];
        if(!videoTrack || videoTrack.readyState==='ended') throw new Error('The screen-sharing source stopped. Choose it again.');
        if(wantsSharedAudio) {
          sharedTrack=display.getAudioTracks().find(track=>track.readyState==='live');
          if(!sharedTrack) setNotice('Shared audio is unavailable for this selection. Recording will continue without it.');
        }
      }
      if(microphone) {
        const input=await request('microphone');
        microphoneTrack=input.getAudioTracks().find(track=>track.readyState==='live');
        if(!microphoneTrack) throw new Error('The microphone stopped. Check it, then try again.');
      }
      for(let left=countFrom;left>0;left--) { setCount(left); await second(signal); }
      setCount(0);
      if(kind==='screen' && videoTrack?.readyState!=='live') throw new Error('Sharing ended before recording began. Choose the source again.');
      if(microphoneTrack && microphoneTrack.readyState!=='live') throw new Error('The microphone stopped before recording began. Check it, then try again.');
      if(sharedTrack && sharedTrack.readyState!=='live') {
        sharedTrack=undefined;
        setNotice('Shared audio is unavailable for this selection. Recording will continue without it.');
      }
      const audioInputs=[sharedTrack,microphoneTrack].filter((track):track is MediaStreamTrack=>!!track);
      const selected:MediaStreamTrack[]=videoTrack?[videoTrack]:[];
      if(audioInputs.length>1) {
        const context=mixContext;
        try {
          const mixed=await mixAudioTracks(audioInputs,signal,context);
          disposeMix=mixed.dispose;
          mixContext=undefined; // The mix disposer now owns this context.
          selected.push(mixed.track);
        } catch(error) {
          mixContext=undefined; // mixAudioTracks closes the supplied context on failure.
          throw error;
        }
      } else selected.push(...audioInputs);
      signal.throwIfAborted();
      const media=new MediaStream(selected);
      const capture = recorder = new MediaRecorder(media);
      current.current=capture;
      const parts:Blob[]=[];
      const started=performance.now();
      await new Promise<void>((resolve,reject)=>{
        capture.ondataavailable=e=>{ if(e.data.size) parts.push(e.data); };
        capture.onerror=()=>reject(new Error('Recording stopped unexpectedly. Check your device and try again.'));
        capture.onstop=()=>resolve();
        videoTrack?.addEventListener('ended',()=>{if(capture.state!=='inactive')capture.stop();},{once:true});
        sharedTrack?.addEventListener('ended',()=>{
          if(capture.state!=='inactive')setNotice('Shared audio stopped. Screen recording will continue without it.');
        },{once:true});
        microphoneTrack?.addEventListener('ended',()=>{
          if(capture.state!=='inactive')setNotice('The microphone stopped. Screen recording will continue without it.');
        },{once:true});
        pause.current={skipped:0}; mark(false);
        capture.start(1000);
        show(0);startClock(started);
      });
      const duration=elapsed(started);
      signal.throwIfAborted();
      const blob = new Blob(parts,{type:capture.mimeType.split(';')[0]});
      if(!blob.size) throw new Error('Nothing was recorded. Record a little longer, then try again.');
      return {
        seconds:duration, microphone:!!microphoneTrack, sharedAudio:!!sharedTrack, sharedAudioRequested:wantsSharedAudio,
        blob:blob.type==='video/webm'?await addWebmDuration(blob,duration):blob,
      };
    } finally {
      signal.removeEventListener('abort',release);
      release();
      if(current.current===recorder) current.current=undefined;
      if(!signal.aborted)startClock(undefined);
    }
  });
  return {record,discard,finish,toggle,paused,active:since!==undefined,busy,seconds,count,notice,error};
}
