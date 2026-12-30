import { expect, it } from 'vitest';
import { json, server } from './helpers.ts';

const shared = json({ status: 'IN_QUEUE', request_id: 'r1' }, 202, { 'X-Job': 'r1' });

it('replays a shared Response fixture across repeated calls and GC cycles without consuming its body', async () => {
  for (let i = 0; i < 6; i++) {
    const mock = server({ 'POST https://queue.example/job': shared, 'DELETE https://queue.example/job': new Response(null, { status: 204 }) });
    const res = await mock.fetch('https://queue.example/job', { method: 'POST', body: JSON.stringify({ attempt: i }) });
    expect(res.status).toBe(202);
    expect(res.headers.get('x-job')).toBe('r1');
    expect(await res.json()).toEqual({ status: 'IN_QUEUE', request_id: 'r1' });
    const empty = await mock.fetch('https://queue.example/job', { method: 'DELETE' });
    expect(empty.status).toBe(204);
    await new Promise<void>((r) => setImmediate(r));
  }
});

it('preserves exact chunk boundaries when replaying streamed responses', async () => {
  const streamed = new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(Uint8Array.from([1]));
      controller.enqueue(Uint8Array.from([2, 3, 4]));
      controller.close();
    },
  }));
  const mock = server({ 'GET https://stream.example/pcm': streamed });
  for (let run = 0; run < 2; run++) {
    const res = await mock.fetch('https://stream.example/pcm');
    const chunks: number[][] = [];
    for await (const chunk of res.body!) chunks.push([...chunk]);
    expect(chunks).toEqual([[1], [2, 3, 4]]);
  }
});
