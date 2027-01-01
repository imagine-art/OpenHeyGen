/** Writes the licences of everything bundled into the page. With --check it only fails when the file is out of date. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const OUT = 'apps/web/public/third-party-notices.txt';
/** What ends up in the built page. Build and test tools are not shipped, so they are not listed. */
const bundled = ['img-comparison-slider','@met4citizen/talkinghead','three','@casl/ability','@ucast/core','@ucast/js','@ucast/mongo','@ucast/mongo2js','signalsmith-stretch','react', 'react-dom', 'scheduler', 'lucide-react', '@fontsource-variable/albert-sans', '@fontsource-variable/outfit', 'driver.js', 'fflate', 'i18next', 'mustache', 'use-undo', 'idb-keyval', 'zod', 'read-excel-file', 'write-excel-file', 'saxen', 'worker-f', '@dagrejs/graphlib', 'fuse.js', 'pdfjs-dist', '@dicebear/core', '@dicebear/avataaars', 'mp4-muxer','webm-muxer','mp4box','pica','papaparse','glur','multimath','@huggingface/transformers','@huggingface/jinja','@huggingface/tokenizers','onnxruntime-web','@sapphi-red/speex-preprocess-wasm', 'minisearch','@tweenjs/tween.js','uqr','parse5','entities'];
const slidePackages = ['pptxgenjs', 'reveal.js'];
const known = new Set([...bundled, ...slidePackages]);
for (const [name] of Object.entries(JSON.parse(readFileSync('apps/web/package.json', 'utf8')).dependencies ?? {}).concat(Object.entries(JSON.parse(readFileSync('packages/ui-theme/package.json', 'utf8')).dependencies ?? {}),Object.entries(JSON.parse(readFileSync('packages/studio-core/package.json','utf8')).dependencies ?? {})))
  if (!name.startsWith('@openheygen/') && !known.has(name)) { console.error(`Add ${name} to scripts/notices.mjs, because it is shipped in the page.`); process.exit(1); }

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages;
const special = new Map([
  ['idb-keyval', 'node_modules/idb-keyval/LICENCE'],
  ['driver.js', 'node_modules/driver.js/license'],
  ['minisearch', 'node_modules/minisearch/LICENSE.txt'],
  ['signalsmith-stretch', 'scripts/licenses/signalsmith-stretch.txt'],
  ['img-comparison-slider', 'scripts/licenses/img-comparison-slider.txt'],
  ['@sapphi-red/speex-preprocess-wasm', 'scripts/licenses/speex.txt'],
  ['onnxruntime-web', 'scripts/licenses/onnxruntime.txt'],
]);
function heading(name) {
  const { license, version } = lock['node_modules/' + name];
  const installed = JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8'));
  if (version !== installed.version || license !== installed.license) {
    throw Error('Reinstall locked dependencies before updating notices for ' + name);
  }
  return `${name} ${version} (${license})`;
}
function licence(name) {
  const file = special.get(name) ?? `node_modules/${name}/LICENSE`;
  return readFileSync(file, 'utf8').replaceAll('\r\n', '\n').replace(/[ \t]+$/gm, '').trim();
}
const parts = bundled.map((name) => {
  const notice = name.startsWith('@ucast/') ? readFileSync(`node_modules/${name}/NOTICE`, 'utf8').trim() + '\n\n' : '';
  return `${heading(name)}\n\n${notice}${licence(name)}\n`;
});
// Includes the upstream commits and notices of the code bundled into each distribution.
const slideNotices = readFileSync('apps/web/src/pages/slides/NOTICES.txt', 'utf8').replace(/\r\n/g, '\n').trim();
for (const name of slidePackages) {
  const {version} = JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8'));
  if (!slideNotices.includes(`${name} ${version} (MIT)`)) throw Error(`Refresh the source and licence for ${name} ${version} in slides/NOTICES.txt`);
}
parts.push(slideNotices+'\n');
// Include the JS dependencies of the prebuilt ONNX browser entry as well
// as Microsoft's native notices. Group only byte-equivalent licence texts.
const helpers = Object.keys(lock).filter(path => path.startsWith('node_modules/@protobufjs/'))
  .map(path => path.slice('node_modules/'.length));
