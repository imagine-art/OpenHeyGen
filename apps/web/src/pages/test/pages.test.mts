import 'fake-indexeddb/auto';
import type { Avatar, Project } from '@openheygen/contracts';
import { checkReferences, hasConsent, openStore, references, sceneInputHash, type StudioStore } from '@openheygen/studio-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { consentFrom, NO_CONSENT } from '../avatars/consent.tsx';
import { fileName, relativeTime } from '../common/format.ts';
import { deleteForEver, draftProject, duplicateProject, isReady, projectAssetIds, removeUnusedAssets, removeVideoFiles } from '../common/projects.ts';
import { chunkSentences, parseScript, titleFrom } from '../common/script-text.ts';
import { exportProject, importProject, parseProjectFile } from '../projects/project-file.ts';
import { templates } from '../templates-data.ts';
import { projectFromTemplate } from '../templates/build.ts';
import { translatedCopy } from '../translate/copy.ts';

let store: StudioStore; let n = 0;
beforeEach(async () => { store = await openStore(`pages-${n++}`); });

async function sample(from: StudioStore): Promise<{ project: Project; avatar: Avatar }> {
  const photo = await from.addAsset({ kind: 'image', name: 'photo', blob: new Blob([new Uint8Array(100_000).map((_, i) => i % 251)], { type: 'image/png' }) });
  const audio = await from.addAsset({ kind: 'audio', name: 'voice', blob: new Blob(['abc'], { type: 'audio/mpeg' }) });
  const avatar: Avatar = { id: 'person', name: 'Sam', photoAssetId: photo.id, consent: { basis: 'self', attestedAt: 5 }, createdAt: 1 };
  await from.avatars.put(avatar);
  const project = draftProject({ title: 'Round trip', scripts: ['Hello there.'], avatarId: avatar.id, voice: { providerId: 'p', voiceId: 'v', name: 'V', speed: 1, volume: 1 } });
  const scene = project.scenes[0]!;
  scene.take = { inputHash: await sceneInputHash(scene, '480p', 'x'), segments: [{ audioAssetId: audio.id, videoAssetId: null, durationSec: 1 }], words: [{ text: 'Hello', start: 0, end: 0.5 }], durationSec: 1, createdAt: 2, talkingPhotoProviderId: 'x' };
  await from.projects.put(project);
  return { project, avatar };
}
const edit = async (change: (file: any) => void) => { const { project } = await sample(store); const file = JSON.parse(await (await exportProject(store, project)).text()); change(file); return JSON.stringify(file); };

