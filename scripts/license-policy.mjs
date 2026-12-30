// Use all three lockfiles, including platform variants absent on this machine.
import assert from 'node:assert/strict';

const allowed = new Set([
  'MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'ISC',
  'Unlicense', 'CC0-1.0', 'OFL-1.1', 'Zlib', '(MIT OR CC0-1.0)',
]);
const native = /(?:^|\/)(?:sharp|@img\/sharp-[^/]+|onnxruntime-node)(?:\/|$)/;
const browserWorkers = new Set(['@huggingface/transformers', '@huggingface/jinja', '@huggingface/tokenizers', 'onnxruntime-common']);
const excludedBrowser = new Set([
  '@napi-rs/canvas', // optional PDF.js Node backend
  'guid-typescript', // only ONNX WebGL, absent from the WASM and WebGPU entries
  'typescript', 'csstype', 'undici-types',
]);

const blueOak = new Map([
  ['lru-cache', '11.6.6'], ['minimatch', '11.0.30'],
  ['@isaacs/nonrecursive-glob-match', '1.1.14'], ['graceful-fs', '4.2.12'],
]);
function unbundled(name, { license, version }) {
  if (license === 'BlueOak-1.0.0') return blueOak.has(name) && version === blueOak.get(name);
  if (/^lightningcss(?:-|$)/.test(name)) return license === 'MPL-2.0' && version === '1.33.0';
  if (/^@img\/sharp-libvips-/.test(name)) return version === '1.3.5' && license === 'LGPL-3.0-or-later';
  if (/^@img\/sharp-win32-/.test(name)) return version === '0.35.6' && license === 'Apache-2.0 AND LGPL-3.0-or-later';
  return name === '@img/sharp-wasm32' && version === '0.35.6' && license === 'Apache-2.0 AND LGPL-3.0-or-later AND MIT';
}

// Only the browser-specific entry points skip these Node dependencies.
const nodeBackends = new Map([
  ['pptxgenjs', ['https', 'image-size']],
  ['jszip', ['readable-stream']],
  ['read-excel-file', ['unzipper-esm']],
  ['write-excel-file', ['archiver-node']],
  ['pdfjs-dist', ['@napi-rs/canvas']],
  ['@huggingface/transformers', ['onnxruntime-node', 'sharp']],
]);
function dependencies(packages, roots, browser = false) {
  const seen = new Set(roots);
  for (const path of seen) {
    const pkg = packages[path];
    if (!pkg) continue;
    if (pkg.link) seen.add(pkg.resolved);
    const parent = path.split('node_modules/').at(-1);
    // Optional peers such as Vitest are present for development. Traverse
    // required peers and all locked optional packages, including other CPUs.
    const names = new Set([
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.optionalDependencies ?? {}),
      ...Object.keys(pkg.peerDependencies ?? {}).filter(name => !pkg.peerDependenciesMeta?.[name]?.optional),
    ]);
    for (const name of names) {
      if (browser && nodeBackends.get(parent)?.includes(name)) continue;
      let base = path;
      while (base && !packages[base + '/node_modules/' + name]) {
        base = base.slice(0, Math.max(0, base.lastIndexOf('/node_modules/')));
      }
      seen.add((base ? base + '/' : '') + 'node_modules/' + name);
    }
  }
  return seen;
}

