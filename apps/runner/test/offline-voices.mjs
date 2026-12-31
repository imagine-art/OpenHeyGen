import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { floats, untar, unzip } from '../plugins/kokoro/archives.mjs';
import { fromArpabet } from '../plugins/kokoro/guess.mjs';
import { downloads, setup } from '../plugins/kokoro/setup.mjs';
import { parts, Reader, stressed } from '../plugins/kokoro/sounds.mjs';
import { CODES, speak, trim, wav } from '../plugins/kokoro/speak.mjs';
import { SPELL, Unreadable, write } from '../plugins/kokoro/words.mjs';
import { loadPlugins, validateManifest } from '../src/plugins.mjs';
import { existsSync, join, plugin, start, tempDir } from '../support/harness.mjs';

const PLUGIN = join(import.meta.dirname, '../plugins/kokoro');
const says = (script, words) => assert.equal(write(script).join(' | ').replaceAll(SPELL, '^'), words, script);

test('writes numbers, money, dates and times in words', () => {
  says('Dr. Smith paid $1,234.56 for 3 laptops on Dec 26, 2026.', 'Doctor Smith paid one thousand two hundred thirty four dollars and fifty six cents for three laptops on December twenty sixth, twenty twenty six.');
  says('$5-$10, $2.5M, £3 billion, €20k, $1, $0.01, £0.05 and ₹2 crore', 'five to ten dollars, two point five million dollars, three billion pounds, twenty thousand euros, one dollar, one cent, five pence and two crore rupees');
  says('0, 007, 1,000,000 and 3.14', 'zero, zero zero seven, one million and three point one four');
  says('1905, 2000, 2009, 1900 and the 1990s', 'nineteen oh five, two thousand, two thousand nine, nineteen hundred and the nineteen nineties');
  says('1st, 22nd, 40th, May 4th, 26 December', 'first, twenty second, fortieth, May fourth, twenty sixth of December');
  says('2026-12-26 but 7/8/2026', 'December twenty sixth, twenty twenty six but seven slash eight slash twenty twenty six');
  says('We open at 9 a.m. daily. Close at 5:05 p.m. Then rest until 14:30.', 'We open at nine ^AM daily. Close at five oh five ^PM. Then rest until fourteen thirty.');
  says('Call +1 555-123-4567.', 'Call plus one, five five five, one two three, four five six seven.');
  says('Export 16:9 or 9:16 at 1080p, but meet at 9:16.', 'Export sixteen by nine or nine by sixteen at ten eighty ^P, but meet at nine sixteen.');
  says('-5°C, 1/2 cup, 2½ cups, 10–20%, 5 km/h, 1 kg, 16 GB, $15/month', 'minus five degrees Celsius, one half cup, two and a half cups, ten to twenty percent, five kilometers per hour, one kilogram, sixteen gigabytes, fifteen dollars per month');
});

test('reads mixed fractions, seconds, versions and short telephone numbers the way they are said', () => {
  says('Add 1 1/2 cups and 2 3/4 spoons, not 1/2 or 10 / 2.', 'Add one and a half cups and two and three quarters spoons, not one half or ten over two.');
  says('Wait 30s, 45s, 10s or 1m 20s, then 2m 5s.', 'Wait thirty seconds, forty five seconds, ten seconds or one minute twenty seconds, then two minutes five seconds.');
  says("The 80s, the 1990s, her 30s and an iPhone 5s", 'The eighties, the nineteen nineties, her thirties and an iPhone five s');
  says('Call 555-1234 or call us at 555-9876.', 'Call five five five, one two three four or call us at five five five, nine eight seven six.');
  says('Write 500-1500 words.', 'Write five hundred to fifteen hundred words.');
  says('Get v2.0.1 or v3.5 for $.50 or £.05', 'Get version two point zero point one or version three point five for fifty cents or five pence');
  says('60 miles/hour, 5 m/s, 1 m/s, a 50/50 split', 'sixty miles per hour, five meters per second, one meter per second, a fifty fifty split');
});

