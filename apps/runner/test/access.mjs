import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { connect } from 'node:net';
import { test } from 'node:test';
import { loadConfig, loadToken, normaliseOrigin } from '../src/config.mjs';
import { CSP, LIMITS } from '../src/server.mjs';
import { join, start, tempDir, TOKEN } from '../support/harness.mjs';

test('every API address needs the token', async (t) => {
  const { call } = await start(t);
  for (const [m, p] of [['GET', '/v1/health'], ['GET', '/v1/capabilities'], ['GET', '/v1/voices'], ['POST', '/v1/voice'], ['POST', '/v1/talking-photo'], ['GET', '/v1/jobs/x'], ['GET', '/v1/nothing']]) {
    const r = await call(m, p, { auth: false });
    assert.equal(r.status, 401, p); assert.equal(r.json.error.code, 'auth');
  }
  for (const a of [`Bearer ${TOKEN}x`, `Bearer ${TOKEN.slice(1)}`, 'Bearer ', TOKEN, `Basic ${TOKEN}`]) assert.equal((await call('GET', '/v1/health', { auth: false, headers: { authorization: a } })).status, 401, a);
  assert.deepEqual((await call('GET', '/v1/health')).json, { ok: true, version: '9.9.9' });
  assert.equal((await call('GET', `/v1/health?token=${TOKEN}`, { auth: false })).status, 401);
});

test('refuses other Host names, on files and API', async (t) => {
  const { call, port } = await start(t);
  for (const host of ['evil.example', `evil.example:${port}`, '127.0.0.1', `127.0.0.1:${port + 1}`, `localhost.evil.example:${port}`]) for (const path of ['/', '/v1/health']) assert.equal((await call('GET', path, { headers: { host } })).status, 403, host);
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`]) assert.equal((await call('GET', '/v1/health', { headers: { host } })).status, 200);
});

test('only listed origins may read replies', async (t) => {
  const { call, port } = await start(t, { allowOrigins: ['https://me.github.io'] });
  for (const origin of ['https://evil.example', 'null', 'http://me.github.io', 'https://me.github.io.evil.example', 'http://127.0.0.1:1']) {
    const r = await call('GET', '/v1/health', { headers: { origin } });
    assert.equal(r.status, 403, origin); assert.equal(r.headers['access-control-allow-origin'], undefined);
    assert.equal((await call('OPTIONS', '/v1/health', { auth: false, headers: { origin } })).status, 403);
  }
  for (const origin of ['https://me.github.io', `http://localhost:${port}`]) assert.equal((await call('GET', '/v1/health', { headers: { origin } })).headers['access-control-allow-origin'], origin);
  const denied = await call('GET', '/v1/health', { auth: false, headers: { origin: 'https://me.github.io' } });
  assert.equal(denied.headers['access-control-allow-origin'], 'https://me.github.io', 'the page must be able to read why it failed');
});

test('answers preflight without a token', async (t) => {
  const { call } = await start(t, { allowOrigins: ['https://me.github.io'] });
  const headers = { origin: 'https://me.github.io', 'access-control-request-method': 'POST' };
  const plain = await call('OPTIONS', '/v1/voice', { auth: false, headers });
  assert.equal(plain.status, 204); assert.match(plain.headers['access-control-allow-headers'], /authorization/);
  assert.equal(plain.headers['access-control-allow-private-network'], undefined);
  const old = await call('OPTIONS', '/v1/voice', { auth: false, headers: { ...headers, 'access-control-request-private-network': 'true' } });
  assert.equal(old.headers['access-control-allow-private-network'], 'true');
});

test('listens on this computer only', async (t) => {
  const { port, runner } = await start(t);
  assert.equal(runner.server.address().address, '127.0.0.1');
  const lan = Object.values(networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal);
  if (!lan) return t.skip('no other network address to try');
  const open = await new Promise((done) => { const s = connect({ host: lan.address, port, timeout: 1500 }); s.on('connect', () => { s.destroy(); done(true); }); s.on('error', () => done(false)); s.on('timeout', () => { s.destroy(); done(false); }); });
  assert.equal(open, false);
});

