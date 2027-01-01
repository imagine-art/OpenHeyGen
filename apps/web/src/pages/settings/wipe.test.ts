// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { createStore, get, keys, set } from 'idb-keyval';
import { beforeEach, expect, test } from 'vitest';
import { openStore } from '@openheygen/studio-core';
import { localVoice } from '../../lib/voice/local.ts';
import { draftKey, jobLog, pendingJob, resultKey, saveDraft } from '../../modules/imagine/session.ts';
import { setUpBrowser } from '../../test/browser.ts';
import { wipeAll } from './wipe.ts';

const profiles = createStore('ov-local-voices', 'profiles');
const signal = new AbortController().signal;
const voices = () => localVoice.voice!.listVoices({ credentials: {}, signal });
const saveVoice = (id: string) => set(id, {
  voice: { id, name: 'My voice', language: 'en', owned: true },
  reference: new Blob(['my recording'], { type: 'audio/wav' }),
  consent: { ownVoice: true, grantedAt: 1 },
}, profiles);

beforeEach(() => setUpBrowser());

test('deleting all data removes recorded voices, and a new one can be saved afterwards', async () => {
  const store = await openStore('wipe-voices');
  await saveVoice('first');
  expect(await voices()).toHaveLength(1);

  await wipeAll(store);
  expect(await voices()).toEqual([]);
  expect(await keys(profiles)).toEqual([]);

  await saveVoice('second');
  expect((await voices()).map((v) => v.id)).toEqual(['second']);
});

test('deleting all data removes Model studio work, template choices and voice defaults', async () => {
  const store = await openStore('wipe-drafts');
  await saveDraft('model', { input: { prompt: 'A private idea', image: new Blob(['photo']) }, draftLength: '' });
  await set(resultKey('model'), { job: 'job', assets: ['asset'] });
  await jobLog('model', undefined, () => {}).sending();
  await set('template-choices:project', { name: 'Private name' });
  localStorage.setItem('voice-defaults-v1', JSON.stringify({ speed: 1.5 }));
  localStorage.setItem('another-app', 'kept');

  await wipeAll(store);

  expect(await get(draftKey('model'))).toBeUndefined();
  expect(await pendingJob()).toBeUndefined();
  expect(await keys()).toEqual([]);
  expect(localStorage.getItem('voice-defaults-v1')).toBeNull();
  expect(localStorage.getItem('another-app')).toBe('kept');
});