describe('project files', () => {
  it('moves a project to another browser without its consent', async () => {
    const { project, avatar } = await sample(store); const other = await openStore(`other-${n}`);
    const { project: got, unconfirmed } = await importProject(other, await (await exportProject(store, project)).text());
    expect(got.id).not.toBe(project.id);
    expect(unconfirmed).toHaveLength(1);
    const person = (await other.avatars.get(got.scenes[0]!.avatarId!))!;
    expect(hasConsent(person)).toBe(false);
    const [a, b] = [await store.assets.get(avatar.photoAssetId), await other.assets.get(person.photoAssetId)];
    expect(new Uint8Array(await b!.blob.arrayBuffer())).toEqual(new Uint8Array(await a!.blob.arrayBuffer()));
    expect(await isReady(got)).toBe(true);
    for (const id of projectAssetIds(got)) expect(await other.assets.get(id)).toBeDefined();
  });
  it('never exports the consent record', async () => {
    const text = await edit((f) => { f.project.aiLabel = false; });
    expect(text).not.toContain('attestedAt');
    expect(parseProjectFile(text).project.aiLabel).toBe(false);
    const { project } = await sample(store);
    const rec = await store.addAsset({ kind: 'audio', name: 'rec', blob: new Blob(['abc'], { type: 'audio/wav' }) });
    project.scenes[0]!.audioAssetId = rec.id;
    project.scenes[0]!.captionTiming = { durationSec: 1, ranges: [{ start: 0.1, end: 0.9 }] };
    const exported = await (await exportProject(store, project)).text();
    expect(exported).not.toContain('attestedAt');
    const other = await openStore(`other-audio-${n}`);
    const { project: imported } = await importProject(other, exported);
    expect(imported.scenes[0]!.captionTiming).toEqual(project.scenes[0]!.captionTiming);
    const damaged = JSON.parse(exported);
    damaged.project.scenes[0].captionTiming.ranges[0].end = 2;
    expect(() => parseProjectFile(JSON.stringify(damaged))).toThrow(/caption range/);
  });
  it('keeps a confirmed avatar when its photo is identical, and never replaces it otherwise', async () => {
    const text = await edit(() => undefined);
    expect((await importProject(store, text)).unconfirmed).toHaveLength(0);
    const file = JSON.parse(text); const before = (await store.avatars.get('person'))!;
    file.assets.find((a: { kind: string }) => a.kind === 'image').data = btoa('another face');
    const { project, unconfirmed } = await importProject(store, JSON.stringify(file));
    expect(unconfirmed).toHaveLength(1);
    expect(project.scenes[0]!.avatarId).not.toBe('person');
    expect(await store.avatars.get('person')).toEqual(before);
    expect((await store.assets.get(before.photoAssetId))!.blob.size).toBe(100_000);
  });
  it('rejects damaged or hostile files and stores nothing', async () => {
    const cases: Array<(f: any) => void> = [
      (f) => { f.project.scenes[0].layout.x = 'left'; }, (f) => { f.project.scenes[0].background = { kind: 'video' }; }, (f) => { f.project.aspect = '4:3'; }, (f) => { f.project.scenes = []; },
      (f) => { f.assets[0].type = 'image/svg+xml'; }, (f) => { f.assets.pop(); f.assets.pop(); }, (f) => { f.assets[0].data = '***'; }, (f) => { f.project.schemaVersion = 0; }, (f) => { f.format = 'other'; },
      (f) => { f.version = 99; }, (f) => { f.project.scenes[0].avatarId = 'nobody'; }, (f) => { f.assets.push(f.assets[0]); },
    ];
    for (const [i, change] of cases.entries()) {
      const text = await edit(change); const target = await openStore(`bad-${n}-${i}`);
      await expect(importProject(target, text), `case ${i}`).rejects.toThrow(/project file|damaged|newer version/);
      expect([...await target.assets.list(), ...await target.avatars.list(), ...await target.projects.list()]).toEqual([]);
    }
    expect(() => parseProjectFile('not json')).toThrow(/not a project file/);
  });
  it('drops unknown fields', async () => { const parsed = parseProjectFile(await edit((f) => { f.project.extra = 1; f.project.scenes[0].extra = 1; })); expect(JSON.stringify(parsed.project)).not.toContain('extra'); });
  it('exports a project whose avatar was deleted', async () => {
    const { project, avatar } = await sample(store); await store.avatars.remove(avatar.id);
    const { project: got } = await importProject(store, await (await exportProject(store, project)).text());
    expect(got.scenes[0]!.avatarId).toBeNull();
  });
});

describe('projects', () => {
  it('removes only assets nothing else uses', async () => {
    const { project } = await sample(store); const copy = duplicateProject(project); await store.projects.put(copy); const ids = projectAssetIds(project);
    await store.projects.remove(project.id); await removeUnusedAssets(store, ids);
    expect(await store.assets.get(ids[0]!)).toBeDefined();
    await store.projects.remove(copy.id); await removeUnusedAssets(store, ids);
    expect(await store.assets.get(ids[0]!)).toBeUndefined();
    expect(await store.assets.list()).toHaveLength(1);
  });
  it('keeps the recording a saved video needs until that video is deleted too', async () => {
    const { project } = await sample(store);
    const consent = { basis: 'self' as const, attestedAt: 5, derivatives: true };
    const original = { ...await store.addAsset({ kind: 'audio', name: 'my voice', blob: new Blob(['voice']) }), consent };
    const cleaned = { ...await store.addAsset({ kind: 'audio', name: 'my clean voice', blob: new Blob(['clean']) }), consent: { ...consent, derivedFrom: original.id }, ownerId: project.id };
    await store.assets.put({ ...original, ownerId: project.id }); await store.assets.put(cleaned);
    const file = await store.addAsset({ kind: 'video', name: 'film', blob: new Blob(['film']) });
    project.scenes[0]!.audioAssetId = cleaned.id;
    await store.projects.put({ ...project, trashedAt: 1 });
    const video = { id: 'film', projectId: project.id, assetId: file.id, title: 'Film', mimeType: 'video/webm', durationSec: 1, createdAt: 1, permissions: { ...references(project), avatars: [] } };
    await store.exports.put(video);
    await deleteForEver(store, [project.id]);
    expect(await store.projects.get(project.id)).toBeUndefined();
    await expect(checkReferences(store, video.permissions)).resolves.toBeUndefined();
    await store.exports.remove(video.id); await removeVideoFiles(store, video);
    for (const { id } of [original, cleaned, file]) expect(await store.assets.get(id)).toBeUndefined();
  });
  it('is ready only while takes match', async () => { const { project } = await sample(store); expect(await isReady(project)).toBe(true); project.scenes[0]!.script = 'Changed.'; expect(await isReady(project)).toBe(false); });
  it('clears takes and recordings in a translated copy', async () => {
    const { project } = await sample(store); const s = project.scenes[0]!; s.audioAssetId = 'recording';
    const copy = translatedCopy(project, 'French', { [s.id]: 'Bonjour.' }, null);
    expect(copy.id).not.toBe(project.id);
    expect(copy.scenes[0]).toMatchObject({ script: 'Bonjour.', take: null, audioAssetId: null, avatarId: 'person', voice: { voiceId: 'v' } });
    expect(s.take).not.toBeNull();
  });
  it('keeps each scene speed and volume when the copy gets a new voice', async () => {
    const { project } = await sample(store); const s = project.scenes[0]!; s.voice = { ...s.voice!, speed: 1.4, volume: 0.5 };
    const voice = { providerId: 'p', voiceId: 'new', name: 'New', speed: 1, volume: 1 };
    expect(translatedCopy(project, 'French', {}, voice).scenes[0]!.voice).toEqual({ ...voice, speed: 1.4, volume: 0.5 });
  });
});

