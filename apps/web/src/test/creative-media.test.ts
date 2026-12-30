import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { runMedia, runScore, setPairing } from '../lib/media.ts'

beforeEach(() => {
  setPairing('local-fixture')
  vi.stubGlobal('window', { confirm: () => true })
})
afterEach(() => {
  setPairing('')
  vi.unstubAllGlobals()
})

test('declining provider charges prevents network activity', async () => {
  const call = vi.fn()
  vi.stubGlobal('window', { confirm: () => false })
  vi.stubGlobal('fetch', call)
  await expect(runMedia('film', { prompt: 'test' })).rejects.toThrow('declined')
  expect(call).not.toHaveBeenCalled()
})

test('submits the requested task once and polls the paired runtime', async () => {
  const call = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe('http://127.0.0.1:8789/media')
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer local-fixture')
    const data = JSON.parse(String(init.body))
    expect(data.kind).toBe('film')
    if (data.action === 'submit') {
      expect(data.confirmed).toBe(true)
      expect(data.frames).toBe(81)
      return Response.json({ requestId: 'x' })
    }
    expect(data).toEqual({ kind: 'film', action: 'status', requestId: 'x' })
    return Response.json({ url: 'https://fal.media/demo.mp4' })
  })
  vi.stubGlobal('fetch', call)
  await expect(runMedia('film', { frames: 81, kind: 'unknown' })).resolves.toMatchObject({
    url: 'https://fal.media/demo.mp4',
  })
  expect(call).toHaveBeenCalledTimes(2)
})

test('aborted media task still sends a separate cancellation', async () => {
  const controller = new AbortController()
  const actions: string[] = []
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    actions.push(body.action)
    if (body.action === 'submit') {
      controller.abort()
      return Response.json({ requestId: 'x' })
    }
    expect(init.signal?.aborted).toBe(false)
    return Response.json({ status: 'Cancellation requested' })
  })
  await expect(runMedia('animate', {}, controller.signal)).rejects.toThrow()
  expect(actions).toEqual(['submit', 'cancel'])
})

test('local score polling stays on loopback and returns an audio blob', async () => {
  const call = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe('http://127.0.0.1:8789/score')
    const body = JSON.parse(String(init.body))
    if (body.action === 'submit') return Response.json({ requestId: 'y' })
    expect(body.requestId).toBe('y')
    return Response.json({ data: 'data:audio/mpeg;base64,YWJj' })
  })
  vi.stubGlobal('fetch', call)
  expect((await runScore({ original: true }, new AbortController().signal)).type).toBe('audio/mpeg')
  expect(call).toHaveBeenCalledTimes(2)
})

test('stopping during a paid submission keeps the ticket and cancels it on the original computer', async () => {
  const stop = new AbortController()
  const actions: string[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const input = JSON.parse(String(init.body))
    expect(url).toBe('http://127.0.0.1:8789/media')
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer local-fixture')
    actions.push(input.action)
    if (input.action === 'submit') {
      stop.abort()
      setPairing('second-computer', 'http://127.0.0.1:9000')
      init.signal?.throwIfAborted()
      return Response.json({ requestId: 'original-ticket' })
    }
    expect(input.requestId).toBe('original-ticket')
    return Response.json({ error: 'Not stopped' }, { status: 409 })
  })
  await expect(runMedia('film', {}, stop.signal)).rejects.toThrow(/queue to stop this job/)
  expect(actions).toEqual(['submit', 'cancel'])
})
