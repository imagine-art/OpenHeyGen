/** Loading pictures and videos from blobs. Every object URL made here is released here. */

function waitFor(target: EventTarget, done: string, failed: string, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (ok: boolean) => { clearTimeout(timer); target.removeEventListener(done, yes); target.removeEventListener(failed, no); resolve(ok); };
    const yes = () => finish(true); const no = () => finish(false);
    const timer = setTimeout(no, ms);
    target.addEventListener(done, yes); target.addEventListener(failed, no);
  });
}

export async function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}

export interface MediaInfo { durationSec?: number; width?: number; height?: number }
/** Size and length for a new asset. Returns nothing rather than a guess when the browser cannot tell. */
export async function probeMedia(kind: 'image' | 'audio' | 'video', blob: Blob): Promise<MediaInfo> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return {};
  if (kind === 'image') {
    const img = await loadImage(blob).catch(() => null);
    return img?.naturalWidth ? { width: img.naturalWidth, height: img.naturalHeight } : {};
  }
  const url = URL.createObjectURL(blob);
  const el = document.createElement(kind);
  try {
    el.preload = 'metadata'; el.src = url;
    if (!await waitFor(el, 'loadedmetadata', 'error', 5000)) return {};
    const size = el instanceof HTMLVideoElement && el.videoWidth ? { width: el.videoWidth, height: el.videoHeight } : {};
    return Number.isFinite(el.duration) ? { ...size, durationSec: el.duration } : size;
  } finally { el.removeAttribute('src'); el.load(); URL.revokeObjectURL(url); }
}

/** A muted, silent-by-design video whose frames are painted on the canvas. The voice is always a separate track. */
export class FrameVideo {
  readonly el = document.createElement('video');
  failed = false;
  private readonly url: string;
  constructor(blob: Blob) {
    this.url = URL.createObjectURL(blob);
    Object.assign(this.el, { muted: true, defaultMuted: true, playsInline: true, preload: 'auto' });
    this.el.addEventListener('error', this.fail);
    this.el.src = this.url;
    this.el.load();
  }
  private readonly fail = () => { this.failed = true; };
  get ready(): boolean { return this.el.readyState >= 2 && !this.el.seeking; }
  /** Shows the frame for a moment in the clip. Resolves false if it could not be read. */
  async seek(sec: number): Promise<boolean> {
    const { el } = this;
    if (el.readyState < 2 && !this.failed && !await waitFor(el, 'loadeddata', 'error', 15_000)) this.failed = true;
    if (this.failed) return false;
    const target = Math.max(0, Math.min(sec, (Number.isFinite(el.duration) ? el.duration : sec) - 0.04));
    if (Math.abs(el.currentTime - target) > 0.02) { el.currentTime = target; if (el.seeking) await waitFor(el, 'seeked', 'error', 5000); }
    return !this.failed;
  }
  /** Keeps the picture with the voice. Small drift is corrected by speed, large drift by a jump. */
  follow(sec: number, rate = 1): void {
    const { el } = this;
    if (this.failed || !this.ready || sec >= el.duration) return;
    const drift = el.currentTime - sec;
    if (Math.abs(drift) > 0.3) el.currentTime = sec;
    else el.playbackRate = rate * (Math.abs(drift) > 0.04 ? Math.max(0.85, Math.min(1.15, 1 - drift / rate)) : 1);
    if (el.paused && !el.ended) el.play().catch(() => undefined);
  }
  destroy(): void {
    this.el.removeEventListener('error', this.fail);
    this.el.pause(); this.el.removeAttribute('src'); this.el.load();
    URL.revokeObjectURL(this.url);
  }
}