export function auditPackages(packages, target, notices = '') {
  const web = target === 'browser';
  const timeline = target === 'timeline';
  const lines = new Set(notices.replaceAll('\r\n', '\n').split('\n'));
  const workerRoots = Object.keys(packages).filter(path => browserWorkers.has(path.split('node_modules/').at(-1)));
  const browser = web && packages['apps/web'] && dependencies(packages, ['apps/web', ...workerRoots], true);
  const server = browser && dependencies(packages, ['', 'apps/runner']);
  for (const [path, entry] of Object.entries(packages)) {
    if (!path.includes('node_modules/') || entry.link) continue;
    const name = path.split('node_modules/').at(-1);
    const inBrowser = timeline ? !entry.dev :
      web && (browserWorkers.has(name) || (browser ? browser.has(path) : !entry.dev));
    const shipped = inBrowser || (server ? server.has(path) : !entry.dev);
    if (web && !shipped && unbundled(name, entry)) continue;
    const { license, version } = entry;
    if (timeline && !shipped && /^lightningcss(?:-|$)/.test(name) &&
        license === 'MPL-2.0' && version === '1.30.2') continue;
    // The only MPL code distributed to browsers is the unmodified npm
    // release used by FreeCut. Its archive contains the TypeScript source.
    const media = timeline && path === 'node_modules/mediabunny' &&
      license === 'MPL-2.0' && version === '1.40.1' &&
      entry.resolved === 'https://registry.npmjs.org/mediabunny/-/mediabunny-1.40.1.tgz' &&
      entry.integrity === 'sha512-HU/stGzAkdWaJIly6ypbUVgAUvT9kt39DIg0IaErR7/1fwtTmgUYs4i8uEPYcgcjPjbB9gtBmUXOLnXi6J2LDw==';
    const avatar = web && path === 'node_modules/@dicebear/avataaars' &&
      version === '9.4.3' && license === 'See LICENSE file';
    // The slide browser bundle uses JSZip under its MIT option. Its pako
    // copy requires both notices in pages/slides/NOTICES.txt.
    const zip = web && path === 'node_modules/jszip' && version === '3.10.2' &&
      license === '(MIT OR GPL-3.0-or-later)' &&
      entry.integrity === 'sha512-3l+rb15IOWtUhU0H5MFqES/T6Kh7abYwjosBey/vD6hDt8zoEffkSC5Ws5SGtgVw3gBx2NEbhTeSW1+kWkpyTQ==';
    const pako = web && path === 'node_modules/pako' && version === '1.0.11' &&
      license === '(MIT AND Zlib)' &&
      entry.integrity === 'sha512-4hLB8Py4zZce5s4yd9XzopqwVv/yGNhV1Bl8NTmCq1763HeK2+EwVTv+leGeL13Dnh2wfbqowVPXCIO0z4taYw==';
    assert(avatar || media || zip || pako || allowed.has(license), 'Review ' + target + ' package licence for ' + path + ' (' + license + ')');
    if (!shipped) continue;
    assert(!native.test(path), 'Node-only image or inference runtime in production dependencies: ' + path);
    if (!inBrowser || excludedBrowser.has(name) || name.startsWith('@types/')) continue;
    const credit = name + ' ' + version + ' (' + (zip ? 'MIT' : pako ? 'MIT AND Zlib' : license) + ')';
    assert(lines.has(credit), 'Missing browser licence for ' + credit);
    if (media) assert(notices.includes(entry.resolved), 'Missing Mediabunny source archive.');
    if (avatar) {
      assert(notices.includes('Free for personal and commercial use (https://avataaars.com/)'));
      assert(notices.includes('Florian Körner') && /# Code[\s\S]{0,120}MIT License/.test(notices));
    }
  }
}

// Distribution tests check emitted files as well as the npm metadata above.
export function excludedModule(source, { timeline = false } = {}) {
  // PDF.js probes @napi-rs/canvas using a lazy Node-only require. Reject
  // actual imports and file paths without matching the unused probe.
  // Only FreeCut uses unmodified Mediabunny and includes its MPL source offer.
  if (!timeline && /(?:node_modules\/|(?:import\s*\(?|from)\s*["'])mediabunny(?:\/|["'])/.test(source)) return true;
  return /(?:node_modules\/|(?:import\s*\(?|from)\s*["'])(?:lightningcss|archiver-node|unzipper-esm|guid-typescript|lru-cache|@napi-rs\/canvas)(?:\/|["'])|ort\.(?:webgl|all)\.(?:bundle\.)?(?:min\.)?m?js/.test(source);
}
