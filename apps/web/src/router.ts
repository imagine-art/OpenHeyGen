/** Hash routes, because GitHub Pages cannot rewrite paths. An empty one is the public page, the app starts at home. */
import { useSyncExternalStore } from 'react';
export interface Route { page: string; id: string | null; query: URLSearchParams }
const address = () => location.hash || '#/';
/** The page that stays open while it works, whatever the address says. */
let held: string | null = null;
const read = () => held ?? address();
/** go(BACK) goes to the page the browser was opening when a held page stopped it. */
export const BACK = 'back';
function safeDecode(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}
export function parseRoute(hash: string): Route {
  const [path = '', q = ''] = hash.replace(/^#\/?/, '').split('?');
  const [page = '', id] = path.split('/');
  // Existing links open the workspace tool or account directly.
  if (page==='platform' && id==='mcp') return {page:'mcp',id:null,query:new URLSearchParams(q)};
  if (page==='pricing' || (page==='platform' && id==='pricing')) return {page:'account',id:null,query:new URLSearchParams(q)};
  // These tools already have full workspaces. Render those directly so reload,
  // history, keyboard shortcuts and the normal file pickers all behave alike.
  if (page === 'platform' && id === 'templates') {
    const query = new URLSearchParams(q);
    if (!query.has('tab')) query.set('tab', 'recommended');
    return { page: 'templates', id: null, query };
  }
  if (page === 'tool' && (id === 'powerpoint-to-video' || id === 'ai-podcast-generator'))
    return { page: id === 'powerpoint-to-video' ? 'slides' : 'podcast', id: null, query: new URLSearchParams(q) };
  return { page: page || 'landing', id: id ? safeDecode(id) : null, query: new URLSearchParams(q) };
}
function subscribe(onChange: () => void) {
  // Back can restore the previous URL before the queued hashchange fires.
  addEventListener('popstate', onChange);
  addEventListener('hashchange', onChange);
  return () => {
    removeEventListener('popstate', onChange);
    removeEventListener('hashchange', onChange);
  };
}
export function useRoute(): Route { return parseRoute(useSyncExternalStore(subscribe, read)); }
/** Keeps this page open while it works. Back has already changed the address when we hear of it, so put the address back and let the page ask. Returns a function that lets go. */
export function holdPage(onLeave: () => void): () => void {
  const page = held = address();
  const off = subscribe(() => {
    if (!held || address() === page) return;
    history.pushState(null, '', page);
    onLeave();
  });
  return () => { off(); held = null; };
}
/** go('studio/abc'), go('settings'), go(BACK) */
export function go(path: string): void {
  // The app only calls this once the user may leave, so stop holding the page.
  held = null;
  if (path === BACK) history.back(); else location.hash = `#/${path}`;
}
