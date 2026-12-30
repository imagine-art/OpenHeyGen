import { useId, useRef, useState, type ReactNode } from 'react';
import { useAnchored } from '../../shell/use-anchored.ts';
import { useLinger } from '../../shell/use-linger.ts';

const EDGE = 8;
/** A button with a small panel under it. The browser's own popover layer handles Escape, outside clicks and clipping. */
export function Pop({ label, trigger, className = 'btn', width = 240, end, disabled, children }: { label: string; trigger: ReactNode; className?: string; width?: number; /** Lines up with the right side of the button. */ end?: boolean; disabled?: boolean; children: (close: () => void) => ReactNode }) {
  const id = useId(); const button = useRef<HTMLButtonElement>(null); const panel = useRef<HTMLDivElement>(null); const [open, setOpen] = useState(false); const filled = useLinger(open);
  const place = () => {
    const b = button.current?.getBoundingClientRect(); const p = panel.current;
    if (!b || !p) return;
    const below = b.bottom + EDGE; const h = p.offsetHeight; const w = p.offsetWidth || width;
    p.style.left = `${Math.max(EDGE, Math.min(end ? b.right - w : b.left, innerWidth - w - EDGE))}px`;
    p.style.top = `${below + h > innerHeight - EDGE ? Math.max(EDGE, b.top - h - EDGE) : below}px`;
  };
  useAnchored(open, button, panel);
  return <>
    <button ref={button} type="button" disabled={disabled} className={className} aria-label={label} aria-haspopup="dialog" aria-expanded={open} popoverTarget={id}>{trigger}</button>
    <div ref={panel} id={id} popover="auto" className="pg-menu pg-pop" style={{ width }} role="dialog" aria-label={label} onBeforeToggle={(e) => { if (e.newState === 'open') setOpen(true); }}
      onToggle={(e) => { if (e.newState === 'closed') setOpen(false); else { place(); panel.current?.querySelector<HTMLElement>('input, button:not(:disabled), select')?.focus({ preventScroll: true }); } }}>{filled ? children(() => { panel.current?.hidePopover(); button.current?.focus(); }) : null}</div>
  </>;
}
