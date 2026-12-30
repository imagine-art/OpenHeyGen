// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const KEY = 'ov.media.pending.v1'
const request = { prompt: 'A private idea', source: 'data:image/png;base64,YQ==' }
type Body = { action: string; requestId?: string }
let actions: string[]
let confirm: ReturnType<typeof vi.fn>

/** A fresh copy of the module is what a page reload gives you. */
async function load(origin?: string) {
  vi.resetModules()
  const media = await import('../lib/media.ts')
  media.setPairing('fixture', origin)
  return media
}
/** Each submission gets the next job number. `status` answers the free checks. */
function runner(status: (body: Body) => Response | Promise<Response>, submit?: () => Response | Promise<Response>) {
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    const body: Body = JSON.parse(String(init.body))
    actions.push(body.action + (body.requestId ? ' ' + body.requestId : ''))
    if (body.action !== 'submit') return status(body)
    return submit?.() ?? Response.json({ requestId: 'job-' + submissions() })
  })
}
/** Hashing is real work, so let the first check happen before moving the clock. */
async function pass(ms: number) {
  await vi.waitFor(() => expect(actions.some(a => a.startsWith('status'))).toBe(true))
  await vi.advanceTimersByTimeAsync(ms)
}
const submissions = () => actions.filter(a => a === 'submit').length
const ready = ({ requestId }: Body) => Response.json({ status: 'COMPLETED', url: 'https://fal.media/' + requestId })
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '[]')

beforeEach(() => {
  actions = []
  localStorage.clear()
  confirm = vi.fn(() => true)
  vi.stubGlobal('confirm', confirm)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('one dropped status check is waited out and the paid job is collected', async () => {
  let checks = 0
  runner(body => {
    if (++checks === 1) throw new TypeError('Failed to fetch')
    return ready(body)
  })
  const { runMedia } = await load()
  const result = runMedia('film', request)
  result.catch(() => {})
  await pass(10_000)
  expect((await result).url).toBe('https://fal.media/job-1')
  expect(submissions()).toBe(1)
})

test('after a reload the same request collects the paid job, even on a new runner port', async () => {
  runner(() => new Promise<Response>(() => {}))
  void (await load()).runMedia('film', request).catch(() => {})
  await vi.waitFor(() => expect(actions).toContain('status job-1'))
  expect(localStorage.getItem(KEY)).not.toMatch(/private|base64/)

  runner(ready)
  const { runMedia } = await load('http://127.0.0.1:9999')
  const { url, done } = await runMedia('film', request)
  expect(url).toBe('https://fal.media/job-1')
  expect(submissions()).toBe(1)
  expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('not be charged again'))
  // The link alone is not enough. The job stays until the file has arrived.
  expect(stored()).toHaveLength(1)
  done()
  expect(stored()).toHaveLength(0)
  await runMedia('film', request)
  expect(submissions()).toBe(2)
})

test('a long outage ends the wait, keeps the job and says how to collect it', async () => {
  runner(() => { throw new TypeError('Failed to fetch') })
  const { runMedia } = await load()
  const result = expect(runMedia('film', request)).rejects.toThrow(/same request again to collect it/)
  await pass(90_000)
  await result
  runner(ready)
  expect((await runMedia('film', request)).url).toBe('https://fal.media/job-1')
  expect(submissions()).toBe(1)
})

test('a different task or input never receives another job', async () => {
  runner(ready)
  const { runMedia } = await load()
  await runMedia('film', request)
  expect((await runMedia('animate', request)).url).toBe('https://fal.media/job-2')
  expect((await runMedia('film', { ...request, prompt: 'Another idea' })).url).toBe('https://fal.media/job-3')
})

test('collecting can be declined, and a refused replacement keeps the first job', async () => {
  runner(ready)
  const { runMedia } = await load()
  await runMedia('film', request)
  confirm.mockReturnValueOnce(false).mockReturnValueOnce(false)
  await expect(runMedia('film', request)).rejects.toThrow('declined')
  runner(ready, () => Response.json({ error: 'Invalid ratio.' }, { status: 400 }))
  confirm.mockReturnValueOnce(false)
  await expect(runMedia('film', request)).rejects.toThrow('Invalid ratio.')
  expect(stored()).toMatchObject([{ ticket: 'job-1' }])
  runner(ready)
  confirm.mockReturnValueOnce(false)
  const next = await runMedia('film', request)
  expect(next.url).toBe('https://fal.media/job-3')
  next.done()
  expect(stored()).toHaveLength(0)
})

test('a submission with no answer warns before the same request is sent again', async () => {
  runner(ready, () => { throw new TypeError('Failed to fetch') })
  const { runMedia } = await load()
  await expect(runMedia('film', request)).rejects.toThrow('Check your fal queue')
  confirm.mockReturnValueOnce(false)
  await expect(runMedia('film', request)).rejects.toThrow('declined')
  expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('may already have been charged'))
  expect(submissions()).toBe(1)
})

test('a reply without a job number keeps the warning', async () => {
  runner(ready, () => Response.json({}))
  const { runMedia } = await load()
  await expect(runMedia('film', request)).rejects.toThrow('No job number returned')
  expect(stored()).toMatchObject([{ ticket: null }])
})

test('a failed job is forgotten and a refused request leaves nothing behind', async () => {
  runner(() => Response.json({ status: 'FAILED' }))
  const { runMedia } = await load()
  await expect(runMedia('film', request)).rejects.toThrow(/could not finish/)
  expect(stored()).toHaveLength(0)
  runner(ready, () => Response.json({ error: 'Invalid ratio.' }, { status: 400 }))
  await expect(runMedia('film', request)).rejects.toThrow('Invalid ratio.')
  expect(stored()).toHaveLength(0)
})

test.each([[200, 0], [409, 1]])('cancel reply %i leaves %i saved jobs', async (status, left) => {
  const stop = new AbortController()
  runner(({ action }) => {
    if (action === 'cancel') return Response.json(status === 200 ? {} : { error: 'Too late' }, { status })
    stop.abort()
    throw stop.signal.reason
  })
  const { runMedia } = await load()
  await expect(runMedia('film', request, stop.signal)).rejects.toThrow(/charge/)
  expect(actions).toEqual(['submit', 'status job-1', 'cancel job-1'])
  expect(stored()).toHaveLength(left)
})

test('permission is checked again before an earlier result is collected', async () => {
  runner(ready)
  const { runMedia } = await load()
  await runMedia('portrait', request)
  actions = []
  await expect(runMedia('portrait', request, undefined, undefined, async () => { throw Error('Permission withdrawn.') }))
    .rejects.toThrow('Permission withdrawn.')
  expect(actions).toEqual([])
})

test('unreadable saved jobs are ignored, and full storage gives the job number instead', async () => {
  localStorage.setItem(KEY, '{"broken":')
  const { runMedia } = await load()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError') })
  runner(() => { throw new TypeError('Failed to fetch') })
  const result = expect(runMedia('film', request)).rejects.toThrow(/dashboard for job-1/)
  await pass(90_000)
  await result
})