test('serves the page and nothing outside it', async (t) => {
  const { call, web } = await start(t);
  const home = await call('GET', '/', { auth: false });
  assert.equal(home.bytes.toString(), '<h1>page</h1>'); assert.equal(home.headers['content-security-policy'], CSP); assert.equal(home.headers['x-content-type-options'], 'nosniff');
  await writeFile(join(web,'module.mjs'), 'export default 1');
  await writeFile(join(web,'engine.wasm'), 'fixture');
  assert.match((await call('GET','/module.mjs',{auth:false})).headers['content-type'], /^text\/javascript/);
  assert.equal((await call('GET','/engine.wasm',{auth:false})).headers['content-type'], 'application/wasm');
  const webUrlPath = `/${web.replace(/^[\\/]+/, '').replaceAll('\\', '/')}/../secret.txt`;
  const escapePaths = ['/../secret.txt', '/assets/../../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/%2e%2e%2fsecret.txt', '/..%5csecret.txt', '/link.txt', '/.env', '/a%00b', '/%', '/assets', '//etc/passwd', webUrlPath];
  try {
    await symlink(join(web, '..', 'secret.txt'), join(web, 'link.txt'));
  } catch (e) {
    if (e?.code !== 'EPERM' || process.platform !== 'win32') throw e;
    const outside = join(web, '..', 'outside');
    await mkdir(outside, { recursive: true });
    await writeFile(join(outside, 'secret.txt'), 'secret');
    await symlink(outside, join(web, 'outside-link'), 'junction');
    escapePaths.push('/outside-link/secret.txt');
  }
  await writeFile(join(web, '.env'), 'x');
  for (const p of escapePaths) {
    const r = await call('GET', p, { auth: false });
    assert.equal(r.status, 404, p); assert.ok(!r.bytes.includes('secret"') && !r.bytes.toString().startsWith('secret'), p);
  }
  assert.equal((await call('POST', '/', { auth: false })).status, 405);
});

test('says what to do when the page is not built', async (t) => {
  const r = await (await start(t, { webRoot: join(await tempDir(t), 'nope') })).call('GET', '/', { auth: false });
  assert.equal(r.status, 503); assert.match(r.json.error.message, /npm run build/);
});

test('policy matches the static build', () => {
  const source = readFileSync(new URL('../../web/vite.config.ts', import.meta.url), 'utf8');
  const shared = [...source.matchAll(/"((?:default|script|worker|style|font|img|media|connect|object|base|form)-[^"]+)"/g)].map((m) => m[1]);
  assert.ok(shared.length > 5);
  assert.deepEqual(CSP.split('; ').filter((d) => !d.startsWith('frame-ancestors')), shared);
});

test('refuses bodies over the limit, declared or not', async (t) => {
  const { call } = await start(t); const body = Buffer.alloc(LIMITS.json + 1, 32);
  const headers = { 'content-type': 'application/json' };
  assert.equal((await call('POST', '/v1/voice', { headers: { ...headers, 'content-length': body.length }, body })).status, 413);
  assert.equal((await call('POST', '/v1/voice', { headers: { ...headers, 'transfer-encoding': 'chunked' }, body })).status, 413);
});

test('creates a private token once, and replaces it on request', async (t) => {
  const home = join(await tempDir(t), 'home');
  const first = loadToken(home);
  assert.match(first.token, /^[\w-]{43}$/); assert.equal(loadToken(home).token, first.token);
  if (process.platform !== 'win32') assert.equal(statSync(first.file).mode & 0o777, 0o600);
  assert.notEqual(loadToken(home, true).token, first.token);
  writeFileSync(first.file, 'short'); assert.throws(() => loadToken(home), /--new-token/);
});

test('tidies allowed origins and refuses broad ones', async (t) => {
  assert.equal(normaliseOrigin('https://Me.github.io/openheygen/'), 'https://me.github.io');
  for (const bad of ['*', 'https://*.github.io', 'http://me.github.io', 'me.github.io', 'null', 'file:///x']) assert.throws(() => normaliseOrigin(bad), undefined, bad);
  const env = { OPENHEYGEN_HOME: await tempDir(t) };
  writeFileSync(join(env.OPENHEYGEN_HOME, 'runner.json'), '{"allowOrigins":["https://a.example"]}');
  assert.deepEqual(loadConfig(['--allow-origin', 'https://b.example/x'], env).allowOrigins, ['https://a.example', 'https://b.example']);
  assert.equal(loadConfig([], env).port, 7717);
});

test('says which saved setting or plugin folder is wrong', async (t) => {
  const home = await tempDir(t); const env = { OPENHEYGEN_HOME: home };
  assert.equal(loadConfig(['--plugins', home], env).pluginRoots[1], home);
  const missing = join(home, 'nope');
  writeFileSync(join(home, 'a-file'), '');
  for (const folder of [missing, join(home, 'a-file')]) assert.throws(() => loadConfig(['--plugins', folder], env), (e) => e.message.includes(`no plugin folder at ${folder}`));
  writeFileSync(join(home, 'runner.json'), '{"allowOrigins":"https://a.example"}');
  assert.throws(() => loadConfig([], env), /"allowOrigins" in .*runner\.json must be a list/);
});
