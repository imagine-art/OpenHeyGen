#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HELP, loadConfig, loadToken } from './config.mjs';
import { loadPlugins } from './plugins.mjs';
import { createRunner } from './server.mjs';

const say = (line = '') => console.log(line);
try {
  const config = loadConfig(process.argv.slice(2));
  if (config.help) { say(HELP); process.exit(0); }
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const { token, file } = loadToken(config.home, config.newToken);
  const { plugins, skipped, warnings } = await loadPlugins(config.pluginRoots);
  if (config.talkingPhoto && !plugins.some((p) => p.stage === 'talking-photo' && p.id === config.talkingPhoto)) throw new Error(`There is no usable talking-photo plugin called "${config.talkingPhoto}".`);
  const runner = createRunner({ ...config, token, version, plugins });
  const port = await runner.listen(config.port).catch((e) => { throw e.code === 'EADDRINUSE' ? new Error(`Port ${config.port} is in use. Close the other program, or start again with --port.`) : e; });

  say(`Local runner ${version}`);
  say(`  Open          http://127.0.0.1:${port}${existsSync(join(config.webRoot, 'index.html')) ? '' : '  (build the web app first: npm run build)'}`);
  say(`  Access token  ${token}`);
  say(`                Paste it into AI sources. It is kept in ${file}`);
  if (port !== 7717) say(`                Also set the address there to http://127.0.0.1:${port}`);
  for (const o of config.allowOrigins) say(`  Also allowed  ${o} (every page on this address, not only this app)`);
  const voices = plugins.filter((p) => p.stage === 'voice');
  say(`  Voices        ${voices.map((p) => `${p.name}, ${p.voices.length} voices`).join('; ') || 'none installed'}`);
  say(`  Talking photo ${runner.photoPlugin ? runner.photoPlugin.name : 'none installed. See apps/runner/README.md'}`);
  say(`  From code     ${runner.browser ? `POST /v1/renders, drawn by ${runner.browser}` : 'not available. Install Chrome or Edge, or use --browser'}`);
  if (skipped.length) { say('\nPlugins not loaded'); for (const s of skipped) say(`  ${s.dir}\n    ${s.why.join('\n    ')}`); }
  if (warnings.length) { say('\nCheck before you publish'); for (const w of warnings) say(`  ${w}`); }
  say('\nPress Ctrl+C to stop.');

  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
    if (stopping) return;
    stopping = true; say('Stopping and removing temporary files.');
    runner.close().finally(() => process.exit(0));
  });
} catch (e) { console.error(e.message); process.exit(1); }