for (const names of [['flatbuffers', 'long'], ['platform'], ['protobufjs'], helpers]) {
  const credits = new Map();
  for (const name of names) {
    const terms = licence(name);
    if (!credits.has(terms)) credits.set(terms, []);
    credits.get(terms).push(heading(name));
  }
  for (const [terms, titles] of credits) parts.push(titles.join('\n') + '\n\n' + terms + '\n');
}
for (const [name,notice] of [
  ['Whisper Tiny, https://github.com/openai/whisper (MIT). Model card https://huggingface.co/openai/whisper-tiny (Apache-2.0). ONNX conversion https://huggingface.co/onnx-community/whisper-tiny','whisper'],
  ['English to Spanish translation model, Helsinki-NLP/opus-mt-en-es (Apache-2.0), converted by Xenova','opus-mt'],
  ['OpenFal media export adapter (adapted), Apache-2.0','openfal'],
  ['OpenFal subject worker (adapted), including rembg preprocessing (MIT), https://github.com/danielgatis/rembg','rembg'],
  ['U²-Net by Xuebin Qin and contributors (Apache-2.0) via https://huggingface.co/nfa04/u2netp-onnx','u2net'],
  ['OpenHiggsfield browser-studio speech worker (adapted), Kokoro-82M and its English token vocabulary (Apache-2.0)','kokoro'],
  ['Hugging Face SmolLM2-360M-Instruct (Apache-2.0), local writing model','smollm2'],
  ['AnticPan mini-pixel-art (MIT), local ONNX sampling and model weights','mini-pixel-art'],
  ['CMUdict pronunciation dictionary, Carnegie Mellon University, revision 74790861','cmudict'],
  ['massless by Chuck Crawley (MIT), adapted model download and verification code','massless'],
]) parts.push(name+'\n\n'+readFileSync('scripts/licenses/'+notice+'.txt','utf8').replace(/[ \t]+$/gm,'').trim()+'\n');

// These adapters, media and model notices live with the files that use them.
// Keep their original copies as well as a copy in the credits linked from Settings.
for (const [name, file] of [
  ['Live avatar transport and session setup', 'simli-notice.txt'],
  ['Voice enrollment adapter (MIT), adapted from https://github.com/elevenlabs/elevenlabs-js/tree/cfba5ca6583732b45c6ead07b4ba9496765a53d7/src/api/resources/voices', 'licenses/voice-lab.txt'],
  ['Speaker detection (MIT), https://huggingface.co/onnx-community/pyannote-segmentation-3.0/tree/733a93b6473d019a773298e08cefa686894b1854', 'pyannote.LICENSE.txt'],
]) {
  const terms = readFileSync('apps/web/public/' + file, 'utf8').trim();
  parts.push(name + '\n\n' + terms + '\n');
}
// Minification can strip source comments. Copy just the notice blocks,
// including the upstream source links and descriptions of local changes.
for (const [file, pattern] of [
  ['src/editor/sfx/zzfx.js', /^(?:\/\*![\s\S]*?\*\/\s*){2}/],
  ['src/editor/course/pipwerks.js', /^\/\*[\s\S]*?\*\//],
  ['public/icons/github.svg', /^<!--[\s\S]*?-->/],
]) {
  const notice = readFileSync('apps/web/' + file, 'utf8').match(pattern)?.[0];
  if (!notice?.includes('Copyright') || !notice.includes('THE SOFTWARE IS PROVIDED')) {
    throw Error('Review the embedded notice in ' + file);
  }
  parts.push(notice.trim() + '\n');
}
// The browser Workers use both the Web package and the shared Tensor APIs.
// Include the original consolidated notice even though it lists optional builds.
const commonPackages = Object.entries(lock)
  .filter(([path]) => path.endsWith('/onnxruntime-common'))
  .map(([, entry]) => 'onnxruntime-common ' + entry.version + ' (' + entry.license + ')');
const revision = readFileSync('node_modules/onnxruntime-web/__commit.txt', 'utf8').trim();
const source = 'https://github.com/microsoft/onnxruntime/blob/' + revision + '/ThirdPartyNotices.txt';
parts.push([...commonPackages, '', readFileSync('scripts/licenses/onnxruntime.txt', 'utf8').trim(), ''].join('\n'));
parts.push('Microsoft ONNX Runtime consolidated notices for all builds\n' + source + '\n\n' +
  readFileSync('scripts/licenses/onnxruntime-third-party.txt', 'utf8'));
const text = `This page includes the following work by other people.
For the FreeCut editor and Mediabunny sources, see timeline/notices.txt in the site distribution.

${readFileSync('scripts/licenses/media-and-models.txt', 'utf8').trim()}

${readFileSync('runtime/workflows/LICENSE-Fuobe.txt', 'utf8').trim()}

${'-'.repeat(72)}

${parts.join(`\n${'-'.repeat(72)}\n\n`)}`;
if (process.argv.includes('--check')) {
  let now = ''; try { now = readFileSync(OUT, 'utf8'); } catch { /* reported below */ }
  if (now !== text) { console.error('Third-party notices are out of date. Run: npm run notices'); process.exit(1); }
  console.log('Third-party notices OK');
} else { mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT, text); console.log(`Wrote ${OUT}`); }
