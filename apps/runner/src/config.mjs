import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

export const HELP = `Usage: npm start -w @openheygen/runner -- [options]

  --port <number>           Port to use. Default 7717.
  --allow-origin <address>  Let a hosted copy of the page use this runner, for example
                            https://yourname.github.io. Repeat for more than one.
  --plugins <folder>        Extra plugin folder. Default apps/runner/plugins.local.
  --talking-photo <id>      Which talking-photo plugin to use when you have several.
  --browser <path>          Browser that draws videos made from code. Default: Chrome, Edge or Chromium,
                            whichever is installed.
  --new-token               Replace the access token.
  --help                    Show this text.

Settings that should apply every time can go in ~/.openheygen/runner.json:
  { "port": 7717, "allowOrigins": ["https://yourname.github.io"], "talkingPhoto": "my-model" }`;

/** Origins are compared as exact strings, so tidy what the user typed and refuse anything broad. */
export function normaliseOrigin(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error(`"${input}" is not a web address. Use something like https://yourname.github.io`); }
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.hostname.includes('*')) throw new Error('Wildcards are not allowed. Name each address.');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) throw new Error(`"${input}" must start with https://`);
  return url.origin;
}

export function loadConfig(argv, env = process.env, runnerDir = resolve(import.meta.dirname, '..')) {
  const { values } = parseArgs({
    args: argv,
    options: {
      port: { type: 'string' }, 'allow-origin': { type: 'string', multiple: true }, plugins: { type: 'string' },
      'talking-photo': { type: 'string' }, browser: { type: 'string' }, 'new-token': { type: 'boolean' }, help: { type: 'boolean' },
    },
  });
  const home = env.OPENHEYGEN_HOME || join(homedir(), '.openheygen');
  const file = join(home, 'runner.json');
  let saved = {};
  try { saved = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw new Error(`Could not read ${file}. Check that it is valid JSON.`); }
  const port = Number(values.port ?? saved.port ?? 7717);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('The port must be a whole number from 1024 to 65535.');
  const origins = [...(saved.allowOrigins ?? []), ...(values['allow-origin'] ?? [])];
  return {
    help: values.help ?? false, newToken: values['new-token'] ?? false, home, port,
    allowOrigins: [...new Set(origins.map(normaliseOrigin))],
    talkingPhoto: values['talking-photo'] ?? saved.talkingPhoto ?? null,
    browser: values.browser ? resolve(values.browser) : saved.browser ?? null,
    pluginRoots: [join(runnerDir, 'plugins'), values.plugins ? resolve(values.plugins) : join(runnerDir, 'plugins.local')],
    webRoot: resolve(runnerDir, '../web/dist'),
  };
}

/** Reads the access token, or creates it so that only this user can read the file. */
export function loadToken(home, replace = false) {
  const file = join(home, 'runner-token');
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (replace) rmSync(file, { force: true });
  try {
    writeFileSync(file, randomBytes(32).toString('base64url') + '\n', { mode: 0o600, flag: 'wx' });
  } catch (e) { if (e.code !== 'EEXIST') throw e; }
  chmodSync(file, 0o600);
  const token = readFileSync(file, 'utf8').trim();
  if (!/^[\w-]{43,}$/.test(token)) throw new Error(`The token in ${file} is damaged. Start again with --new-token.`);
  return { token, file };
}

const digest = (s) => createHash('sha256').update(s).digest();
/** Hashing first gives equal lengths, so the comparison time says nothing about the token. */
export function tokenMatches(expected, authorization) {
  const given = /^Bearer ([\w-]{1,200})$/i.exec(authorization ?? '')?.[1] ?? '';
  return timingSafeEqual(digest(given), digest(expected));
}
