import type { JobLog, VoiceRequest } from '@openheygen/contracts';
import { expect, it } from 'vitest';
import { geminiTts } from '../src/adapters/gemini-tts.ts';
import { context, failure, json, server, settle, useFastClock } from './helpers.ts';

useFastClock();

const API = 'https://generativelanguage.googleapis.com';
const KEY = 'SECRET-gem';
const MODEL = 'gemini-3.8-flash-lite-tts';
const INTERACTIONS = `${API}/v1beta/interactions`;
const JOB = 'v1_test123';
const JOB_URL = `${INTERACTIONS}/${JOB}`;

// A small but structurally valid WAV payload for the fake Gemini response.
const wavBytes = new Uint8Array(44 + 480);
const wavView = new DataView(wavBytes.buffer);
const writeAscii = (offset: number, value: string) => {
  for (let index = 0; index < value.length; index++) {
    wavView.setUint8(offset + index, value.charCodeAt(index));
  }
};
writeAscii(0, 'RIFF');
wavView.setUint32(4, 36 + 480, true);
writeAscii(8, 'WAVE');
writeAscii(12, 'fmt ');
wavView.setUint32(16, 16, true);
wavView.setUint16(20, 1, true);
wavView.setUint16(22, 1, true);
wavView.setUint32(24, 24_000, true);
wavView.setUint32(28, 48_000, true);
wavView.setUint16(32, 2, true);
wavView.setUint16(34, 16, true);
writeAscii(36, 'data');
wavView.setUint32(40, 480, true);
const wavBase64 = btoa(String.fromCharCode(...wavBytes));

const spoken = (id = JOB, status = 'completed') => json({
  id,
  status,
  steps: [
    {
      type: 'model_output',
      content: [{ type: 'audio', data: wavBase64 }],
    },
  ],
});

function trackJob(resume?: string) {
  const events: string[] = [];
  const job: JobLog = {
    ...(resume === undefined ? {} : { resume }),
    sending: async () => { events.push('sending'); },
    accepted: async (ticket) => { events.push(`accepted ${ticket}`); },
    over: async () => { events.push('over'); },
  };
  return { job, events };
}

function runWith(
  routes: Parameters<typeof server>[0],
  req: Partial<VoiceRequest> = {},
  creds: Record<string, string> = {},
  tracked?: ReturnType<typeof trackJob>,
) {
  const s = server(routes);
  const c = context(s.fetch, { apiKey: KEY, ...creds });
  if (tracked) c.ctx.job = tracked.job;
  return {
    ...s,
    ...c,
    run: geminiTts.voice!.speak(
      { text: 'Hi, you', voiceId: 'Kore', speed: 1, ...req },
      c.ctx,
    ),
  };
}

const say = (reply: Response | Error, req = {}, creds = {}, tracked?: ReturnType<typeof trackJob>) =>
  runWith({ [`POST ${INTERACTIONS}`]: reply }, req, creds, tracked);

it('has an honest voice-only manifest and a non-priced token estimate', () => {
  const manifest = geminiTts.manifest;
  expect(manifest.stages).toEqual(['voice']);
  expect(manifest.dataSent).toMatch(/script/i);
  expect(manifest.dataSent).toMatch(/voice/i);
  expect(manifest.dataSent).toMatch(/x-goog-api-key/i);
  expect(manifest.worksInBrowser).toBe(true);
  expect(geminiTts.talkingPhoto).toBeUndefined();
  expect(geminiTts.talkingPhoto?.usesMotion).toBeUndefined();
  expect(geminiTts.notices?.().length).toBeGreaterThan(0);
  expect(geminiTts.voice!.estimate({ text: 'Hello', voiceId: 'Kore', speed: 1 }).usd).toBeNull();
});