describe('templates', () => {
  it('has at least six, each inside the frame and clear of the captions', () => {
    expect(templates.length).toBeGreaterThanOrEqual(6);
    expect(new Set(templates.map((t) => t.id)).size).toBe(templates.length);
    for (const t of templates) for (const e of projectFromTemplate(t).scenes.flatMap((s) => s.elements)) {
      expect(e.from).toBeLessThan(e.to);
      if (e.type === 'text') { expect(e.x + e.w, `${t.id} ${e.text}`).toBeLessThanOrEqual(1); expect(e.y + e.h, `${t.id} ${e.text}`).toBeLessThanOrEqual(0.77); }
    }
  });
});

describe('scripts', () => {
  it('starts a scene at each blank line', () => expect(parseScript('One\nstill one.\r\n\r\n\r\nTwo.')).toEqual(['One still one.', 'Two.']));
  it('reads subtitles without times, numbers or tags', () => expect(parseScript('WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\n<i>Hello</i>\nthere.\n\n2\n00:00:03.000 --> 00:00:04.000\nBye.', 'a.vtt')).toEqual(['Hello there. Bye.']));
  it('leaves out Markdown headings', () => expect(parseScript('# Title\nIntro **bold**.\n\n---\n\n- Point', 'a.md')).toEqual(['Intro bold.', 'Point']));
  it('splits long text between sentences', () => expect(chunkSentences('One two three. Four five six. Seven.', 6)).toEqual(['One two three. Four five six.', 'Seven.']));
  it('never splits a number or address between scenes', () => {
    expect(chunkSentences('One two. Sales rose 3.5 percent.', 5)).toEqual(['One two.', 'Sales rose 3.5 percent.']);
    expect(chunkSentences('Read it now. Go to example.com today.', 5)).toEqual(['Read it now.', 'Go to example.com today.']);
  });
  it('keeps every character when splitting', () => expect(chunkSentences('Wait. ...and then?! "Yes." 好。对！')).toEqual(['Wait. ...and then?! "Yes." 好。对！']));
  it('splits full-width sentences that have no spaces', () => expect(chunkSentences('好。对！', 1)).toEqual(['好。', '对！']));
  it('counts the words of a script written without spaces', () => {
    const sentence = '今天天气很好，我们去公园散步。';
    const scenes = chunkSentences(sentence.repeat(30));
    expect(scenes.length).toBeGreaterThan(1);
    expect(scenes.join('')).toBe(sentence.repeat(30));
    expect(scenes.every((scene) => scene.endsWith('。'))).toBe(true);
    const subtitles = Array.from({ length: 30 }, (_, i) => `00:${10 + i}.000 --> 00:${11 + i}.000\n${sentence}`);
    expect(parseScript(subtitles.join('\n\n'), 'a.vtt').length).toBeGreaterThan(1);
  });
  it.each([
    ['English', 'The river is wide and the boats are slow today. ', '.'],
    ['Urdu', 'یہ دریا بہت چوڑا ہے اور کشتیاں آہستہ چلتی ہیں۔ ', '۔'],
    ['Urdu without spaces after the mark', 'یہ دریا بہت چوڑا ہے اور کشتیاں آہستہ چلتی ہیں۔', '۔'],
    ['Arabic questions', 'هل النهر واسع والقوارب بطيئة في هذا اليوم الجميل؟ ', '؟'],
    ['Hindi', 'यह नदी बहुत चौड़ी है और नावें धीरे चलती हैं। ', '।'],
    ['Hindi verse', 'यह नदी बहुत चौड़ी है और नावें धीरे चलती हैं॥ ', '॥'],
  ])('divides a long subtitle into scenes at sentence ends: %s', (_name, sentence, mark) => {
    const text = sentence.repeat(30).trim();
    const scenes = parseScript(`1\n00:00:00,000 --> 00:05:00,000\n${text}`, 'a.srt');
    expect(scenes.length).toBeGreaterThanOrEqual(4);
    expect(scenes.every((scene) => scene.endsWith(mark))).toBe(true);
    expect(scenes.join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));
  });
  it('keeps closing quotes with an Urdu, Arabic or Hindi sentence', () => {
    expect(chunkSentences('اس نے کہا ”چلو۔” پھر وہ گیا۔', 4)).toEqual(['اس نے کہا ”چلو۔”', 'پھر وہ گیا۔']);
    expect(chunkSentences('قال «هل نذهب؟» ثم خرج.', 3)).toEqual(['قال «هل نذهب؟»', 'ثم خرج.']);
    expect(chunkSentences('उसने कहा "चलो।" फिर वह गया।', 3)).toEqual(['उसने कहा "चलो।"', 'फिर वह गया।']);
  });
  it('divides mixed languages, and keeps runs of marks together', () => {
    expect(chunkSentences('Hello there. یہ کیا ہے؟! चलो। 好。', 1)).toEqual(['Hello there.', 'یہ کیا ہے؟!', 'चलो।', '好。']);
    expect(chunkSentences('۔؟।॥', 1)).toEqual(['۔؟।॥']);
  });
  it('never splits a number at an Urdu or full-width full stop', () => {
    // The scene limit falls inside the number, so a break at its mark would show.
    for (const number of ['3۔5', '۳۔۵']) expect(chunkSentences(`قیمت ${number}`, 1)).toEqual([`قیمت ${number}`]);
    expect(chunkSentences('یہ 2024۔ پھر چلو۔', 2)).toEqual(['یہ 2024۔', 'پھر چلو۔']);
    expect(chunkSentences('製品Ｎｏ．１です。', 2)).toEqual(['製品Ｎｏ．１です。']);
  });
  it('reads subtitle character codes as characters', () => {
    expect(parseScript('WEBVTT\n\n00:01.000 --> 00:02.000\nTom &amp; Jerry&nbsp;&#39;live&#x27; &lt;now&gt; &unknown;', 'a.vtt')).toEqual(["Tom & Jerry 'live' <now> &unknown;"]);
  });
  it('reads the words of Markdown links, not their addresses', () => {
    expect(parseScript('See [our guide](https://example.com/a_(b)) today. ![logo](logo.png)', 'a.md')).toEqual(['See our guide today.']);
  });
  it('makes a title', () => { expect(titleFrom('  Hello there, everyone.\nMore')).toBe('Hello there, everyone'); expect(titleFrom('')).toBe('Untitled Video'); });
  it('leaves the last mark out of an Urdu, Arabic or Hindi title', () => {
    expect(titleFrom('آج موسم اچھا ہے۔')).toBe('آج موسم اچھا ہے');
    expect(titleFrom('كيف حالك؟')).toBe('كيف حالك');
    expect(titleFrom('आज मौसम अच्छा है।')).toBe('आज मौसम अच्छा है');
    expect(titleFrom('۔؟')).toBe('Untitled Video');
  });
});

