/**
 * Where the buttons and text of a phone app cover a full-screen vertical video. These are approximate:
 * the apps change their layout and publish different numbers for ads and normal posts.
 * Each value is a fraction of the frame.
 */
export interface SafeZone { id: 'tiktok' | 'reels' | 'shorts'; name: string; top: number; right: number; bottom: number; left: number }
export const SAFE_ZONES: SafeZone[] = [
  { id: 'tiktok', name: 'TikTok', top: 0.08, right: 0.13, bottom: 0.2, left: 0.04 },
  { id: 'reels', name: 'Reels', top: 0.11, right: 0.11, bottom: 0.2, left: 0.04 },
  { id: 'shorts', name: 'Shorts', top: 0.1, right: 0.13, bottom: 0.18, left: 0.04 },
];
export interface Area { name: string; x: number; y: number; w: number; h: number; hidden?: boolean }

/** The names of the layers that reach into a covered edge. A full-frame picture is meant to, so it is left out. */
export function coveredBy(zone: SafeZone, areas: readonly Area[]): string[] {
  const slack = 0.005;
  return areas.filter((a) => !a.hidden && !(a.w >= 0.95 && a.h >= 0.95)
    && (a.x < zone.left - slack || a.y < zone.top - slack || a.x + a.w > 1 - zone.right + slack || a.y + a.h > 1 - zone.bottom + slack)).map((a) => a.name);
}
export const captionCovered = (zone: SafeZone, span: { top: number; bottom: number }): boolean => span.top < zone.top || span.bottom > 1 - zone.bottom;
