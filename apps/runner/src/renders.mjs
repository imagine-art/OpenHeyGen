/**
 * Makes a video from a project file. The page that draws videos for people draws these too: it is opened in a browser
 * without a window, collects the project here, and sends the video back.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { openHidden } from './browser.mjs';
import { RunnerError } from './errors.mjs';
import { Queue } from './jobs.mjs';
import { identify } from './media.mjs';

const MB = 1024 * 1024;
/** project is the same limit as in the app. */
const LIMITS = { project: 350 * MB, video: 2048 * MB, note: 4096 };
export const CONSENT = ['self', 'permission', 'synthetic'];
const bad = (message, status = 400, code = 'invalid-input') => new RunnerError(status, code, message);
const busy = () => Object.assign(bad('Too many videos are waiting. Try again when some have finished.', 429, 'busy'), { retryAfter: 30 });

/** Writes a request to a file without holding it in memory. Returns its SHA-256. */
async function receive(req, path, limit, what) {
  const tooBig = () => bad(`The ${what} is too large. The limit is ${limit / MB} MB.`, 413, 'too-large');
  if (Number(req.headers['content-length']) > limit) throw tooBig();
  const hash = createHash('sha256'); let size = 0;
  const watch = new Transform({ transform(chunk, _, next) { size += chunk.length; hash.update(chunk); next(size > limit ? tooBig() : null, chunk); } });
  try { await pipeline(req.iterator({ destroyOnReturn: false }), watch, createWriteStream(path, { mode: 0o600 })); }
  catch (e) { await rm(path, { force: true }); throw e; }
  if (!size) { await rm(path, { force: true }); throw bad(`The ${what} is missing.`); }
  return hash.digest('hex');
}
async function firstBytes(path) {
  const head = Buffer.alloc(16); const f = await open(path);
  try { await f.read(head, 0, 16, 0); } finally { await f.close(); }
  return head;
}
async function note(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { if ((size += c.length) > LIMITS.note) throw bad('That is too large.', 413, 'too-large'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks)) ?? {}; } catch { throw bad('The request is not valid JSON.'); }
}

export class Renders {
  /** One at a time: each records in real time, and two would make each other drop frames. */
  #kind = { stage: 'render', queue: new Queue(1, 5), limits: { timeoutSec: 12 * 3600 } };
  #work = new Map(); #keys = new Map();
  /** stallMs: how long the browser may go without getting any further. */
  constructor({ jobs, browser, hasPage, address, stallMs = 180_000 }) { Object.assign(this, { jobs, browser, hasPage, address, stallMs }); }

  /** The job this key already started, unless it failed or was removed. */
  #earlier(key) {
    const known = this.#keys.get(key);
    if (!known) return null;
    try { if (this.jobs.get(known.id).status !== 'failed') return known; } catch { /* removed */ }
    this.#keys.delete(key);
    return null;
  }

  /** Returns the id of the job. */
  async create(req, query) {
    if (!this.browser) throw bad('No browser was found to draw the video. Install Chrome or Edge, or start the runner with --browser and the path of one.', 501, 'unsupported');
    if (!this.hasPage()) throw bad('The app is not built yet. Run "npm run build", then try again.', 501, 'unsupported');
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw bad('Send a project file, as JSON.', 415);
    const consent = query.get('consent');
    if (!CONSENT.includes(consent)) throw bad(`A project file does not say whether you may use the faces and voices in it. Add ?consent= with ${CONSENT.join(', ')}. Use "self" if they are all yours, "permission" if everyone agreed, and "synthetic" if none is a real person.`, 400, 'no-consent');
    const key = req.headers['idempotency-key'];
    if (key !== undefined && !/^[\x21-\x7e]{1,255}$/.test(key)) throw bad('The Idempotency-Key can have 1 to 255 letters, digits and signs, without spaces.');
    if (this.jobs.isFull(this.#kind) && !(key && this.#earlier(key))) throw busy();

    const upload = this.jobs.stage();
    const digest = `${consent}:${await receive(req, upload, LIMITS.project, 'project file')}`;
    // From here to start() nothing waits, so two requests with one key cannot both get through.
    const earlier = key && this.#earlier(key);
    if (earlier || this.jobs.isFull(this.#kind)) {
      void rm(upload, { force: true }).catch(() => {});
      if (!earlier) throw busy();
      if (earlier.digest !== digest) throw bad('This Idempotency-Key was used for another project or another consent. Use a new key.', 409, 'key-reused');
      return earlier.id;
    }
    const id = this.jobs.start(this.#kind, (at) => this.#render(upload, consent, at), { files: [upload] });
    for (const old of this.#keys.keys()) this.#earlier(old); // Forgets the ones whose job has gone.
    if (key) this.#keys.set(key, { id, digest });
    return id;
  }

  async #render(upload, consent, { dir, signal, progress }) {
    const project = join(dir, 'project.json'); await rename(upload, project);
    const ticket = randomBytes(32).toString('base64url'); const closing = new AbortController();
    let settle; const result = new Promise((done, fail) => { settle = { done, fail }; }); result.catch(() => {});
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => settle.fail(new RunnerError(504, 'timeout', 'The browser stopped making progress, so the video was stopped. Close other heavy programs, then try again.')), this.stallMs); };
    this.#work.set(ticket, { project, consent, dir, progress, alive, settle, collected: false });
    alive();
    const browser = openHidden(this.browser, `${this.address()}/#/render?ticket=${ticket}`, { dir, signal: AbortSignal.any([signal, closing.signal]) });
    browser.then(() => settle.fail(signal.aborted ? signal.reason : new RunnerError(502, 'browser-failed', 'The browser closed before the video was finished. Try again.')), settle.fail);
    try { return await result; }
    finally {
      clearTimeout(timer); this.#work.delete(ticket); closing.abort();
      await browser.catch(() => {});
      // Its helpers can still be writing for a moment. The video outlives all of this, for as long as the job is kept.
      await rm(join(dir, 'profile'), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
      await rm(project, { force: true }); await rm(join(dir, 'start.html'), { force: true });
    }
  }

  /** What the page asks for. The ticket stands in for the access token and is good for one render. */
  async page(req, res, ticket, part) {
    const work = this.#work.get(ticket);
    if (!work) throw bad('This render is over.', 404, 'not-found');
    const route = `${req.method} ${part}`;
    work.alive();
    if (route === 'GET project') {
      if (work.collected) throw bad('This project was already collected.', 409, 'collected');
      work.collected = true;
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': (await stat(work.project)).size, 'openheygen-consent': work.consent });
      return pipeline(createReadStream(work.project), res);
    }
    if (route === 'POST progress') { const { progress } = await note(req); if (progress >= 0 && progress <= 1) work.progress(progress); }
    else if (route === 'POST error') { const { message } = await note(req); work.settle.fail(new RunnerError(422, 'render-failed', typeof message === 'string' && message ? message.slice(0, 1000) : 'The video could not be made.')); }
    else if (route === 'POST video') {
      const path = join(work.dir, 'video'); await receive(req, path, LIMITS.video, 'video');
      const found = identify(await firstBytes(path), 'video');
      if (found) work.settle.done({ path, mime: found.mime }); else work.settle.fail(new RunnerError(502, 'render-failed', 'The browser did not return a video.'));
    } else throw bad('This address does not accept that kind of request.', 405, 'method');
    res.writeHead(204); res.end();
  }
}
