import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RunnerError } from './errors.mjs';

/** Runs at most `width` tasks at once, in order. */
export class Queue {
  #waiting = []; #active = 0;
  constructor(width, maxWaiting = 20) { this.width = width; this.maxWaiting = maxWaiting; }
  get full() { return this.#waiting.length >= this.maxWaiting; }
  run(task, signal) {
    if (this.full) return Promise.reject(new RunnerError(429, 'busy', 'Too many jobs are waiting. Try again when some have finished.'));
    return new Promise((done, fail) => {
      const entry = { task, done, fail, drop: () => { this.#waiting = this.#waiting.filter((e) => e !== entry); fail(signal.reason); }, signal };
      if (signal.aborted) return fail(signal.reason);
      signal.addEventListener('abort', entry.drop, { once: true });
      this.#waiting.push(entry); this.#next();
    });
  }
  #next() {
    while (this.#active < this.width && this.#waiting.length) {
      const { task, done, fail, drop, signal } = this.#waiting.shift();
      signal.removeEventListener('abort', drop);
      this.#active++;
      Promise.resolve().then(task).then(done, fail).finally(() => { this.#active--; this.#next(); });
    }
  }
}

const cancelled = () => new RunnerError(499, 'cancelled', 'The job was cancelled.');
const PREFIX = 'openheygen-runner-';

/** Owns job state, limits and temp files. Every job gets its own private folder, removed when it ends. */
export class Jobs {
  #jobs = new Map(); #controllers = new Set(); #running = new Set(); #root;
  constructor({ keepMs = 60 * 60_000 } = {}) { this.keepMs = keepMs; this.gpu = new Queue(1); this.cpu = new Queue(2); }

  async open() {
    this.#root = await mkdtemp(join(tmpdir(), `${PREFIX}${process.pid}-`));
    // A crash can leave photos behind. Clear folders whose runner is no longer alive.
    for (const name of await readdir(tmpdir())) {
      const pid = Number(new RegExp(`^${PREFIX}(\\d+)-`).exec(name)?.[1]);
      if (!pid || pid === process.pid) continue;
      try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') await rm(join(tmpdir(), name), { recursive: true, force: true }).catch(() => {}); }
    }
  }

  #queue(plugin) { return plugin.queue ?? (plugin.gpu ? this.gpu : this.cpu); }
  isFull(plugin) { return this.#queue(plugin).full; }
  /** A private place for a file that arrives before its job starts. Pass it to start() as one of files. */
  stage() { return join(this.#root, `upload-${randomUUID()}`); }

  /** work({dir, signal}) runs when it reaches the front. The time limit starts then, not while waiting. */
  async #execute(plugin, work, controller, dir, onStart, progress) {
    const seconds = plugin.limits.timeoutSec ?? (plugin.stage === 'voice' ? 120 : 3600);
    return this.#queue(plugin).run(async () => {
      onStart?.();
      const timer = setTimeout(() => controller.abort(new RunnerError(504, 'timeout', `This took longer than the ${seconds} second limit, so it was stopped. Try a shorter scene, or raise limits.timeoutSec in the plugin.`)), seconds * 1000);
      try { await mkdir(dir, { mode: 0o700 }); return await work({ dir, signal: controller.signal, progress }); } finally { clearTimeout(timer); }
    }, controller.signal);
  }
  #track(promise) { this.#running.add(promise); promise.finally(() => this.#running.delete(promise)); return promise; }

  /** For short work. Runs, hands the result to use(), then deletes the files. */
  now(plugin, work, signal, use) {
    const controller = new AbortController(); const dir = join(this.#root, randomUUID());
    const stop = () => controller.abort(cancelled());
    signal.addEventListener('abort', stop, { once: true });
    this.#controllers.add(controller);
    const all = (async () => {
      try { if (signal.aborted) throw cancelled(); await use(await this.#execute(plugin, work, controller, dir)); }
      finally { signal.removeEventListener('abort', stop); this.#controllers.delete(controller); await rm(dir, { recursive: true, force: true }); }
    })();
    this.#track(all.catch(() => {}));
    return all;
  }

  /** For long work. Returns an id at once. files are deleted when it ends, even if it never ran. */
  start(plugin, work, { files = [] } = {}) {
    const id = randomUUID(); const dir = join(this.#root, id);
    const job = { status: 'queued', controller: new AbortController(), dir, result: null, error: undefined };
    this.#jobs.set(id, job); this.#controllers.add(job.controller);
    this.#track(this.#execute(plugin, work, job.controller, dir, () => { job.status = 'running'; }, (part) => { job.progress = part; }).then(
      (result) => { if (job.controller.signal.aborted) return rm(dir, { recursive: true, force: true }); job.result = result; job.status = 'done'; },
      (e) => { job.status = 'failed'; job.error = e instanceof RunnerError ? e.message : 'The job failed for an unexpected reason.'; return rm(dir, { recursive: true, force: true }); },
    ).catch(() => {}).finally(async () => { for (const f of files) await rm(f, { force: true }).catch(() => {}); this.#controllers.delete(job.controller); setTimeout(() => this.remove(id).catch(() => {}), this.keepMs).unref(); }));
    return id;
  }

  get(id) {
    const job = this.#jobs.get(id);
    if (!job) throw new RunnerError(404, 'not-found', 'This job does not exist. It may have been cancelled, or removed an hour after it finished.');
    return job;
  }
  async remove(id) {
    const job = this.get(id); this.#jobs.delete(id);
    const wasActive = this.#controllers.has(job.controller);
    job.controller.abort(cancelled());
    // While it runs, the files go when the program has really stopped.
    if (!wasActive) await rm(job.dir, { recursive: true, force: true });
  }
  async close() {
    for (const c of this.#controllers) c.abort(cancelled());
    await Promise.allSettled([...this.#running]);
    this.#jobs.clear();
    await rm(this.#root, { recursive: true, force: true });
  }
}
