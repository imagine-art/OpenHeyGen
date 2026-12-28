import { BRAND, BrandMark, IconButton } from '@openheygen/ui-theme';
import { CodeXml, Menu, PanelLeft, UserRound, UserRoundPlus, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { sections, type Section, type SectionId } from '../features.ts';
import { StubButton } from '../stubs/ui.tsx';
import { Panel, type Place } from './panel.tsx';
import { Preferences } from './preferences.tsx';
import { AskPill } from './top-actions.tsx';
import { useDialog } from './use-dialog.ts';

interface RailProps { page: string; section: SectionId | undefined; onNavigate?: () => void; /** Above the sections. */ top?: ReactNode; /** Above the buttons at the bottom. */ foot?: ReactNode }
function Rail({ page, section, onNavigate, top, foot }: RailProps) {
  const [menu, setMenu] = useState(false);
  return <div className="sh-rail">{top}
    <nav aria-label="Main"><ul>{sections.map((s, i) => <li key={s.id} className={i && s.group !== sections[i - 1]!.group ? 'sh-apart' : undefined}>
      <a className="sh-tile" data-section={s.id} href={`#/${s.page}`} aria-current={s.id !== section ? undefined : s.page === page ? 'page' : 'true'} onClick={s.id === 'home' ? onNavigate : undefined}><i>{s.id === 'home' ? <BrandMark size={32} /> : <s.icon size={24} strokeWidth={1.75} aria-hidden="true" />}</i>{s.label}</a></li>)}</ul></nav>
    <div className="sh-foot">{foot}
      <a className="icon-btn" href="#/code" aria-label="Make videos from code" title="Make videos from code" aria-current={page === 'code' ? 'page' : undefined} onClick={onNavigate}><CodeXml size={22} aria-hidden="true" /></a>
      <StubButton stub="invite-people" className="icon-btn" aria-label="Invite people"><UserRoundPlus size={21} aria-hidden="true" /></StubButton>
      <button type="button" className="sh-me" aria-haspopup="dialog" aria-label="Preferences" title="Preferences" onClick={() => setMenu(true)}><UserRound size={18} aria-hidden="true" /></button></div>
    <dialog className="sh-menu" aria-label="Preferences" {...useDialog(menu, () => setMenu(false))}>{menu ? <Preferences onNavigate={() => { setMenu(false); onNavigate?.(); }} /> : null}</dialog>
  </div>;
}
/** The icon rail, with the second panel of the current section joined to it. */
export function Sidebar({ page, id, section, open, moving, onToggle, onMoved }: Place & { section: Section | undefined; open: boolean; moving: boolean; onToggle: () => void; onMoved: () => void }) {
  const panel = section?.title ? section : null;
  // Hiding the panel removes the button that was pressed, so the one that undoes it takes the focus.
  const side = useRef<HTMLElement>(null); const pressed = useRef(false);
  const toggle = () => { pressed.current = true; onToggle(); };
  useEffect(() => { if (pressed.current) side.current?.querySelector<HTMLElement>('.sh-toggle')?.focus(); pressed.current = false; }, [open]);
  const button = (label: string) => <IconButton label={`${label} the ${panel?.title} menu`} className="sh-toggle" onClick={toggle}><PanelLeft size={18} strokeWidth={1.75} /></IconButton>;
  return <aside ref={side} className={`sh-side ${panel && open ? 'sh-open' : ''} ${moving ? 'sh-moving' : ''}`} onTransitionEnd={(e) => { if (e.target === e.currentTarget) onMoved(); }}>
    <Rail page={page} section={section?.id} foot={panel && !open ? button('Show') : null} />
    {panel && open ? <Panel section={panel} page={page} id={id} head={<div className="sh-panel-head"><h2>{panel.title}</h2>{button('Hide')}</div>} /> : null}
  </aside>;
}

/** Phones: a bar on top, and the rail with its panel in a drawer. */
export function TopBar({ onMenu, children }: { onMenu: () => void; children: ReactNode }) {
  return <header className="sh-top"><IconButton label="Open menu" outlined aria-haspopup="dialog" onClick={onMenu}><Menu size={18} strokeWidth={1.75} /></IconButton><a className="btn sh-skip" href="#/home">{BRAND.name}, home</a>{children}</header>;
}
/** Choosing a section shows its panel and stays open, so its other pages are one tap away. */
export function Drawer({ open, onClose, page, id, section }: Place & { section: Section | undefined; open: boolean; onClose: () => void }) {
  return <dialog className="sh-drawer" aria-label="Menu" {...useDialog(open, onClose)}>{open ? <div className="sh-drawer-in">
    <Rail page={page} section={section?.id} onNavigate={onClose} top={<IconButton label="Close menu" onClick={onClose}><X size={20} /></IconButton>} />
    {section ? <Panel section={section} page={page} id={id} phone onNavigate={onClose} head={<><AskPill /><div className="sh-panel-head"><h2>{section.title ?? 'Create'}</h2></div></>} /> : <div className="sh-panel"><AskPill /></div>}
  </div> : null}</dialog>;
}
