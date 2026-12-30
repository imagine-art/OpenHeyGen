import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createContext } from '../module-environment.mjs';

const files = {
  'LICENSE': 'Sample licence\n', 'tool/run.py': 'print("run")\n', 'tool/same.py': 'print("run")\n',
  'tool/empty.py': '', 'tool/models/net.py': 'layers = 3\n', 'unused/large.bin': 'not needed\n',
};
const wanted = Object.keys(files).filter(name => !name.startsWith('unused/'));

/** The installer runs unchanged. Git's own settings point the GitHub address at a local repository. */
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'module-checkout-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const source = join(root, 'sources', 'example', 'tool.git');
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(source, name)), { recursive: true });
    await writeFile(join(source, name), text);
  }
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=Test',
    '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd: source, encoding: 'utf8' }).trim();
  git('init', '--quiet');
  git('add', '.');
  git('commit', '--quiet', '-m', 'Sample');
  git('config', 'uploadpack.allowFilter', 'true');
  git('config', 'uploadpack.allowAnySHA1InWant', 'true');
  await writeFile(join(root, '.gitconfig'),
    `[url "${pathToFileURL(join(root, 'sources')).href}/"]\n\tinsteadOf = https://github.com/\n[core]\n\tautocrlf = true\n`);
  const list = join(root, 'source-files.txt');
  await writeFile(list, wanted.join('\n') + '\n');
  const controller = new AbortController();
  const ctx = createContext('sample', { ...process.env, HOME: root, USERPROFILE: root, OPENHEYGEN_MODULES: join(root, 'modules') },
    { work: root, files: {}, controller, installing: true }, () => {});
  await mkdir(ctx.dir, { recursive: true });
  return { ctx, ref: git('rev-parse', 'HEAD'), list: pathToFileURL(list), controller };
}
const exists = path => access(path).then(() => true, () => false);

test('a tool gets exactly its listed source files, with their line endings unchanged', async t => {
  const { ctx, ref, list } = await setup(t);
  const target = await ctx.checkout('example/tool', ref, 'tool', list);
  for (const name of wanted) assert.equal(await readFile(join(target, name), 'utf8'), files[name], name);
  assert.equal(await exists(join(target, 'unused')), false);
  assert.equal(await exists(join(target, '.git')), false);
  assert.deepEqual(await readdir(ctx.dir), ['tool']);
});

test('a failed update keeps the working copy and leaves no partial files', async t => {
  const { ctx, ref, list, controller } = await setup(t);
  const target = await ctx.checkout('example/tool', ref, 'tool', list);
  await writeFile(list, 'LICENSE\nmissing.py\n');
  await assert.rejects(ctx.checkout('example/tool', ref, 'tool', list), /Setup failed/);
  await writeFile(list, 'gone.py\n');
  await assert.rejects(ctx.checkout('example/tool', ref, 'tool', list), /Setup failed/);
  controller.abort(Error('Stopped.'));
  await assert.rejects(ctx.checkout('example/tool', ref, 'tool', list), /Stopped/);
  assert.equal(await readFile(join(target, 'tool/run.py'), 'utf8'), files['tool/run.py']);
  assert.deepEqual(await readdir(ctx.dir), ['tool']);
});
