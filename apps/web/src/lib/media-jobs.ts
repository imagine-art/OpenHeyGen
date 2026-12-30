/**
 * Paid fal jobs that were sent but whose result has not arrived yet. The list outlives a reload and is shared by every
 * tab. It holds a digest of each request, never the description, the files or a result link.
 */
export interface MediaJob { id: string; ticket: string | null; sentAt: number }
const KEY = 'ov.media.pending.v1'
const MOST = 50

function readAll(): MediaJob[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((job): job is MediaJob => typeof job?.id === 'string' && Number.isFinite(job.sentAt)
      && (job.ticket === null || typeof job.ticket === 'string' && /^[a-z0-9_-]{1,128}$/i.test(job.ticket))) : []
  } catch { return [] }
}
function writeAll(jobs: MediaJob[]): boolean {
  try {
    if (jobs.length) localStorage.setItem(KEY, JSON.stringify(jobs.slice(-MOST)))
    else localStorage.removeItem(KEY)
    return true
  } catch { return false }
}

/** The runner's address is left out because the launcher can pick another port next time. */
export async function mediaJobId(task: string, input: object): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([task, input]))
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('')
}
export const findMediaJob = (id: string) => readAll().find(job => job.id === id)
/** False when the browser could not save it. */
export const rememberMediaJob = (job: MediaJob) => writeAll([...readAll().filter(other => other.id !== job.id), job])
/** Leaves a newer job for the same request alone. */
export function forgetMediaJob({ id, ticket }: MediaJob): void {
  writeAll(readAll().filter(job => job.id !== id || job.ticket !== ticket))
}
