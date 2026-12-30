/** Gemini 3.8 TTS adapter.
 * Docs checked 2026-12-30: https://ai.google.dev/gemini-api/docs/speech-generation
 */
import type { ProviderAdapter, RunContext, Voice, VoiceStage } from '@openheygen/contracts';
import {
  at,
  checked,
  createClient,
  isGone,
  jobGone,
  poll,
  secretFrom,
  setting,
  submit,
  textAt,
  type Client,
} from '../http.ts';

const ID = 'gemini-tts';
const NAME = 'Gemini TTS';
const MODEL = 'gemini-3.8-flash-lite-tts';
const MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const;
const MAX_CHARS = 5000;
const BASE = 'https://generativelanguage.googleapis.com';
const INTERACTIONS = '/v1beta/interactions';

const VOICE_NAMES = [
  'Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede',
  'Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba',
  'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar',
  'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi',
  'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
] as const;

const VOICES: Voice[] = VOICE_NAMES.map((name) => ({
  id: name,
  name,
  language: 'Multilingual',
  description: 'Gemini prebuilt voice',
}));

function connect(ctx: RunContext): Client {
  const key = secretFrom(ctx, 'apiKey', ID, NAME);
  return createClient({
    id: ID,
    name: NAME,
    ctx,
    base: BASE,
    headers: { 'x-goog-api-key': key },
    secret: key,
    detail: (body) =>
      textAt(body, 'error.message') ??
      textAt(body, 'errors.0.message') ??
      textAt(body, 'message'),
    // Use raw REST without Api-Revision: that header triggers a CORS preflight
    // which Gemini's browser endpoint does not currently allow.
    explain: (_httpStatus, body) => {
      const status =
        textAt(body, 'error.status') ??
        textAt(body, 'error.code') ??
        textAt(body, 'status') ??
        '';
      if (/RESOURCE_EXHAUSTED|RATE_LIMIT|rateLimitExceeded|too_many_requests/i.test(status)) {
        return {
          code: 'rate-limit',
          message: `${NAME} is getting too many requests. Check your Gemini quota, wait, then try again.`,
        };
      }
      if (/INVALID_ARGUMENT|invalid_request/i.test(status)) {
        return {
          code: 'invalid-input',
          message: `${NAME} could not use this model, voice or script. Check your AI Sources settings and script.`,
        };
      }
      if (/UNAUTHENTICATED|PERMISSION_DENIED/i.test(status)) {
        return {
          code: 'auth',
          message: `${NAME} did not accept this key or its permissions. Check the key in AI Sources.`,
        };
      }
      return undefined;
    },
  });
}

function modelOf(ctx: RunContext, c: Client): string {
  const model = setting(ctx, 'model', MODEL);
  if (!(MODELS as readonly string[]).includes(model)) {
    throw c.fail(
      'invalid-input',
      `Choose one of the supported Gemini TTS models: ${MODELS.join(' or ')}.`,
    );
  }
  return model;
}

function interactionPath(id: string, c: Client): string {
  // Interaction IDs are returned by Google and kept as non-secret job tickets.
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(id)) {
    throw c.fail(
      'unconfirmed',
      `Google returned an interaction ID this app cannot safely resume. Check your ${NAME} activity before trying again.`,
    );
  }
  return `${INTERACTIONS}/${encodeURIComponent(id)}`;
}

