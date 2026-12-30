import { pipeline, Tensor } from '@huggingface/transformers';
import type { SpeechPart, SpeechReply } from './transcribe.ts';
import { configureWorker } from './transcribe-model.ts';

import { speechModel as model } from './language-models.ts';
import { speechLanguage } from './languages.ts';

const send = (data: SpeechReply) => self.postMessage(data);
configureWorker(model, progress=>send({progress}));

self.onmessage = async ({ data: {audio, language} }: MessageEvent<{audio:Float32Array; language:string}>) => {
  try {
    const infer = await pipeline('automatic-speech-recognition', model.id, {
      revision: model.revision, device: 'wasm', dtype: 'q8',
    });
    const config = infer.model.generation_config as unknown as {decoder_start_token_id:number;lang_to_id:Record<string,number>};
    let spoken = speechLanguage(language, Object.keys(config.lang_to_id).map(token=>token.slice(2,-2)));
    if (!spoken) {
      // No language was chosen, or Whisper does not know the one that was typed.
      // Transformers.js otherwise assumes English. Ask Whisper for the language
      // after the start token, using only the opening 30 seconds.
      send({progress:'Detecting language…'});
      const { input_features } = await infer.processor(audio.subarray(0, 30*16000));
      const decoder_input_ids = new Tensor('int64',[BigInt(config.decoder_start_token_id)],[1,1]);
      const { logits } = await infer.model({input_features,decoder_input_ids});
      const best = Object.entries(config.lang_to_id).sort((a,b)=>logits.data[b[1]]-logits.data[a[1]])[0]!;
      spoken = best[0].slice(2,-2);
    }
    const label = language || new Intl.DisplayNames(['en'],{type:'language'}).of(spoken) || spoken;
    send({ progress: 'Transcribing locally · '+label });
    const output = await infer(audio, { return_timestamps: 'word', chunk_length_s: 25, stride_length_s: 4, task: 'transcribe', language: spoken });
    const transcript = Array.isArray(output) ? output[0] : output;
    send({ parts: (transcript?.chunks ?? []) as SpeechPart[], language:label });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : 'Unable to transcribe audio.' });
  }
};