it('needs a choice and a tick for consent', () => {
  expect(consentFrom(NO_CONSENT)).toBeNull(); expect(consentFrom({ basis: 'self', ticked: false, note: '' })).toBeNull();
  expect(consentFrom({ basis: 'self', ticked: true, note: '' })).toMatchObject({ basis: 'self' });
});
it('keeps every letter of a title in the download name', () => {
  for (const title of ['हिन्दी', 'বাংলা', 'ภาษาที่ดี', 'می\u200cروم', 'ශ්\u200dරී', 'Cafe\u0301']) expect(fileName(title, 'srt')).toBe(`${title}.srt`);
  expect(fileName(`${'a'.repeat(79)}𠮷野`, 'mp4')).toBe(`${'a'.repeat(79)}𠮷.mp4`);
});
it('never says 60 minutes, 24 hours or 7 days ago', () => {
  const ago = (seconds: number) => relativeTime(0, seconds * 1000);
  expect([59, 60, 3590, 3600, 86_000, 86_400, 600_000, 604_800].map(ago)).toEqual(['just now', '1 minute ago', '59 minutes ago', '1 hour ago', '23 hours ago', 'yesterday', '6 days ago', 'last week']);
});
it('formats names and times', () => { expect(fileName('My / video: 1', 'mp4')).toBe('My-video-1.mp4'); expect(relativeTime(0, 7_200_000)).toBe('2 hours ago'); });
