import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { auditPackages, excludedModule } from './license-policy.mjs';

const read = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const json = file => JSON.parse(read(file));
const notices = read('apps/web/public/third-party-notices.txt');
const desktop = json('runtime/package-lock.json').packages;

test('browser and desktop lock entries meet policy, including transitive and worker code', () => {
  auditPackages(json('package-lock.json').packages, 'browser', notices);
  auditPackages(desktop, 'desktop');
  execFileSync(process.execPath, ['scripts/notices.mjs', '--check']);
});

test('reject unreviewed licences, missing credits and accidental inclusion of development tools', () => {
  const pkg = (license, dev = false) => ({ version: '1.33.0', license, dev });
  for (const license of ['GPL-3.0', 'MIT AND GPL-2.0', 'MPL-2.0', undefined]) {
    for (const target of ['browser', 'desktop']) {
      assert.throws(() => auditPackages({ 'node_modules/a/node_modules/b': pkg(license) }, target), /Review/);
    }
  }
  assert.throws(() => auditPackages({ 'node_modules/onnxruntime-common': pkg('MIT', true) }, 'browser'), /Missing/);
  assert.throws(() => auditPackages({ 'node_modules/lightningcss': pkg('MPL-2.0') }, 'browser'), /Review/);
  auditPackages({ 'node_modules/lightningcss': pkg('MPL-2.0', true) }, 'browser');
  auditPackages({ 'node_modules/onnxruntime-common': pkg('MIT', true) }, 'browser', 'onnxruntime-common 1.33.0 (MIT)\r\n');
  for (const name of ['lightningcss', 'archiver-node', 'unzipper-esm', 'mediabunny', 'guid-typescript', '@napi-rs/canvas']) {
    assert(excludedModule('import "' + name + '";'));
  }
  assert(!excludedModule('const canvas = require("@napi-rs/canvas");'));
});

test('desktop npm archives retain notices, including those missing from upstream packages', () => {
  const extras = {
    '@polka/url': 'lukeed', sirv: 'lukeed', 'gearhash-jit': 'gearhash-jit', robot3: 'robot3',
  };
  for (const [name, copy] of Object.entries(extras)) {
    const { version } = desktop['node_modules/' + name];
    assert(read('runtime/licenses/README.md').includes(name + ' ' + version));
    assert.match(read('runtime/licenses/' + copy + '.txt'), /Copyright[\s\S]*WARRANTIES/);
  }
  // Pages CI installs the workspace alone. The desktop release installs both trees.
  if (!existsSync('runtime/node_modules')) return;
  for (const [path, pkg] of Object.entries(desktop)) {
    if (!path || pkg.link || pkg.dev) continue;
    const folder = 'runtime/' + path;
    const installed = json(folder + '/package.json');
    assert.equal(installed.license, pkg.license, path);
    assert.equal(installed.version, pkg.version, path);
    assert(Object.hasOwn(extras, installed.name) || readdirSync(folder).some(file => /^licen[cs]e\b/i.test(file)), path);
  }
});

