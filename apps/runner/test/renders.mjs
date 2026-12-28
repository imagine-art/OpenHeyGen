import assert from 'node:assert/strict';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { findBrowser } from '../src/browser.mjs';
import { isAlive, join, MP4, start, tempDir, until } from '../support/harness.mjs';

const skip = process.platform === 'win32' && 'the stand-in browser is a script with a #! line';
/** Stands in for Chrome: reads the start page it is given, then does what `code` says with the render's own address. */
async function browser(t, code) {
  const root = await tempDir(t); const path = join(root, 'browser.mjs'); const log = join(root, 'log');
  await writeFile(path, `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url'; import { setTimeout as sleep } from 'node:timers/promises';
const args = process.argv.slice(2); const file = fileURLToPath(args.at(-1)); const log = (x) => appendFileSync(${JSON.stringify(log)}, JSON.stringify(x) + '\\n');
const url = new URL(/replace\\("(.*)"\\)/.exec(readFileSync(file, 'utf8'))[1]); const ticket = url.hash.split('ticket=')[1];
const work = (part, options) => fetch(url.origin + '/v1/render-work/' + ticket + '/' + part, options); const post = (part, body) => work(part, { method: 'POST', body });
const video = Buffer.from('${MP4.toString('base64')}', 'base64'); const forever = () => new Promise(() => setInterval(() => {}, 1000));
log({ pid: process.pid, file, args, ticket });
${code}`);
  await chmod(path, 0o755);
  return { path, log: async () => existsSync(log) ? (await readFile(log, 'utf8')).trim().split('\n').map((l) => JSON.parse(l)) : [] };
}
const FILE = JSON.stringify({ format: 'a project' });
const send = (s, { consent = 'self', key, body = FILE, type = 'application/json', ...rest } = {}) => s.call('POST', `/v1/renders${consent ? `?consent=${consent}` : ''}`, { headers: { 'content-type': type, ...(key ? { 'idempotency-key': key } : {}) }, body, ...rest });
const ended = (s, id) => until(async () => { const j = await s.status(id); return ['done', 'failed'].includes(j.status) && j; });
const uploads = () => readdirSync(tmpdir()).filter((n) => n.startsWith(`openheygen-runner-${process.pid}-`)).flatMap((n) => readdirSync(join(tmpdir(), n))).filter((n) => n.startsWith('upload-'));

test('makes a video from a project file, and keeps the secret out of the arguments', { skip }, async (t) => {
  const b = await browser(t, `const got = await work('project'); log({ text: await got.text(), consent: got.headers.get('openheygen-consent'), again: (await work('project')).status });
await post('progress', '{"progress":0.5}'); await sleep(300); await post('video', video); await forever();`);
  const s = await start(t, { browser: b.path }); const made = await send(s, { consent: 'permission' });
  assert.equal(made.status, 202); const { id } = made.json;
  await until(async () => (await s.status(id)).progress === 0.5);
  assert.equal((await ended(s, id)).status, 'done');
  const video = await s.call('GET', `/v1/jobs/${id}/result`); assert.equal(video.headers['content-type'], 'video/mp4'); assert.deepEqual(video.bytes, MP4);
  const [first, second] = await b.log();
  assert.deepEqual(second, { text: FILE, consent: 'permission', again: 409 });
  assert.ok(first.args.includes('--headless=new')); assert.ok(!first.args.join(' ').includes(first.ticket));
  assert.ok(!isAlive(first.pid)); assert.ok(!existsSync(first.file));
  // The ticket ends with the render, and never opens anything else.
  assert.equal((await s.call('GET', `/v1/render-work/${first.ticket}/project`, { auth: false })).status, 404);
  assert.equal((await s.call('GET', '/v1/voices', { auth: false, headers: { authorization: `Bearer ${first.ticket}` } })).status, 401);
  assert.deepEqual(uploads(), []);
});

