import type { Progress, ProviderError, RunContext } from '@openheygen/contracts';
import { afterEach, beforeEach, expect, vi } from 'vitest';

export interface Call { method: string; url: string; headers: Headers; body: unknown }
type Reply = Response | Error;
type Route = Reply | ((call: Call, nth: number) => Reply);
export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
export const bytes = (type: string, size = 8) => new Response(new Uint8Array(size).fill(7), { headers: { 'Content-Type': type } });
export const blob = (type: string, size = 8) => new Blob([new Uint8Array(size).fill(1)], { type });

interface Snapshot { hasBody: boolean; chunks: Uint8Array[]; status: number; statusText: string; headers: [string, string][] }
const snapshots = new WeakMap<Response, Promise<Snapshot>>();
function replay(res: Response): Promise<Response> {
  let saved = snapshots.get(res);
  if (!saved) {
    saved = (async () => {
      const chunks: Uint8Array[] = [];
      const hasBody = res.body !== null;
      if (res.body) {
        for await (const chunk of res.body) chunks.push(new Uint8Array(chunk));
      }
      return { hasBody, chunks, status: res.status, statusText: res.statusText, headers: [...res.headers.entries()] };
    })();
    snapshots.set(res, saved);
  }
  return saved.then((s) => {
    const body = !s.hasBody || [101, 204, 205, 304].includes(s.status)
      ? null
      : new ReadableStream<Uint8Array>({
          start(controller) {
            for (const c of s.chunks) controller.enqueue(c.slice());
            controller.close();
          },
        });
    return new Response(body, { status: s.status, statusText: s.statusText, headers: s.headers });
  });
}

/** Fake server. Keys are "METHOD url-prefix"; the longest match wins. An unknown address fails the test. */
export function server(routes: Record<string, Route>) {
  const calls: Call[] = []; const seen: Record<string, number> = {};
  const fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call: Call = { method: init.method ?? 'GET', url: String(input), headers: new Headers(init.headers), body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body };
    calls.push(call);
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const key = Object.keys(routes).filter((k) => `${call.method} ${call.url}`.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    if (!key) throw new Error(`Unexpected call: ${call.method} ${call.url}`);
    const route = routes[key]!; const nth = (seen[key] = (seen[key] ?? 0) + 1);
    const reply = typeof route === 'function' ? route(call, nth) : route;
    if (reply instanceof Error) throw reply;
    return replay(reply);
  }) as typeof globalThis.fetch;
  return { fetch, calls, to: (start: string) => calls.filter((c) => `${c.method} ${c.url}`.startsWith(start)) };
}

export function context(fetch: typeof globalThis.fetch, credentials: Record<string, string>) {
  const stop = new AbortController(); const progress: Progress[] = [];
  const ctx: RunContext = { credentials, fetch, signal: stop.signal, onProgress: (p) => progress.push(p) };
  return { ctx, stop, progress };
}

export function useFastClock() {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); });
  afterEach(() => { vi.useRealTimers(); });
}
const tick = () => new Promise<void>((r) => setImmediate(r));
export async function advance(ms: number) { for (let t = 0; t < ms; t += 500) { await tick(); await vi.advanceTimersByTimeAsync(500); } await tick(); }
/** Runs the clock until the promise settles. */
export async function settle<T>(p: Promise<T>): Promise<T> {
  let done = false; p.then(() => { done = true; }, () => { done = true; });
  for (let i = 0; i < 20_000 && !done; i++) { await tick(); await vi.advanceTimersByTimeAsync(1000); }
  return p;
}
export async function failure(p: Promise<unknown>): Promise<ProviderError> {
  try { await settle(p); } catch (e) { expect(e).toMatchObject({ name: 'ProviderError' }); return e as ProviderError; }
  throw new Error('Expected this to fail');
}
