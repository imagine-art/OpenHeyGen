/** Finds an installed browser and opens a page in it without a window. */
import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RunnerError } from './errors.mjs';
import { ENV, kill } from './run.mjs';

const MAC = ['Google Chrome', 'Microsoft Edge', 'Chromium'];
const WINDOWS = ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'Chromium\\Application\\chrome.exe'];
const LINUX = ['google-chrome', 'google-chrome-stable', 'microsoft-edge', 'microsoft-edge-stable', 'chromium', 'chromium-browser'];

function candidates(env, platform) {
  if (platform === 'darwin') return ['/Applications', join(env.HOME ?? '/', 'Applications')].flatMap((dir) => MAC.map((name) => join(dir, `${name}.app`, 'Contents/MacOS', name)));
  if (platform === 'win32') return [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).flatMap((dir) => WINDOWS.map((name) => join(dir, name)));
  return (env.PATH ?? '').split(delimiter).filter(Boolean).flatMap((dir) => LINUX.map((name) => join(dir, name)));
}
const runs = (path) => { try { accessSync(path, constants.X_OK); return true; } catch { return false; } };

/** The path of Chrome, Edge or Chromium, or null. A path the user chose is used as it is, or not at all. */
export function findBrowser(chosen, env = process.env, platform = process.platform) {
  if (chosen) return runs(chosen) ? chosen : null;
  return candidates(env, platform).find(runs) ?? null;
}

/**
 * Opens url in its own empty profile in dir, and closes it when signal aborts. Resolves once the browser has gone.
 * The url holds a secret, and other users of the computer can read the arguments of a running program. So the browser is given a private file that leads there.
 */
export async function openHidden(browser, url, { dir, signal }) {
  const start = join(dir, 'start.html');
  await writeFile(start, `<!doctype html><meta charset="utf-8"><script>location.replace(${JSON.stringify(url).replaceAll('<', '\\u003c')})</script>`, { mode: 0o600 });
  signal.throwIfAborted();
  const env = Object.fromEntries(ENV.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));
  await new Promise((done, fail) => {
    const child = spawn(browser, [
      '--headless=new', `--user-data-dir=${join(dir, 'profile')}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
      '--disable-background-networking', '--disable-component-update', '--mute-audio', '--autoplay-policy=no-user-gesture-required', pathToFileURL(start).href,
    ], { cwd: dir, env, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: 'ignore' });
    let force;
    const stop = () => { kill(child, 'SIGTERM'); force = setTimeout(() => kill(child, 'SIGKILL'), 3000); };
    signal.addEventListener('abort', stop, { once: true });
    const settle = (end) => { clearTimeout(force); signal.removeEventListener('abort', stop); end(); };
    child.on('error', () => settle(() => fail(new RunnerError(502, 'browser-failed', 'The browser could not be started. Check that Chrome or Edge opens on this computer.'))));
    child.on('exit', () => { kill(child, 'SIGKILL'); settle(done); });
  });
}
