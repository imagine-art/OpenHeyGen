import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { auditPackages, excludedModule } from './license-policy.mjs';
import { timelineNotices } from './timeline-notices.mjs';

const lf = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const lock = json('package-lock.json').packages;
const manifest = json('apps/web/package.json');
const transformers = '@huggingface/transformers';
const version = manifest.devDependencies[transformers];
assert.equal(version, lock['node_modules/' + transformers].version, 'Pin the browser Transformers dependency to the lockfile version.');

const native = /(?:^|\/)(?:sharp|@img\/sharp-[^/]+|onnxruntime-node)(?:\/|$)/;

const dist = process.argv[2] || 'apps/web/dist';
const notices = lf(join(dist, 'third-party-notices.txt'));
assert(notices.includes(transformers + ' ' + version + ' (Apache-2.0)'), 'Missing browser Transformers notice.');
assert(notices.includes('Free for personal and commercial use (https://avataaars.com/)'), 'Missing Avataaars design terms.');
assert(notices.includes('Florian Körner') && /# Code[\s\S]{0,120}MIT License/.test(notices), 'Missing DiceBear source licence.');
assert(notices.includes('Microsoft Corporation') && notices.includes('onnxruntime-web'), 'Missing ONNX Runtime notice.');

for (const [name, entry] of Object.entries(lock)) {
  if (!name.endsWith('/onnxruntime-common')) continue;
  assert(entry.license === 'MIT' && notices.includes('onnxruntime-common ' + entry.version + ' (MIT)'), 'Missing ONNX Runtime Common notice.');
}
const revision = '8d85527a010e294a26b274749f74294b2a32cec5';
const upstream = 'https://github.com/microsoft/onnxruntime/blob/' + revision + '/ThirdPartyNotices.txt';
const expected = '143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3';
const original = lf('scripts/licenses/onnxruntime-third-party.txt');
assert.equal(createHash('sha256').update(original, 'utf8').digest('hex'), expected, 'Unexpected ONNX Runtime consolidated notice.');
assert(notices.includes(upstream + '\n\n' + original), 'Missing ONNX Runtime consolidated notice.');
assert(notices === lf('apps/web/public/third-party-notices.txt'), 'The shipped credits differ from the reviewed browser notices.');
auditPackages(lock, 'browser', notices);
auditPackages(json('runtime/package-lock.json').packages, 'desktop');

const files = readdirSync(dist, { recursive: true }).map(name => name.replaceAll('\\', '/'));
let speech = false;
let writing = false;
const nodeOnly = /libvips|@img\/sharp-|transformers\.node\.[cm]js|node_modules\/sharp\/|["'](?:onnxruntime-node|sharp)(?:\/|["'])/i;
for (const name of files) {
  assert(!native.test(name) && !/\.(?:node|dll|dylib|so)(?:\.\d+)*$/i.test(name), 'Native Node library in the website: ' + name);
  assert(!/\.(?:gguf|onnx|safetensors|ckpt|pt|pth)$/i.test(name), 'Unexpected model weights in the website: ' + name);
  if (!/\.m?js$/.test(name)) continue;
  const source = readFileSync(join(dist, name), 'utf8');
  assert(!nodeOnly.test(source), 'Unexpected Node-only import in ' + name);
  const timeline = name.startsWith('timeline/');
  assert(!excludedModule(source, { timeline }), 'Unexpected development or excluded browser dependency in ' + name);
  if (timeline) continue;
  if (name.includes('transcribe-worker') && source.includes('whisper-tiny')) speech = true;
  if (name.includes('worker-') && source.includes('SmolLM2-360M')) writing = true;
}
assert(speech && writing, 'Expected both the transcription and writing workers in the website.');
// FreeCut has its own lock and generates its own notices. Its unmodified
// MPL dependency is allowed only in this separately built editor.
const timelineCredits = lf(join(dist, 'timeline', 'notices.txt'));
assert(/\bFreeCut\b/i.test(timelineCredits) && /MIT License/i.test(timelineCredits), 'Missing FreeCut licence.');
assert(/Mozilla Public License/i.test(timelineCredits) &&
  /https:\/\/(?:github\.com\/Vanilagy|registry\.npmjs\.org|www\.npmjs\.com\/package)\/mediabunny\b/i.test(timelineCredits),
  'Missing Mediabunny licence or source link.');
assert(timelineCredits === timelineNotices(), 'The shipped timeline credits differ from the locked licences.');
console.log('Browser distribution verified. Both workers and their credits are present. Node-only Sharp and ONNX dependencies are excluded.');