test('browser model revisions have recorded credits and default runner packs use reviewed weights', () => {
  const browser = [
    ['apps/web/src/lib/pixel/worker.js', 'AnticPan/mini-pixel-art', 'bd954d7888f863e37a6af8846bb523bf6aec214f', 'mini-pixel-art'],
    ['apps/web/src/lib/subject/subject-worker.js', 'nfa04/u2netp-onnx', '8e72726f035efc3d1918c96b020d536f2b69ba0c', 'u2net'],
    ['apps/web/src/lib/writer/model.js', 'HuggingFaceTB/SmolLM2-360M-Instruct', 'a10cc1512eabd3dde888204e902eca88bddb4951', 'smollm2'],
    ['apps/web/src/pages/common/language-models.ts', 'onnx-community/whisper-tiny', 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7', 'whisper'],
    ['apps/web/src/pages/common/language-models.ts', 'Xenova/opus-mt-en-es', '4b002a4c7edd54a7ced58877258b87f7efd3f892', 'opus-mt'],
    ['packages/providers/src/adapters/voice-files.ts', 'onnx-community/Kokoro-82M-v1.0-ONNX', '1939ad2a8e416c0acfeecc08a694d14ef25f2231', 'kokoro'],
  ];
  for (const [path, repo, revision, terms] of browser) {
    assert(read(path).includes(repo) && read(path).includes(revision), 'Review new model in ' + path);
    assert(notices.includes(read('scripts/licenses/' + terms + '.txt').replace(/[ \t]+$/gm, '').trim()), terms);
  }
  const reviewed = new Map([
    ['Comfy-Org/Z-Image-Turbo', '6fc90a3b1b653e935a0d175e260736de25b84df5'],
    ['Comfy-Org/Wan-2.1', 'ddc3310a3aea914622253a6ef0f14b114ef62f3d'],
    ['samuelchristlie/Wan2.1-VACE-1.3B-GGUF', '839f67aa27bb81ce7f0dc6005132d32df64e14df'],
    ['city96/umt5-xxl-encoder-gguf', 'b535255bee98c2b0a59ea7c0ae2dcd0c6657b3b7'],
  ]);
  const found = new Set();
  for (const name of readdirSync('runtime/workflows').filter(file => file.endsWith('.files.json'))) {
    const pack = json('runtime/workflows/' + name);
    assert.equal(pack.license, 'Apache-2.0', name);
    for (const file of pack.files) {
      const repo = file.repo ?? pack.repo;
      found.add(repo);
      assert(reviewed.has(repo), 'Review model terms for ' + repo);
      assert.equal(file.revision ?? pack.revision, reviewed.get(repo), repo);
      assert.match(file.sha, /^[0-9a-f]{64}$/);
    }
  }
  assert.deepEqual(found, new Set(reviewed.keys()));
  const assets = readdirSync('apps/web/public', { recursive: true });
  assert.deepEqual(assets.filter(path => /\.(?:gguf|onnx|safetensors|ckpt|pt|pth)$/i.test(path)), []);
});

test('sample images use the recorded model and bundled narration and video match credited originals', () => {
  const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
  const images = json('docs/showcase-images.json');
  assert.equal(images.length, 28);
  for (const image of images) {
    assert(image.model && image.prompt, image.path);
    assert.equal(digest(image.path), image.sha256, image.path);
  }
  assert.equal(digest('apps/web/public/showcase/speech.wav'), digest('docs/local-runs/speech.wav'));
  const clip = json('docs/showcase-video.json');
  assert(clip.model && clip.prompt && clip.picture.prompt && clip.voice.text, clip.path);
  assert.equal(digest(clip.path), clip.sha256, clip.path);
});

test('the optional notebook identifies restricted choices separately from the default and retains workflow terms', () => {
  const notebook = json('runtime/Studio-Colab.ipynb');
  const cells = notebook.cells.map(cell => cell.source.join(''));
  const chooser = cells.find(cell => cell.includes('tasks = json.loads('));
  const line = chooser.match(/^tasks = json\.loads\((.*)\)$/m)[1];
  const tasks = JSON.parse(JSON.parse(line));
  assert.match(chooser, /^model = "Z-Image Turbo"/m);
  assert.deepEqual(Object.fromEntries(Object.entries(tasks).map(([name, task]) => [name, task.licence])), {
    'Z-Image Turbo': 'Apache-2.0',
    'SDXL Base 1.0': 'Open RAIL++-M (use restrictions)',
    'Real-ESRGAN x4+': 'BSD-3-Clause',
    'Wan 2.2 TI2V 5B': 'Apache-2.0',
    'FLUX.1 schnell': 'Apache-2.0',
  });
  assert(cells.join('\n').includes(read('runtime/workflows/LICENSE-Fuobe.txt').trim()));
});