it('returns Gemini WAV audio and records the accepted interaction', async () => {
  const tracked = trackJob();
  const t = say(spoken(), {}, {}, tracked);
  const result = await t.run;

  expect(result.audio.type).toBe('audio/wav');
  expect(result.audio.size).toBe(wavBytes.length);
  expect(t.calls[0]!.method).toBe('POST');
  expect(t.calls[0]!.url).toBe(INTERACTIONS);
  expect(t.calls[0]!.headers.get('x-goog-api-key')).toBe(KEY);
  expect(t.calls[0]!.headers.has('api-revision')).toBe(false);
  expect(t.calls[0]!.body).toMatchObject({
    model: MODEL,
    input: [{
      type: 'user_input',
      content: [{ type: 'text', text: 'Hi, you' }],
    }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice: 'Kore' }] },
    store: true,
  });
  expect(tracked.events).toEqual(['sending', `accepted ${JOB}`]);
});

it('lists the prebuilt multilingual voices without a network request', async () => {
  const s = server({});
  const voices = await geminiTts.voice!.listVoices(context(s.fetch, {}).ctx);
  expect(voices.map((voice) => voice.id)).toContain('Kore');
  expect(voices).toHaveLength(30);
  expect(voices.every((voice) => voice.language === 'Multilingual')).toBe(true);
  expect(s.calls).toEqual([]);
});

it('refuses bad input and unsupported models before any paid request', async () => {
  for (const [req, creds] of [
    [{ text: '' }, {}],
    [{ text: 'x'.repeat(5001) }, {}],
    [{ speed: 2 }, {}],
    [{ voiceId: 'Nope' }, {}],
    [{}, { model: 'not-a-tts-model' }],
  ] as const) {
    const t = say(spoken(), req, creds);
    expect((await failure(t.run)).code).toBe('invalid-input');
    expect(t.calls).toEqual([]);
  }
});

it.each([
  [401, { error: { status: 'UNAUTHENTICATED', message: `Bad key ${KEY}` } }, 'auth'],
  [400, { error: { status: 'INVALID_ARGUMENT', message: 'Unsupported voice' } }, 'invalid-input'],
  [429, { error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } }, 'rate-limit'],
] as const)('maps Gemini HTTP %i to an actionable ProviderError', async (status, body, expected) => {
  const t = say(json(body, status, { 'Retry-After': '4' }));
  const error = await failure(t.run);
  expect(error.code).toBe(expected);
  expect(error.message).not.toContain(KEY);
  if (expected === 'rate-limit') expect(error.retryAfterSec).toBe(4);
});

it('checks the key and selected model with a GET, never generating audio', async () => {
  const s = server({
    [`GET ${API}/v1beta/models/`]: json({ name: `models/${MODEL}` }),
  });
  const result = await geminiTts.check(context(s.fetch, { apiKey: KEY }).ctx);
  expect(result.ok).toBe(true);
  expect(s.calls).toHaveLength(1);
  expect(s.calls[0]!.method).toBe('GET');
  expect(s.calls[0]!.url).toBe(`${API}/v1beta/models/${MODEL}`);
  expect(s.calls[0]!.url).not.toContain(KEY);
});

it('asks for a missing key before making any network request', async () => {
  const s = server({});
  const result = await geminiTts.check(context(s.fetch, {}).ctx);
  expect(result).toMatchObject({
    ok: false,
    message: expect.stringMatching(/^Add your/) as string,
  });
  expect(s.calls).toEqual([]);
});

it('keeps a lost submission recorded without inventing a ticket or resubmitting', async () => {
  const tracked = trackJob();
  const t = say(new TypeError('Failed to fetch'), {}, {}, tracked);
  const error = await failure(t.run);

  expect(error.code).toBe('network');
  expect(tracked.events).toEqual(['sending']);
  expect(t.to(`POST ${INTERACTIONS}`)).toHaveLength(1);
});

