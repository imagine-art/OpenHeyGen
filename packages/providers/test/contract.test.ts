import type { ProviderAdapter } from '@openheygen/contracts';
import { describe, expect, it } from 'vitest';
import { STILL_PHOTO_ID, getProvider, providers, providersFor } from '../src/index.ts';
import { bytes, context, failure, json, server, useFastClock } from './helpers.ts';

useFastClock();
const IMPLEMENTS = { voice: 'voice', 'talking-photo': 'talkingPhoto', script: 'script', translate: 'translate', image: 'image' } as const;
const filled = (p: ProviderAdapter) => Object.fromEntries(p.manifest.credentials.map((f) => [f.key, f.defaultValue ?? 'SECRET-abc123']));

it('has unique ids and working lookups', () => {
  expect(new Set(providers.map((p) => p.manifest.id)).size).toBe(providers.length);
  expect(getProvider('nope')).toBeUndefined();
  expect(getProvider(STILL_PHOTO_ID)?.manifest.location).toBe('browser');
  expect(providersFor('talking-photo').map((p) => p.manifest.id)).toEqual(['still-photo', 'imagineart', 'local-runner', 'fal']);
  expect(providersFor('voice').map((p) => p.manifest.id)).toEqual(['browser-voice', 'local-runner', 'elevenlabs', 'gemini-tts', 'openai-compatible', 'fal']);
});

describe.each(providers.map((p) => [p.manifest.id, p] as const))('%s', (_id, p) => {
  const m = p.manifest;
  it('has a complete manifest', () => {
    for (const s of [m.id, m.name, m.tagline, m.dataSent]) expect(s.trim()).not.toBe('');
    expect(m.stages.length).toBeGreaterThan(0);
    for (const url of [m.keyUrl, m.docsUrl]) if (url) expect(url).toMatch(/^https:\/\//);
    expect(new Set(m.credentials.map((c) => c.key)).size).toBe(m.credentials.length);
    for (const c of m.credentials) {
      expect(c.label).not.toBe('');
      if (c.secret) expect(c.defaultValue).toBeUndefined();
      if (c.required) expect(c.help, `${c.key} needs help text`).toBeTruthy();
    }
    if (m.location === 'remote') expect(m.keyUrl).toBeTruthy();
    if (m.location === 'browser') expect(m.credentials).toEqual([]);
  });
  it('implements exactly the stages it lists', () => {
    for (const [stage, prop] of Object.entries(IMPLEMENTS)) expect(Boolean(p[prop]), stage).toBe(m.stages.includes(stage as keyof typeof IMPLEMENTS));
  });
  it('gives sane limits and estimates', () => {
    const list = [];
    if (p.voice) { expect(p.voice.maxChars).toBeGreaterThan(0); list.push(p.voice.estimate({ text: 'Hello there', voiceId: 'v', speed: 1 })); }
    if (p.image) list.push(p.image.estimate());
    if (p.talkingPhoto) {
      const t = p.talkingPhoto;
      expect(t.minSeconds).toBeGreaterThanOrEqual(0); expect(t.maxSeconds).toBeGreaterThan(t.minSeconds); expect(t.resolutions.length).toBeGreaterThan(0);
      for (const resolution of t.resolutions) {
        const [short, long] = [5, 50].map((durationSec) => t.estimate({ durationSec, resolution })) as [ReturnType<typeof t.estimate>, ReturnType<typeof t.estimate>];
        list.push(short, long);
        if (short.usd !== null && long.usd !== null) expect(long.usd).toBeGreaterThanOrEqual(short.usd);
      }
    }
    for (const e of list) { expect(e.note).not.toBe(''); if (e.usd !== null) { expect(Number.isFinite(e.usd)).toBe(true); expect(e.usd).toBeGreaterThanOrEqual(0); expect(e.usd).toBeLessThan(100); } }
  });
  if (m.location === 'browser') return;

  it('check only reads, and never puts a secret in a URL', async () => {
    const s = server({ 'GET ': json({ ok: true, data: [], voices: [], prices: [] }) });
    expect((await p.check(context(s.fetch, filled(p)).ctx)).ok).toBe(true);
    expect(s.calls.length).toBeGreaterThan(0);
    for (const c of s.calls) { expect(c.method).toBe('GET'); expect(c.url).not.toContain('SECRET'); }
  });
  it('check reports a bad key without repeating it', async () => {
    const s = server({ 'GET ': json({ error: { message: 'bad key SECRET-abc123' }, message: 'bad key SECRET-abc123', detail: 'bad key SECRET-abc123' }, 401) });
    const r = await p.check(context(s.fetch, filled(p)).ctx);
    expect(r.ok).toBe(false); expect(r.message).toMatch(/key|token/); expect(r.message).not.toContain('SECRET');
  });
  it('check explains a lost connection', async () => {
    const r = await p.check(context(server({ 'GET ': new TypeError('Failed to fetch') }).fetch, filled(p)).ctx);
    expect(r).toMatchObject({ ok: false }); expect(r.message).toMatch(/Could not reach/);
  });
  it('asks for a missing required key before any call', async () => {
    if (!m.credentials.some((c) => c.required)) return;
    const s = server({});
    expect(await p.check(context(s.fetch, {}).ctx)).toMatchObject({ ok: false, message: expect.stringMatching(/^Add your/) as string });
    expect(s.calls).toEqual([]);
  });
});

it('still photo refuses to pretend it can animate', async () => {
  const s = server({ 'GET ': bytes('video/mp4') });
  const run = getProvider(STILL_PHOTO_ID)!.talkingPhoto!.animate({ photo: new Blob(), audio: new Blob(), durationSec: 1, resolution: '480p' }, context(s.fetch, {}).ctx);
  expect((await failure(run)).code).toBe('unsupported');
  expect(s.calls).toEqual([]);
});