test('keeps the sense of a dash beside a number', () => {
  says('3-5pm, 9am-5pm, 10:00-12:00, 10:15 - 11:45', "three to five ^PM, nine ^AM to five ^PM, ten o'clock to twelve o'clock, ten fifteen to eleven forty five");
  says('May 4-6, Dec. 26–28, 5kg-10kg, 1995-2009', 'May fourth to sixth, December twenty sixth to twenty eighth, five kilograms to ten kilograms, nineteen ninety five to two thousand nine');
  says('5 - 3 = 2, -$5, COVID-19, F-16', 'five minus three equals two, minus five dollars, COVID nineteen, F sixteen');
  says('5$, S$5, US$1, 100 000 users', 'five dollars, ^S five dollars, ^US one dollar, one hundred thousand users');
});

test('writes signs, addresses and short forms in words', () => {
  says('Visit https://www.imagine.art/open-hey or mail hi@imagine.art.', 'Visit imagine dot art slash open dash hey or mail hi at imagine dot art.');
  says('Node.js, C++, R&D, #1, #Tag, 50% + 3 = x', 'Node dot js, ^C plus plus, R and D, number one, hashtag Tag, fifty percent plus three equals x');
  says('The U.S. economy, e.g. jazz, i.e. music, etc. St. Mary on Main St.', 'The ^US economy, for example, jazz, that is, music, et cetera. Saint Mary on Main Street');
  says('World War II and Chapter IV, 3 < 5', 'World War two and Chapter four, three less than five');
});

test('leaves out only what is not speech', () => {
  says('Great job 🎉👍🏽 team 👨‍👩‍👧, 1️⃣ first. **Bold** and *soft*', 'Great job team, one first. Bold and soft');
  says('# Title\n- one item\n- two\nFirst line\ncontinues here.\r\n\r\nNext', 'Title | one item | two | First line continues here. | Next');
  assert.deepEqual(write('🎉 ... — !'), []);
});

test('refuses what it cannot say, and names it', () => {
  for (const [script, part] of [['Say میرا نام now', 'میرا'], ['Привет world', 'Привет'], ['漢字', '漢字'], ['x ⊕ y', '⊕'], ['٣ items', '٣']]) {
    assert.throws(() => write(script), (e) => e instanceof Unreadable && e.part === part && e.message.includes(part), script);
  }
});

