/** Every AI source the app knows. Adding one = one file in adapters/ and one line here. */
import type { ProviderAdapter, Stage } from '@openheygen/contracts';
import { geminiTts } from './adapters/gemini-tts.ts';
import { browserWriter } from './adapters/browser-writer.ts';
import { browserVoice } from './adapters/browser-voice.ts';
import { elevenlabs } from './adapters/elevenlabs.ts';
import { fal } from './adapters/fal.ts';
import { imagineart } from './adapters/imagineart.ts';
import { imageRunners } from './adapters/image-runner.ts';
import { localRunner } from './adapters/local-runner.ts';
import { openaiCompatible } from './adapters/openai-compatible.ts';
import { stillPhoto } from './adapters/still-photo.ts';

export { browserWriter, setBrowserWriter } from './adapters/browser-writer.ts';
export { browserVoice, setBrowserSpeechEngine } from './adapters/browser-voice.ts';
export { voices as browserVoices, speechFiles } from './adapters/voice-files.ts';
export { textServiceId } from './adapters/openai-compatible.ts';
export { STILL_PHOTO_ID } from './adapters/still-photo.ts';
export { captionSpeech, type CaptionWord } from './adapters/caption-speech.ts';
export const providers: ProviderAdapter[] = [stillPhoto, browserVoice, browserWriter, imagineart, localRunner, elevenlabs, geminiTts, openaiCompatible, fal, ...imageRunners.filter(p => p.imageRunner?.provider !== imagineart.manifest.id)];
export const getProvider = (id: string): ProviderAdapter | undefined => providers.find((p) => p.manifest.id === id);
export const providersFor = (stage: Stage): ProviderAdapter[] => providers.filter((p) => p.manifest.stages.includes(stage));
export { default as rates } from './rates.json' with { type: 'json' };
export { runImagineModel, readDraftSeconds, officialProviderId } from './adapters/imagineart.ts';
export { officialProvider, officialPricingUrl, loadImagineModels, savedImagineModels, estimateImagineModel, validateImagineInput,
  type ImagineModel, type ImagineField } from './adapters/imagineart-sdk.ts';
export { catalogueWithRates } from './adapters/imagineart-sdk.ts';
export type { PublicRate, PublicRateModel } from './imagineart-rates.mjs';