function audioOf(reply: unknown): Blob | undefined {
  const steps = at(reply, 'steps');
  if (!Array.isArray(steps)) return undefined;

  for (const step of steps) {
    if (textAt(step, 'type') !== 'model_output') continue;
    const content = at(step, 'content');
    if (!Array.isArray(content)) continue;

    for (const item of content) {
      if (textAt(item, 'type') !== 'audio') continue;
      const data = textAt(item, 'data');
      if (!data) continue;

      try {
        // Gemini 3.8 unary TTS returns a complete WAV, including its RIFF header.
        const binary = atob(data);
        const buffer = new ArrayBuffer(binary.length);
        const bytes = new Uint8Array(buffer);
        for (let index = 0; index < binary.length; index++) {
          bytes[index] = binary.charCodeAt(index);
        }
        return new Blob([buffer], { type: 'audio/wav' });
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function statusOf(reply: unknown): string {
  return (textAt(reply, 'status') ?? '').toLowerCase();
}

async function failedInteraction(c: Client, ctx: RunContext, reply: unknown): Promise<never> {
  const status = statusOf(reply);
  const code = textAt(reply, 'errors.0.code') ?? textAt(reply, 'errors.0.status') ?? '';
  const detail = textAt(reply, 'errors.0.message');

  await ctx.job?.over();

  if (status === 'cancelled') {
    throw c.fail('cancelled', `${NAME} cancelled the speech-generation request.`);
  }
  if (/RESOURCE_EXHAUSTED|RATE_LIMIT|rate_limit_exceeded|quota_exceeded/i.test(code)) {
    throw c.fail(
      'rate-limit',
      `${NAME} could not generate speech because the project quota or rate limit was reached. Check your Gemini limits and try again later.`,
    );
  }
  if (/INVALID_ARGUMENT|invalid_request/i.test(code)) {
    throw c.fail(
      'invalid-input',
      `${NAME} rejected the model, voice or script. Check your AI Sources settings.${detail ? ` Google said: ${c.clean(detail)}` : ''}`,
    );
  }
  throw c.fail(
    'unknown',
    `${NAME} could not complete this speech request.${detail ? ` Google said: ${c.clean(detail)}` : ' Check the interaction in Google AI Studio before trying again.'}`,
  );
}

/** Polls only an interaction whose ID has already been saved in the job log. */
async function waitForCompletion(
  c: Client,
  ctx: RunContext,
  id: string,
  initial: unknown,
): Promise<unknown> {
  const path = interactionPath(id, c);
  const initialStatus = statusOf(initial);

  if (initialStatus === 'failed' || initialStatus === 'cancelled') {
    return failedInteraction(c, ctx, initial);
  }
  if (initialStatus !== 'in_progress') return initial;

  ctx.onProgress?.({ phase: 'queued' });
  return poll(c, {
    everyMs: 3000,
    timeoutMs: 300_000,
    patienceMs: 120_000,
    timeoutMessage: `Stopped waiting for the ${NAME} interaction. Retry to collect the same interaction; do not generate it again.`,
    lostMessage: `The connection to ${NAME} was lost while checking an accepted interaction. Retry to collect the same interaction without submitting another paid request.`,
    onFault: () =>
      ctx.onProgress?.({
        phase: 'running',
        note: 'Connection lost. Reconnecting to the same Gemini interaction.',
      }),
    step: async () => {
      const current = await c.get(path);
      const status = statusOf(current);
      if (status === 'completed') return current;
      if (status === 'failed' || status === 'cancelled') {
        return failedInteraction(c, ctx, current);
      }
      if (status !== 'in_progress') {
        throw c.fail(
          'unconfirmed',
          `${NAME} returned an unexpected interaction state. Retry to retrieve this same interaction, or check it in Google AI Studio.`,
        );
      }
      ctx.onProgress?.({ phase: 'running' });
      return undefined;
    },
  });
}

async function resumeInteraction(c: Client, ctx: RunContext, id: string): Promise<unknown> {
  const path = interactionPath(id, c);
  try {
    const existing = await c.get(path);
    return await waitForCompletion(c, ctx, id, existing);
  } catch (error) {
    if (isGone(error)) throw await jobGone(ctx, ID, NAME);
    throw error;
  }
}

const voice: VoiceStage = {
  maxChars: MAX_CHARS,
  speed: { min: 1, max: 1 },

  async listVoices() {
    return VOICES;
  },

  async speak({ text, voiceId, speed }, ctx) {
    const c = connect(ctx);
    const model = modelOf(ctx, c);

    if (!text.trim()) {
      throw c.fail('invalid-input', 'Write a script first.');
    }
    if (text.length > MAX_CHARS) {
      throw c.fail(
        'invalid-input',
        `Shorten the script to ${MAX_CHARS} characters. It has ${text.length}.`,
      );
    }
    if (speed !== 1) {
      throw c.fail('invalid-input', `${NAME} speaks at normal speed. Set the speed to 1.`);
    }

    const chosen = VOICE_NAMES.find((name) => name === voiceId);
    if (!chosen) {
      throw c.fail('invalid-input', `${NAME} does not have this voice. Choose another one.`);
    }

    ctx.onProgress?.({ phase: 'running' });

    let interaction: unknown;
    if (ctx.job?.resume !== undefined) {
      // A saved ticket always means GET the old interaction; never POST again.
      interaction = await resumeInteraction(c, ctx, ctx.job.resume);
    } else {
      interaction = await submit(ctx, ID, NAME, () =>
        c.post(INTERACTIONS, {
          model,
          input: [
            {
              type: 'user_input',
              content: [{ type: 'text', text }],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [{ voice: chosen }],
          },
          // Keep the interaction available so a saved ID can be collected after a reload.
          store: true,
        }),
      );

      const id = textAt(interaction, 'id');
      if (!id) {
        throw c.fail(
          'unconfirmed',
          `${NAME} did not return an interaction ID. The request may already have been charged. Check Google AI Studio before submitting again.`,
        );
      }
      // Store the ID before parsing or downloading anything that could fail.
      await ctx.job?.accepted(id);
      interaction = await waitForCompletion(c, ctx, id, interaction);
    }

    const audio = audioOf(interaction);
    if (!audio?.size) {
      throw c.fail(
        'unknown',
        `${NAME} completed the interaction but returned no usable WAV audio. Retry to retrieve the same interaction, or check it in Google AI Studio before generating again.`,
      );
    }
    return { audio };
  },

  estimate: () => ({
    usd: null,
    note: 'Gemini TTS pricing depends on the selected model and input/output audio tokens. Check current Google AI Studio pricing and project quota before generating.',
  }),
};

export const geminiTts: ProviderAdapter = {
  manifest: {
    id: ID,
    name: NAME,
    location: 'remote',
    stages: ['voice'],
    // Raw REST uses only Content-Type and x-goog-api-key; it does not add Api-Revision.
    worksInBrowser: true,
    tagline: 'Multilingual speech generation with Google Gemini 3.8 TTS.',
    credentials: [
      {
        key: 'apiKey',
        label: 'API key',
        secret: true,
        required: true,
        help: 'Create a key in Google AI Studio. Enable the Gemini API and review your project quota and billing settings.',
      },
      {
        key: 'model',
        label: 'Model',
        secret: false,
        required: false,
        defaultValue: MODEL,
        placeholder: MODEL,
        help: 'Flash-Lite is the cost-efficient default. Choose Gemini 3.8 Flash for higher acoustic fidelity.',
      },
    ],
    dataSent:
      'Your script, selected Gemini TTS model and chosen voice are sent to Google. The API key is sent in the x-goog-api-key header. Google stores the interaction so an accepted result can be retrieved after a reload, and returns the generated WAV audio. Photos are not sent.',
    keyUrl: 'https://aistudio.google.com/apikey',
    docsUrl: 'https://ai.google.dev/gemini-api/docs/speech-generation',
  },

  check: (ctx) =>
    checked(async () => {
      const c = connect(ctx);
      const model = modelOf(ctx, c);
      await c.get(`/v1beta/models/${encodeURIComponent(model)}`);
      return 'The Gemini key and selected TTS model are accessible. This check does not generate audio or check your remaining quota.';
    }),

  notices: () => [
    'Gemini TTS may incur charges based on input and generated audio tokens. Check the selected model pricing and project quota before generating.',
    "Your script and selected voice are sent to Google. Interaction records may be stored under Google AI Studio data-retention policies.",
  ],

  voice,
};
