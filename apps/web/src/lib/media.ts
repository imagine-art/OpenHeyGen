/** Only the session pairing token crosses this boundary. The provider key stays with the runner. */
import { DEFAULT_ORIGIN } from './device.ts'
import { ProviderError } from '@openheygen/contracts'
import { findMediaJob, forgetMediaJob, mediaJobId, rememberMediaJob, type MediaJob } from './media-jobs.ts'
let origin = DEFAULT_ORIGIN
let token = ''
export function setPairing(value: string, host = DEFAULT_ORIGIN) {
  origin = host
  token = value.trim()
}
export const isPaired = () => !!token
export function askPairing() {
  if (!token) throw Error('Open AI Sources and connect this computer first.')
  return token
}

// Keep the pairing secret scoped to a single route on the connected runner.
export async function pairedRequest(path: string, body: object, signal?: AbortSignal): Promise<Response> {
  if (!/^\/[a-z0-9-]+$/.test(path)) throw Error('Unknown runner action.')
  const secret = askPairing()
  const timeout = AbortSignal.timeout(60_000)
  const response = await fetch(origin + path, {
    method: 'POST',
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (response.status === 401 && token === secret) setPairing('')
  return response
}

type Reply = { status?: string; requestId?: string; url?: string; error?: string }
/** A status check is free, so a short drop is waited out instead of losing work that is already paid for. */
const PATIENCE_MS = 60_000
const isDrop = (error: unknown) => error instanceof TypeError || error instanceof DOMException && error.name === 'TimeoutError'

/** `done` forgets the job. Call it once the file itself has arrived, so a failed download can be collected again. */
export async function runMedia(
  task: string,
  input: Record<string, unknown>,
  signal?: AbortSignal,
  progress?: (text: string) => void,
  beforeUpload?: () => Promise<void>,
): Promise<{ url: string; done: () => void }> {
  const secret = askPairing()
  const host = origin
  signal?.throwIfAborted()
  const id = await mediaJobId(task, input)
  signal?.throwIfAborted()
  const earlier = findMediaJob(id)
  const sent = earlier && new Date(earlier.sentAt).toLocaleString()
  const collect = !!earlier?.ticket && window.confirm(
    'You already sent this request to fal on ' + sent + '. Collect that result? You will not be charged again. ' +
      'Choose Cancel to pay for a new one instead.',
  )
  if (
    !collect && !window.confirm(
      (earlier && !earlier.ticket
        ? 'This request was sent to fal on ' + sent + ' without an answer, so it may already have been charged. Check your fal queue first. '
        : '') +
        'Send your prompt and selected files to fal for ' +
        task +
        '? Your fal account will be charged at the current model rate. Cancelling may still incur charges.',
    )
  )
    throw Error('Generation declined.')
  async function request(body: object, finishOnStop = false): Promise<Reply> {
    const timeout = AbortSignal.timeout(60000)
    const response = await fetch(host+'/media', {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, kind: task }),
      signal: signal && !finishOnStop ? AbortSignal.any([signal, timeout]) : timeout,
    })
    if (response.status === 401 && secret === token) setPairing('')
    const result: Reply = await response.json()
    if (!response.ok || result.error) throw Error(result.error || 'Runner error ' + response.status)
    return result
  }
  // The confirmation can stay open while another tab withdraws permission.
  signal?.throwIfAborted()
  await beforeUpload?.()
  signal?.throwIfAborted()
  let job: MediaJob
  let saved = true
  if (collect) job = earlier!
  else {
    job = { id, ticket: null, sentAt: Date.now() }
    rememberMediaJob(job)
    // A stop during the upload still needs the returned ticket. Never retry a
    // submission automatically or send its token to a newly paired computer.
    const { requestId } = await request({ ...input, action: 'submit', confirmed: true }, true).catch((error) => {
      if (signal?.aborted || error instanceof TypeError || error instanceof DOMException)
        throw new ProviderError('fal', 'unconfirmed', 'Check your fal queue before retrying. A charge may apply.')
      // The runner only reports an error when nothing was started. An earlier job can still be collected.
      if (earlier) rememberMediaJob(earlier)
      else forgetMediaJob(job)
      throw error
    })
    if (!requestId) throw new ProviderError('fal', 'unconfirmed', 'No job number returned. Check your fal queue before retrying. A charge may apply.')
    job = { ...job, ticket: requestId }
    saved = rememberMediaJob(job)
  }
  const requestId = job.ticket
  const done = () => forgetMediaJob(job)
  const recover = saved ? 'Send the same request again to collect it without paying twice.'
    : 'Check your fal dashboard for ' + requestId + ' before trying again.'
  try {
    let lostAt = 0
    for (let count = 0; count < 600; count++) {
      signal?.throwIfAborted()
      try {
        const { status, url } = await request({ action: 'status', requestId })
        lostAt = 0
        if (url && /^https:\/\//.test(url)) return { url, done }
        if (status === 'FAILED') {
          done()
          throw Error('fal could not finish this job. Check it in your fal account before you send it again.')
        }
        if (status !== 'IN_QUEUE' && status !== 'IN_PROGRESS')
          throw Error('No result returned. Check the provider queue.')
        progress?.(status === 'IN_QUEUE' ? 'Queued' : 'Rendering')
      } catch (error) {
        if (signal?.aborted || !isDrop(error)) throw error
        lostAt ||= Date.now()
        if (Date.now() - lostAt >= PATIENCE_MS)
          throw new ProviderError('fal', 'network', 'Lost contact with the runner on your computer. fal may still finish the job. ' + recover)
        progress?.('Connection lost. Checking again…')
      }
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
    throw Error('Still processing. ' + recover)
  } catch (err) {
    if (signal?.aborted) {
      try { await request({ action: 'cancel', requestId }, true) }
      catch {
        throw new ProviderError('fal', 'unconfirmed', 'Open your fal queue to stop this job. A charge may apply.')
      }
      done()
      throw new ProviderError('fal', 'cancelled', 'Stop requested. Work already sent may still be charged.')
    }
    throw err
  }
}

// Kept for callers using the original media entry point.
export { runScore } from './score.ts'