// A few words are enough here. The real dictionaries are downloaded, not kept in the repository.
const gold = {
  the: 'ðə', end: 'ˈɛnd', start: 'stˈɑɹt', wait: 'wˈAt', stop: 'stˈɑp', hello: 'həlˈO', box: 'bˈɑks', party: 'pˈɑɹɾi', need: 'nˈid', voice: 'vˈYs', over: 'ˈOvəɹ', open: 'ˈOpᵊn', hey: 'hˈA', to: 'tu', used: { DEFAULT: 'jˈuzd', VBD: 'jˈust' }, cafe: 'kæfˈA',
  read: { DEFAULT: 'ɹˈid', VBD: 'ɹˈɛd', VBN: 'ɹˈɛd' }, live: { DEFAULT: 'lˈIv', VERB: 'lˈɪv' }, record: { DEFAULT: 'ɹˈɛkəɹd', VERB: 'ɹəkˈɔɹd' }, US: { DEFAULT: 'ˌʌs', NOUN: null }, us: 'ˌʌs', S: 'ˈɛs', U: 'jˈu', M: 'ˈɛm', T: 'tˈi', H: 'ˈAʧ', L: 'ˈɛl', A: 'ˈA', a: 'ɐ',
};
/** Stands in for the part-of-speech tagger: the test says what each word is. */
const tagger = (kinds) => (text) => ({ json: () => [{ terms: [...text.matchAll(/[\p{L}']+/gu)].map((m) => ({ text: m[0], tags: [kinds[m[0]]].flat().filter(Boolean), offset: { start: m.index } })) }] });
const reader = (kinds = {}, british = false) => new Reader({ gold, silver: {}, british, tagger: tagger(kinds), guess: () => ['K', 'AH0', 'T', 'IY1'] });
const sounds = (script, kinds, british) => reader(kinds, british).read(script).join(' | ');

test('finds words, their endings and the sound that comes next', () => {
  assert.equal(sounds('The end. The start'), 'ði ˈɛnd. ðə stˈɑɹt.');
  assert.equal(sounds('waiting waited waits boxes parties stopped needed'), 'wˈATɪŋ wˈATᵻd wˈAts bˈɑksᵻz pˈɑɹTiz stˈɑpt nˈidᵻd.');
  assert.equal(sounds('waiting boxes', {}, true), 'wˈAtɪŋ bˈɑksɪz.');
  assert.equal(sounds('voiceover OpenHey café HTML US', { US: 'Noun' }), 'vˈYsˌOvəɹ ˈOpᵊnhˌA kæfˈA ˌAʧtˌiˌɛmˈɛl jˌuˈɛs.');
  assert.equal(sounds('used to end'), 'jˈust tʊ ˈɛnd.'); assert.equal(sounds('to a box. a'), 'tʊ ɐ bˈɑks. ˈA.');
  assert.equal(sounds('“hello,” (hello) "hello"'), '“həlˈO,” (həlˈO) “həlˈO”');
});

test('picks between words that are written the same', () => {
  assert.equal(sounds('We live to read', { live: 'Verb', read: 'Verb' }).includes('lˈɪv tə ɹˈid'), true);
  assert.equal(sounds('a live record', { live: 'Adjective', record: 'Noun' }), 'ɐ lˈIv ɹˈɛkəɹd.');
  assert.match(sounds('US record', { US: 'Noun', record: 'Verb' }), /ɹəkˈɔɹd/);
});

test('guesses unknown words instead of skipping them', () => {
  assert.equal(sounds('Zzab hello'), 'kətˈi həlˈO.');
  assert.equal(fromArpabet(['P', 'AA1', 'R', 'T', 'ER0'], true), 'pˈɑːtə');
  assert.equal(fromArpabet(['W', 'AO1', 'T', 'ER0'], false), 'wˈɔɾəɹ');
  assert.equal(stressed('ðæt', 2), 'ðˈæt'); assert.equal(stressed('ˌʌp', 2), 'ˈʌp'); assert.equal(stressed('həlˈO', -1), 'həlˌO');
});

test('cuts long scripts without losing a sound', () => {
  const long = 'hˈɛlO wˈɜɹld, '.repeat(200); const spaced = `${'wˈɜɹld. '.repeat(90)}${long}${'a'.repeat(1200)}`;
  const cut = parts(spaced);
  assert.ok(cut.every((p) => p.length <= 500 && p === p.trim()));
  assert.equal(cut.join('').replace(/\s/g, ''), spaced.replace(/\s/g, ''));
  assert.deepEqual(parts('… . '), []);
});

test('makes a WAV that never clips, and notices silence', () => {
  const b = wav([Float32Array.of(0, 1.96, -1.96), new Float32Array(2)]);
  assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWAVE'); assert.equal(b.length, 44 + 10); assert.equal(b.readUInt32LE(24), 24000);
  assert.equal(b.readInt16LE(46), Math.round(0.98 * 32767)); assert.equal(b.readInt16LE(48), -Math.round(0.98 * 32767)); assert.equal(b.readUInt32LE(40), 10);
  const loud = new Float32Array(24000).fill(0.5, 10000, 14000);
  assert.equal(trim(loud, 5, 1).length, 4000 + 2 * 1200 - 1);
  assert.equal(trim(new Float32Array(24000), 5, 1), null); assert.equal(trim(loud, 400, 1), null); assert.equal(trim(Float32Array.of(NaN), 1, 1), null);
});

/** Small archives made by hand, so the readers are tested without a download. */
function zipOf(files) {
  const local = []; const list = []; let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const n = Buffer.from(name); const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50); head.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50); entry.writeUInt32LE(body.length, 20); entry.writeUInt32LE(body.length, 24); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(at, 42);
    local.push(head, n, body); list.push(entry, n); at += 30 + n.length + body.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(list.length / 2, 10); end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, ...list, end]);
}
function tarOf(files) {
  const out = [];
  for (const [name, body] of Object.entries(files)) {
    const head = Buffer.alloc(512); head.write(`package/${name}`); head.write(body.length.toString(8).padStart(11, '0'), 124); head.write('0', 156);
    out.push(head, body, Buffer.alloc((512 - body.length % 512) % 512));
  }
  return gzipSync(Buffer.concat([...out, Buffer.alloc(1024)]));
}
const sha = (b) => createHash('sha256').update(b).digest('hex');

test('unpacks the archives', () => {
  assert.equal(unzip(zipOf({ a: Buffer.from('one'), 'b/c': Buffer.from('two') }), (n) => n === 'b/c')['b/c'].toString(), 'two');
  assert.deepEqual(Object.keys(untar(tarOf({ 'x.js': Buffer.from('1'), 'y/z.js': Buffer.alloc(600) }))), ['x.js', 'y/z.js']);
  assert.throws(() => unzip(Buffer.from('nope')), /not a zip/); assert.throws(() => floats(Buffer.from('nope, nope')), /not a NumPy/);
});

test('sets up only from the exact files, and only when all are there', async (t) => {
  const pluginDir = await tempDir(t); const tar = tarOf({ 'lib.js': Buffer.from('code') }); const said = []; const asked = [];
  const good = { 'http://x.test/m': Buffer.from('model'), 'http://x.test/t': tar };
  const list = [{ to: 'm.bin', url: 'http://x.test/m', size: 5, sha256: sha(good['http://x.test/m']) }, { to: 't.tgz', url: 'http://x.test/t', size: tar.length, sha256: sha(tar), take: (b) => untar(b) }]; const checked = [];
  const run = (replies, over = {}) => setup({ pluginDir, list, space: 1, platform: 'linux', arch: 'x64', check: (folder) => { checked.push(folder); }, say: (s) => said.push(s), fetch: async (u) => { asked.push(u); const r = replies[u]; if (!r) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }); return new Response(r); }, ...over });
  const ready = () => existsSync(join(pluginDir, 'files', 'ready.json'));

  await assert.rejects(run({ ...good, 'http://x.test/t': Buffer.from('evil') }), /not the file we expected/); assert.equal(ready(), false);
  await assert.rejects(run({ ...good, 'http://x.test/t': Buffer.alloc(tar.length + 1) }), /more than expected/); assert.equal(ready(), false);
  asked.length = 0;
  await assert.rejects(run({}), /ENOTFOUND.*Check your connection/); assert.deepEqual(asked, ['http://x.test/t'], 'a finished download is used again');
  await assert.rejects(run(good, { space: Number.MAX_SAFE_INTEGER }), /free disk space/);
  await assert.rejects(run(good, { platform: 'darwin', arch: 'x64' }), /do not run on this kind of computer/);
  await assert.rejects(run(good, { check: () => { throw new Error('no runtime'); } }), /no runtime/); assert.equal(ready(), false, 'not ready until a voice has spoken');
  const held = join(pluginDir, 'files.partial', 'setup.lock');
  await writeFile(held, String(process.pid)); await assert.rejects(run(good), /already being set up in another window/); assert.equal(existsSync(held), true);
  await writeFile(held, '999999999');     // left behind by a setup that was closed
  await run(good);
  assert.equal(ready(), true); assert.equal(checked.length, 1); assert.equal(await readFile(join(pluginDir, 'files', 'lib.js'), 'utf8'), 'code'); assert.equal(existsSync(join(pluginDir, 'files.partial')), false);
  asked.length = 0; await run({}); assert.deepEqual(asked, []); assert.match(said.at(-1), /already set up/); assert.equal(checked.length, 2);

  // Missing, cut short, or changed without a new size: each is noticed and repaired.
  for (const harm of [(f) => rm(f), (f) => writeFile(f, 'mo'), (f) => writeFile(f, 'MODEL')]) {
    const file = join(pluginDir, 'files', 'm.bin'); await harm(file); said.length = 0;
    asked.length = 0; await run(good); assert.match(said[0], /^Checking/); assert.match(said[1], /missing or damaged/); assert.equal(await readFile(file, 'utf8'), 'model');
    assert.deepEqual(asked, ['http://x.test/m'], 'only the damaged part is downloaded again');
  }
});

test('keeps word boundaries marked by zero-width spaces', () => {
  says('one\u200btwo', 'one two');
});

test('restores the previous files when activating a repair fails', async (t) => {
  const pluginDir = await tempDir(t);
  const file = join(pluginDir, 'files', 'm.bin');
  const model = Buffer.from('model');
  const options = {
    pluginDir, space: 1, platform: 'linux', arch: 'x64',
    list: [{ to: 'm.bin', url: 'http://x.test/m', size: model.length, sha256: sha(model) }],
    check: () => {}, say: () => {}, fetch: async () => new Response(model),
  };
  await setup(options);
  const marker = join(pluginDir, 'files', 'ready.json');
  const ready = await readFile(marker, 'utf8');
  await writeFile(file, 'MODEL');

  // Removing the staged folder after validation causes activation to fail with ENOENT.
  await assert.rejects(setup({ ...options, check: (folder) => rm(folder, { recursive: true }) }), { code: 'ENOENT' });
  assert.equal(await readFile(marker, 'utf8'), ready);
  assert.equal(await readFile(file, 'utf8'), 'MODEL');

  await setup({ ...options, fetch: () => assert.fail('the completed download should be reused') });
  assert.deepEqual(await readFile(file), model);
});


test('every download is fixed and checked', () => {
  for (const d of downloads('win32', 'x64')) { assert.match(d.sha256, /^[0-9a-f]{64}$/); assert.match(d.url, /^https:\/\//); assert.ok(d.size > 0); assert.doesNotMatch(d.url, /\/(main|master|latest)\//); }
});

test('the runner says how to add the voices, and offers them once they are there', async (t) => {
  const manifest = JSON.parse(await readFile(join(PLUGIN, 'plugin.json'), 'utf8'));
  assert.deepEqual(validateManifest(manifest), []); assert.equal(new Set(manifest.voices.map((v) => v.id)).size, 28);
  const root = await tempDir(t); const copy = join(root, 'kokoro');
  await cp(PLUGIN, copy, { recursive: true, filter: (path) => !/[\\/]files(\.partial)?$/.test(path) });
  const found = () => loadPlugins([root]);
  const before = await found();
  assert.equal(before.plugins.length, 0); assert.match(before.skipped[0].why[0], /not set up yet.*npm run voices/);
  await mkdir(join(copy, 'files')); const ready = join(copy, 'files', 'ready.json');
  await writeFile(ready, JSON.stringify({ files: { 'model.onnx': { size: 5 } } }));
  assert.match((await found()).skipped[0].why[0], /missing or damaged.*npm run voices/);
  await writeFile(ready, JSON.stringify({ files: {} }));
  const after = await found();
  assert.equal(after.plugins[0].voices.length, 28); assert.deepEqual(after.warnings, []);

  // A failure shows the sentence from plugin.json, and nothing that the program printed.
  const s = await start(t, { plugins: after.plugins });
  const failed = await s.speak({ text: 'a private line', voiceId: 'kokoro:af_heart' });
  assert.equal(failed.status, 502); assert.equal(failed.json.error.message, manifest.run.failureMessages[1]);
});

test('every way to fail has a sentence for the person', async () => {
  const { run } = JSON.parse(await readFile(join(PLUGIN, 'plugin.json'), 'utf8'));
  assert.deepEqual(Object.keys(run.failureMessages).map(Number), [1, ...Object.values(CODES)]);
});

test('a helper left running does not hold up the result', async (t) => {
  const code = `import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs'; import { dirname } from 'node:path';
    // Not in the job folder: Windows cannot remove a folder that a program runs in.
    spawn(process.execPath, ['-e', 'setTimeout(() => {}, 6000)'], { detached: true, cwd: dirname(process.execPath), stdio: ['ignore', 'ignore', 'inherit'] }).unref();
    writeFileSync(process.argv[3], 'RIFF0000WAVEfmt 0000');`;
  const s = await start(t, { plugins: [await plugin(await tempDir(t), { id: 'helper', stage: 'voice' }, code)] }); const began = Date.now();
  assert.equal((await s.speak({ text: 'hi', voiceId: 'helper:one' })).status, 200); assert.ok(Date.now() - began < 4000);
});

test('a repair is ready at once while a voice still uses the old files', async (t) => {
  const pluginDir = await tempDir(t); const body = Buffer.from('model'); const said = []; let busy = false;
  // Windows cannot delete a program file that is running. This stands in for that.
  const remove = async (folder) => { if (busy && /old-\d+$/.test(folder)) { said.push('kept'); throw Object.assign(new Error('in use'), { code: 'EPERM' }); } await rm(folder, { recursive: true, force: true }); };
  const run = () => setup({ pluginDir, list: [{ to: 'm.bin', url: 'http://x.test/m', size: 5, sha256: sha(body) }], space: 1, platform: 'win32', arch: 'x64', check: () => {}, say: (s) => said.push(s), fetch: async () => new Response(body), remove });
  const file = join(pluginDir, 'files', 'm.bin'); const left = () => existsSync(join(pluginDir, 'files.partial'));
  await run(); assert.equal(left(), false);
  busy = true;
  for (let i = 0; i < 2; i++) {     // the second repair meets what the first one left behind
    await writeFile(file, 'other'); said.length = 0; await run();
    assert.equal(await readFile(file, 'utf8'), 'model'); assert.equal(left(), true);
    assert.ok(said.findIndex((s) => s.startsWith('Ready')) < said.lastIndexOf('kept'), said.join(' | ')); assert.ok(said.some((s) => s.startsWith('Ready')));
  }
  await run(); assert.equal(left(), true);
  busy = false; await run(); assert.equal(left(), false, 'a later run clears the rest');
});

test('a voice with missing files says how to repair them', async (t) => {
  const files = await tempDir(t); const hello = { voice: 'af_heart', speed: 1, text: 'Hello', files };
  await assert.rejects(speak(hello), /not set up.*npm run voices/);
  await writeFile(join(files, 'ready.json'), JSON.stringify({ files: { 'model.onnx': { size: 5 } } }));
  await assert.rejects(speak(hello), /missing or damaged.*npm run voices/);
});

test('the real voices speak', { skip: !existsSync(join(PLUGIN, 'files', 'ready.json')) && 'run npm run voices first' }, async (t) => {
  const { plugins } = await loadPlugins([join(PLUGIN, '..')]);
  const s = await start(t, { plugins });
  const seconds = async (body) => { const r = await s.speak({ text: 'This is a short test of the voice, on 26 December 2026.', ...body }); assert.equal(r.status, 200, r.bytes.toString().slice(0, 300)); assert.equal(r.bytes.toString('latin1', 8, 12), 'WAVE'); return (r.bytes.length - 44) / 48000; };
  const normal = await seconds({ voiceId: 'kokoro:af_heart' }); assert.ok(normal > 3 && normal < 8, String(normal));
  assert.ok(await seconds({ voiceId: 'kokoro:bm_george', speed: 2 }) < normal * 0.75);
  const refused = await s.speak({ text: 'Say میرا now', voiceId: 'kokoro:af_heart' });
  assert.equal(refused.status, 502); assert.match(refused.json.error.message, /read English/); assert.doesNotMatch(refused.json.error.message, /میرا/);
  assert.match((await s.speak({ text: '…', voiceId: 'kokoro:af_heart' })).json.error.message, /no words/);
});