test('refuses what it cannot use, before opening a browser', { skip }, async (t) => {
  const b = await browser(t, 'await forever();'); const s = await start(t, { browser: b.path });
  assert.equal((await send(s, { auth: false })).status, 401);
  for (const consent of [null, 'yes', '']) { const r = await send(s, { consent }); assert.equal(r.status, 400); assert.equal(r.json.error.code, 'no-consent'); }
  assert.equal((await send(s, { type: 'text/plain' })).status, 415); assert.equal((await send(s, { body: '' })).status, 400); assert.equal((await send(s, { key: 'has space' })).status, 400);
  assert.equal((await send(s, { headers: { 'content-type': 'application/json', 'content-length': String(400 * 1024 * 1024) }, body: undefined })).status, 413);
  assert.deepEqual(await b.log(), []); assert.deepEqual(uploads(), []);
  const none = await start(t, { browser: '/no/such/browser' }); const r = await send(none); assert.equal(r.status, 501); assert.match(r.json.error.message, /Install Chrome or Edge/);
});

test('a repeated request with the same key makes one video', { skip }, async (t) => {
  const b = await browser(t, `const text = await (await work('project')).text(); if (text.includes('bad')) await post('error', '{"message":"Scene 1 is not generated yet."}'); else await post('video', video); await forever();`);
  const s = await start(t, { browser: b.path });
  const same = await Promise.all([1, 2, 3].map(() => send(s, { key: 'k' }))); const ids = new Set(same.map((r) => r.json.id)); assert.equal(ids.size, 1);
  const [id] = ids; await ended(s, id); assert.equal((await send(s, { key: 'k' })).json.id, id); assert.equal((await b.log()).length, 1);
  for (const other of [{ body: '{"other":1}' }, { consent: 'synthetic' }]) { const r = await send(s, { key: 'k', ...other }); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'key-reused'); }
  await s.call('DELETE', `/v1/jobs/${id}`); assert.notEqual((await send(s, { key: 'k' })).json.id, id);
  // A video that failed can be asked for again.
  const failed = (await send(s, { key: 'f', body: '{"bad":1}' })).json.id; const job = await ended(s, failed); assert.equal(job.error, 'Scene 1 is not generated yet.');
  assert.notEqual((await send(s, { key: 'f', body: '{"bad":1}' })).json.id, failed);
});

test('makes one at a time, says when to come back, and cancels', { skip }, async (t) => {
  const b = await browser(t, 'await forever();'); const s = await start(t, { browser: b.path });
  const ids = []; for (let i = 0; i < 6; i++) { const r = await send(s, { key: `k${i}` }); assert.equal(r.status, 202); ids.push(r.json.id); await until(async () => (await s.status(ids[0])).status === 'running'); }
  const full = await send(s); assert.equal(full.status, 429); assert.equal(full.headers['retry-after'], '30');
  assert.equal((await send(s, { key: 'k3' })).json.id, ids[3]);
  await until(async () => (await b.log()).length === 1); const [{ pid, file }] = await b.log(); assert.equal(uploads().length, 5);
  for (const id of ids.slice(1)) assert.equal((await s.call('DELETE', `/v1/jobs/${id}`)).status, 204);
  await until(() => uploads().length === 0);
  await s.call('DELETE', `/v1/jobs/${ids[0]}`); await until(() => !isAlive(pid)); await until(() => !existsSync(join(file, '..')));
  assert.equal((await b.log()).length, 1);
});

test('a browser that closes, stops or sends something else fails the job', { skip }, async (t) => {
  for (const [code, message, options] of [['process.exit(0);', /closed before/], ['await forever();', /stopped making progress/, { stallMs: 2000 }], [`await post('video', 'not a video'); await forever();`, /did not return a video/]]) {
    const b = await browser(t, code); const s = await start(t, { browser: b.path, ...options });
    const job = await ended(s, (await send(s)).json.id); assert.equal(job.status, 'failed'); assert.match(job.error, message);
    const [{ pid, file }] = await b.log(); await until(() => !isAlive(pid)); await until(() => !existsSync(join(file, '..')));
  }
});

test('finds an installed browser, and never swaps the one that was chosen', { skip }, async (t) => {
  const root = await tempDir(t); const path = join(root, 'chromium'); await writeFile(path, ''); assert.equal(findBrowser(null, { PATH: root }, 'linux'), null);
  await chmod(path, 0o755); assert.equal(findBrowser(null, { PATH: `/none:${root}` }, 'linux'), path); assert.equal(findBrowser('/no/such', { PATH: root }, 'linux'), null); assert.equal(findBrowser(path, {}, 'darwin'), path);
});