it('resumes an accepted interaction with GET and never starts another paid POST', async () => {
  const tracked = trackJob(JOB);
  const t = runWith({ [`GET ${JOB_URL}`]: spoken() }, {}, {}, tracked);
  const result = await t.run;

  expect(result.audio.type).toBe('audio/wav');
  expect(t.to(`GET ${JOB_URL}`)).toHaveLength(1);
  expect(t.to(`POST ${INTERACTIONS}`)).toEqual([]);
  expect(tracked.events).toEqual([]);
});

it('waits through a lost status connection and continues collecting the same accepted interaction', async () => {
  const tracked = trackJob();
  const t = runWith({
    [`POST ${INTERACTIONS}`]: json({ id: JOB, status: 'in_progress' }),
    [`GET ${JOB_URL}`]: (_call, nth) => nth === 1 ? new TypeError('Failed to fetch') : spoken(),
  }, {}, {}, tracked);
  const result = await settle(t.run);

  expect(result.audio.type).toBe('audio/wav');
  expect(t.to(`POST ${INTERACTIONS}`)).toHaveLength(1);
  expect(t.to(`GET ${JOB_URL}`)).toHaveLength(2);
  expect(tracked.events).toEqual(['sending', `accepted ${JOB}`]);
});

it('marks a missing saved interaction unconfirmed instead of submitting a replacement', async () => {
  const tracked = trackJob(JOB);
  const t = runWith({ [`GET ${JOB_URL}`]: json({ error: { message: 'Not found' } }, 404) }, {}, {}, tracked);
  const error = await failure(t.run);

  expect(error.code).toBe('unconfirmed');
  expect(tracked.events).toEqual(['over']);
  expect(t.to(`POST ${INTERACTIONS}`)).toEqual([]);
});

it('maps a failed interaction to an actionable error and closes the accepted job', async () => {
  const tracked = trackJob();

  const t = say(
    json({
      id: JOB,
      status: 'failed',
      errors: [{ code: 'INVALID_ARGUMENT', message: 'Unsupported voice' }],
    }),
    {},
    {},
    tracked,
  );

  const error = await failure(t.run);

  expect(error.code).toBe('invalid-input');
  expect(error.message).toContain('Unsupported voice');
  expect(tracked.events).toEqual(['sending', `accepted ${JOB}`, 'over']);

  expect(t.to(`POST ${INTERACTIONS}`)).toHaveLength(1);
  expect(t.to(`GET ${JOB_URL}`)).toEqual([]);
});

it('handles a cancelled interaction and closes the accepted job', async () => {
  const tracked = trackJob();

  const t = say(
    json({
      id: JOB,
      status: 'cancelled',
    }),
    {},
    {},
    tracked,
  );

  const error = await failure(t.run);

  expect(error.code).toBe('cancelled');
  expect(error.message).toMatch(/cancelled/i);
  expect(tracked.events).toEqual(['sending', `accepted ${JOB}`, 'over']);

  expect(t.to(`POST ${INTERACTIONS}`)).toHaveLength(1);
  expect(t.to(`GET ${JOB_URL}`)).toEqual([]);
});

it('rejects missing or malformed audio without submitting another paid request', async () => {
  const invalidReplies: unknown[] = [
    {
      id: JOB,
      status: 'completed',
      steps: [
        {
          type: 'model_output',
          content: [],
        },
      ],
    },
    {
      id: JOB,
      status: 'completed',
      steps: [
        {
          type: 'model_output',
          content: [{ type: 'audio', data: '%%%not-base64%%%' }],
        },
      ],
    },
  ];

  for (const reply of invalidReplies) {
    const tracked = trackJob();
    const t = say(json(reply), {}, {}, tracked);

    const error = await failure(t.run);

    expect(error.code).toBe('unknown');
    expect(error.message).toContain('no usable WAV audio');

    // The accepted interaction remains recorded for recovery.
    expect(tracked.events).toEqual(['sending', `accepted ${JOB}`]);

    // No duplicate paid request or unnecessary polling.
    expect(t.to(`POST ${INTERACTIONS}`)).toHaveLength(1);
    expect(t.to(`GET ${JOB_URL}`)).toEqual([]);
  }
});
