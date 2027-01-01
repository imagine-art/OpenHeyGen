import { ProviderError, type ProviderAdapter, type RunContext, type Voice, type VoiceLab } from '@openheygen/contracts';
import { decodeAudio, encodeWav } from '@openheygen/studio-core';
import { clear, createStore, del, get, set, values } from 'idb-keyval';
import { announceWithdrawal, watchVoiceWithdrawals, withdrawalKey } from './withdrawal.ts';

export const localVoiceId = 'chatterbox';
export const localLanguages = 'ar zh da nl en fi fr de el he hi it ko ms no pl pt ru es sw sv tr'.split(' ');
export const localExample = 'The first apple trees have started to bloom. Let’s walk through the orchard together.';
interface Delivery { language: string; expression: number; guidance: number }
interface Profile extends Delivery {
  voice: Voice;
  reference: Blob;
  preview: Blob;
  consent: { ownVoice: true; grantedAt: number };
}

// Project exports carry a voice ID only. Samples are separate from transferable media.
const profiles = createStore('ov-local-voices', 'profiles');
export const clearLocalVoices = () => clear(profiles);
const withdrawn = new Set<string>();
const key = (id: string) => withdrawalKey(localVoiceId, id);
function isRevoked(id: string) {
  if (withdrawn.has(id)) return true;
  try { return localStorage.getItem(key(id)) === '1'; } catch { return false; }
}

async function profileFor(id: string) {
  const profile = await get<Profile>(id, profiles);
  if (profile?.consent?.ownVoice !== true || profile.voice.id !== id || isRevoked(id))
    throw new ProviderError(localVoiceId, 'invalid-input', 'This voice was withdrawn or is missing in this browser. Choose another voice.');
  return profile;
}

export async function localPreview(id: string) {
  return (await profileFor(id)).preview;
}

async function recording(file: File, sample: boolean, ctx: RunContext) {
  if (!file.size || file.size > 25 * 1024 * 1024) throw Error('Choose a nonempty recording up to 25 MB.');
  ctx.onProgress?.({ phase: 'running', note: 'Checking the recording…' });
  const audio = await decodeAudio(file).catch(() => { throw Error('This browser could not open the recording. Try a WAV or MP3 file.'); });
  ctx.signal.throwIfAborted();
  const [min, max] = sample ? [5, 15] as const : [1, 30] as const;
  if (!(audio.durationSec >= min && audio.durationSec <= max))
    throw Error('Choose a recording between ' + min + ' and ' + max + ' seconds long.');
  if (!audio.samples.some(n => Math.abs(n) > .001)) throw Error('That recording is silent. Check the microphone and try again.');
  return encodeWav(audio);
}

function languageFor(request: string) {
  const lang = request.trim().toLowerCase().split(/[-_]/)[0];
  const labels = new Intl.DisplayNames('en', { type: 'language' });
  const code = localLanguages.find(code => code === lang || labels.of(code)?.toLowerCase() === lang);
  if (!code) throw Error('Choose a language supported by local voices.');
  return code;
}

async function generate(reference: Blob, request: { text: string } & Delivery | { recording: Blob }, ctx: RunContext, id?: string) {
  const cancel = new AbortController();
  const unwatch = watchVoiceWithdrawals(localVoiceId, removed => { if (id === removed) cancel.abort(); });
  const signal = AbortSignal.any([ctx.signal, cancel.signal]);
  try {
    if (id && isRevoked(id)) throw Error('Your voice was withdrawn. Choose another voice.');
    signal.throwIfAborted();
    const { runModule } = await import('../local-module.tsx');
    const files: Record<string, Blob> = { 'voice.wav': reference };
    let input: Record<string, unknown>;
    if ('recording' in request) {
      input = { action: 'convert', confirmedOwnRecording: true };
      files['source.wav'] = request.recording;
    } else {
      input = { ...request, action: 'speak', language: languageFor(request.language) };
    }
    const result = await runModule(localVoiceId, { ...input, confirmedOwnVoice: true }, {
      signal, files, progress: note => ctx.onProgress?.({ phase: 'running', note }),
    });
    signal.throwIfAborted();
    if (!result.blob || result.blob.type !== 'audio/wav' || result.blob.size <= 44)
      throw Error('No usable recording came back. Try a clearer sample.');
    if (id) await profileFor(id);
    signal.throwIfAborted();
    return result.blob;
  } catch (error) {
    ctx.signal.throwIfAborted();
    if (cancel.signal.aborted) throw Error('Generation stopped because this voice was withdrawn.');
    throw error;
  } finally {
    unwatch();
  }
}

