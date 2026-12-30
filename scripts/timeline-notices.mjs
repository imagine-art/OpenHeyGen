// Generate the credits beside the separate timeline entry point, before it
// is served in development or copied to the published site.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditPackages } from './license-policy.mjs';

const editor = fileURLToPath(new URL('../vendor/freecut/', import.meta.url));
const read = file => readFileSync(join(editor, file), 'utf8').replaceAll('\r\n', '\n');
const manifest = file => JSON.parse(read(file));

// These MIT releases declare their licence but omit its text in the tarball.
// Keep exact copies from upstream so generating credits never needs the network.
const radix = ['radix-primitives', 'radix-ui/primitives/fcef0668a5c827e5a4baac405474d75680f9a4eb'];
const missing = new Map([
  ...['number', 'rect', 'react-direction', 'react-id', 'react-use-callback-ref', 'react-use-escape-keydown',
    'react-use-layout-effect', 'react-use-previous', 'react-use-rect', 'react-use-size']
    .map(name => ['@radix-ui/' + name + ' 1.1.1', radix]),
  ['@radix-ui/react-context 1.1.2', radix],
  ['@radix-ui/react-compose-refs 1.1.2', radix],
  ['react-resizable-panels 3.0.6', ['react-resizable-panels', 'bvaughn/react-resizable-panels/43a071df6bb96d54e8b81a6be0e2d453af45cc4b']],
  ['react-remove-scroll-bar 2.3.8', ['react-remove-scroll-bar', 'theKashey/react-remove-scroll-bar/40feef13e0eb9df430e0e425c5664de93dc2750b']],
]);

function licenceText(path, title, license) {
  const files = readdirSync(join(editor, path)).sort();
  const notices = files.filter(file => /^(?:notice|copyright(?:notice)?|third[-_ ]?party[-_ ]?notices?)\b/i.test(file));
  const terms = files.filter(file => /^licen[cs]e\b/i.test(file));
  const texts = [...notices, ...terms].map(file => read(join(path, file)).trim());
  if (!terms.length) {
    const copy = missing.get(title);
    if (license !== 'MIT' || !copy) throw Error('Review the missing timeline licence for ' + title);
    const [file, revision] = copy;
    const [owner, repo, commit] = revision.split('/');
    texts.push('https://github.com/' + owner + '/' + repo + '/blob/' + commit + '/LICENSE',
      readFileSync(new URL('./licenses/' + file + '.txt', import.meta.url), 'utf8').replaceAll('\r\n', '\n').trim());
  }
  if (texts.some(text => !text)) throw Error('Empty notice for ' + title);
  return texts.join('\n\n');
}

export function timelineNotices() {
  const { packages } = manifest('package-lock.json');
  // theme.css imports Studio's shared font from the workspace installation.
  const font = 'node_modules/@fontsource-variable/albert-sans';
  const inputs = { ...packages, ['../../' + font]: manifest('../../package-lock.json').packages[font] };
  const groups = new Map();
  for (const [path, entry] of Object.entries(inputs)) {
    if (!path || entry.dev) continue;
    const name = path.split('node_modules/').at(-1);
    if (name.startsWith('@types/') || name === 'csstype') continue;
    const installed = manifest(join(path, 'package.json'));
    if (entry.link || installed.name !== name || installed.version !== entry.version || installed.license !== entry.license) {
      throw Error('Reinstall the locked timeline package at ' + path + ' before building.');
    }
    const title = name + ' ' + entry.version;
    const terms = licenceText(path, title, entry.license);
    if (!groups.has(terms)) groups.set(terms, new Set());
    groups.get(terms).add(title + ' (' + entry.license + ')');
  }
  const media = packages['node_modules/mediabunny'];
  const upstream = read('UPSTREAM.md').match(/https:\/\/github\.com\/walterlow\/freecut\/tree\/[0-9a-f]{40}/)?.[0];
  if (!upstream) throw Error('Add the pinned FreeCut revision to UPSTREAM.md.');
  const sections = [
    'FreeCut timeline editor\n' + upstream + '\n' +
      'Adapted for Studio with local project storage, offline editing and export to the video library.\n\n' +
      read('LICENSE').trim(),
    'Mediabunny ' + media.version + ' is used unmodified under the Mozilla Public License 2.0.\n' +
      'Download the source code for this version from the package/src directory in this archive.\n' +
      media.resolved + '\nhttps://github.com/Vanilagy/mediabunny/tree/d51903edfebe9c007c6027c6943c0f60075de801/src',
    ...Array.from(groups, ([terms, titles]) => [...titles].join('\n') + '\n\n' + terms),
  ];
  const text = sections.join('\n\n' + '-'.repeat(72) + '\n\n') + '\n';
  auditPackages(inputs, 'timeline', text);
  return text;
}

if (import.meta.main) {
  const output = join(process.argv[2] ?? 'apps/web/dist/timeline', 'notices.txt');
  writeFileSync(output, timelineNotices());
  console.log('Wrote ' + output);
}