export async function createLocalVoice(
  request: Parameters<VoiceLab['clone']>[0] & Delivery & { text: string }, ctx: RunContext,
) {
  const { file, name, confirmedOwnVoice, text, language, expression, guidance } = request;
  if (confirmedOwnVoice !== true) throw Error('Confirm that this is your own voice before cloning.');
  if (!name.trim() || name.length > 80) throw Error('Give this voice a name of up to 80 characters.');
  const reference = await recording(file, true, ctx);
  const preview = await generate(reference, { text, language, expression, guidance }, ctx);
  ctx.signal.throwIfAborted();
  const voice: Voice = { id: crypto.randomUUID(), name: name.trim(), language, owned: true, description: 'Local voice clone' };
  const profile: Profile = { voice, reference, preview, language, expression, guidance, consent: { ownVoice: true, grantedAt: Date.now() } };
  ctx.onProgress?.({ phase: 'running', note: 'Saving your voice in this browser…' });
  await set(voice.id, profile, profiles).catch(() => { throw Error('Could not save this voice. Allow browser storage and free some space.'); });
  if (ctx.signal.aborted) {
    await del(voice.id, profiles);
    ctx.signal.throwIfAborted();
  }
  return { voice, preview };
}

async function needsDesignSource(): Promise<never> {
  throw new ProviderError(localVoiceId, 'unsupported', 'Choose a voice design source in AI sources.');
}

export const localVoice: ProviderAdapter = {
  manifest: {
    id: localVoiceId, name: 'My local voices', location: 'local', stages: ['voice'],
    tagline: 'Read scripts and convert recordings with your own voice. Set up Chatterbox in Voices.',
    dataSent: 'Your sample stays in this browser and goes to the paired computer with each request.',
    credentials: [], worksInBrowser: true,
  },
  async check({ signal }) {
    try {
      const { moduleStatus } = await import('../local-module.tsx');
      const { ready } = await moduleStatus(localVoiceId, signal);
      return { ok: ready, message: ready ? 'Local voices are ready.' : 'Open Voices and choose Clone on this computer to finish setup.' };
    } catch {
      signal.throwIfAborted();
      return { ok: false, message: 'Connect your computer and open Voices to set up local cloning.' };
    }
  },
  async prepare(ctx) {
    const status = await localVoice.check(ctx);
    if (!status.ok) throw new ProviderError(localVoiceId, 'unsupported', status.message);
  },
  voice: {
    maxChars: 300, speed: { min: .5, max: 2 },
    estimate: () => ({ usd: 0, note: 'Free on the paired computer.' }),
    async listVoices({ signal }) {
      const items = await values<Profile>(profiles);
      signal.throwIfAborted();
      return items.filter(p => p.consent?.ownVoice === true && !isRevoked(p.voice.id)).map(p => p.voice);
    },
    async speak({ voiceId, text, speed, language }, ctx) {
      if (!Number.isFinite(speed) || speed < .5 || speed > 2) throw Error('Choose a speed between 0.5 and 2.');
      const profile = await profileFor(voiceId);
      const { reference, expression, guidance } = profile;
      const speech = await generate(reference, { text, language: language || profile.language, expression, guidance }, ctx, voiceId);
      if (speed === 1) return { audio: speech };
      const { stretchSpeech } = await import('./direction.ts');
      const raw = await decodeAudio(speech);
      const audio = encodeWav(await stretchSpeech(raw, 0, ctx.signal, raw.durationSec / speed));
      await profileFor(voiceId);
      return { audio };
    },
    lab: {
      version: 1, isRevoked, design: needsDesignSource, save: needsDesignSource,
      async clone(req, ctx) {
        const { voice } = await createLocalVoice({ ...req, language: 'en', text: localExample, expression: .5, guidance: .5 }, ctx);
        return { id: voice.id, requiresVerification: false };
      },
      async convert({ file, voiceId, confirmedOwnVoice }, ctx) {
        if (confirmedOwnVoice !== true) throw Error('Confirm that this recording contains only your own voice.');
        const source = await recording(file, false, ctx);
        const { reference } = await profileFor(voiceId);
        return generate(reference, { recording: source }, ctx, voiceId);
      },
      async revoke(id, { signal }) {
        signal.throwIfAborted();
        await del(id, profiles);
        withdrawn.add(id);
        try { localStorage.setItem(key(id), '1'); } catch { /* The sample has already been deleted. */ }
        announceWithdrawal(localVoiceId, id);
      },
    },
  },
};
