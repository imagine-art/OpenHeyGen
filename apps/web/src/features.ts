/** Page registry. Adding a page = one file in pages/ and one line here. */
import { Aperture, AudioLines, Blocks, BookA, Brush, Cable, CircleUserRound, CodeXml, Files, Film, FolderClosed, House, IdCard, ImageUpscale, Languages, LayoutTemplate, MousePointerClick, PencilRuler, Play, Podcast, Presentation, Scissors, Shuffle, SwatchBook, Trash2, WandSparkles, type LucideIcon } from 'lucide-react';
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/** The icon rail. A section with a title opens a second panel that lists its pages. Home gets one when the first steps are done. */
export type SectionId = 'home' | 'avatar' | 'brand' | 'apps' | 'projects';
export interface Section { id: SectionId; label: string; icon: LucideIcon; /** Where its rail button leads. */ page: string; title?: string; group: 'main' | 'work' }
export const sections: Section[] = [
  { id: 'home', label: 'Home', icon: House, page: 'home', group: 'main' },
  { id: 'avatar', label: 'Avatar', icon: CircleUserRound, page: 'avatar', title: 'Manage avatars', group: 'main' },
  { id: 'brand', label: 'Brand', icon: SwatchBook, page: 'brand', title: 'Brand', group: 'main' },
  { id: 'apps', label: 'Apps', icon: PencilRuler, page: 'apps', title: 'Apps', group: 'main' },
  { id: 'projects', label: 'Projects', icon: FolderClosed, page: 'projects', title: 'Projects', group: 'work' },
];

export interface Feature { page: string; label: string; icon: LucideIcon; section: SectionId; /** false = reached from elsewhere, not listed in the panel. */ listed: boolean; /** The listed page it belongs to, when that is not the first of its section. */ under?: string; Page: LazyExoticComponent<ComponentType> }
export const features: Feature[] = [
  { page: 'home', label: 'Home', icon: House, section: 'home', listed: false, Page: lazy(() => import('./pages/home.tsx')) },
  { page: 'avatar', label: 'Create', icon: CircleUserRound, section: 'avatar', listed: false, Page: lazy(() => import('./pages/avatar.tsx')) },
  { page: 'avatars', label: 'Avatars', icon: CircleUserRound, section: 'avatar', listed: true, Page: lazy(() => import('./pages/avatars.tsx')) },
  { page: 'voices', label: 'Voices', icon: AudioLines, section: 'avatar', listed: true, Page: lazy(() => import('./pages/voices.tsx')) },
  { page: 'brand', label: 'Brand systems', icon: SwatchBook, section: 'brand', listed: true, Page: lazy(() => import('./pages/brand.tsx')) },
  { page: 'templates', label: 'Brand templates', icon: LayoutTemplate, section: 'brand', listed: true, Page: lazy(() => import('./pages/templates.tsx')) },
  { page: 'apps', label: 'Home', icon: House, section: 'apps', listed: true, Page: lazy(() => import('./pages/apps.tsx')) },
  { page: 'integrations', label: 'Integrations', icon: Cable, section: 'apps', listed: true, Page: lazy(() => import('./modules/page.tsx')) },
  { page: 'settings', label: 'AI sources', icon: Blocks, section: 'apps', listed: true, Page: lazy(() => import('./pages/settings.tsx')) },
  { page: 'code', label: 'Make videos from code', icon: CodeXml, section: 'apps', listed: false, Page: lazy(() => import('./pages/code.tsx')) },
  { page: 'translate', label: 'Translate', icon: Languages, section: 'apps', listed: false, Page: lazy(() => import('./pages/translate.tsx')) },
  { page: 'projects', label: 'My projects', icon: FolderClosed, section: 'projects', listed: true, Page: lazy(() => import('./pages/projects.tsx')) },
  { page: 'videos', label: 'Exported videos', icon: Film, section: 'projects', listed: true, Page: lazy(() => import('./pages/videos.tsx')) },
  { page: 'glossary', label: 'Brand glossary', icon: BookA, section: 'brand', listed: true, Page: lazy(() => import('./pages/glossary.tsx')) },
  { page: 'trash', label: 'Trash', icon: Trash2, section: 'projects', listed: true, Page: lazy(() => import('./pages/trash.tsx')) },
  { page: 'watch', label: 'Watch', icon: Play, section: 'projects', listed: false, under: 'videos', Page: lazy(() => import('./pages/watch.tsx')) },
  { page: 'agent', label: 'Video agent', icon: WandSparkles, section: 'apps', listed: false, Page: lazy(() => import('./pages/agent.tsx')) },
  { page: 'creative', label: 'Creative studio', icon: Brush, section: 'apps', listed: false, Page: lazy(() => import('./pages/creative.tsx')) },
  { page: 'podcast', label: 'Video podcast', icon: Podcast, section: 'apps', listed: false, Page: lazy(() => import('./modules/page.tsx')) },
  { page: 'slides', label: 'PPT/PDF to video', icon: Presentation, section: 'apps', listed: false, Page: lazy(() => import('./pages/slides.tsx')) },
  { page: 'cinematic', label: 'Cinematic shots', icon: Aperture, section: 'apps', listed: false, Page: lazy(() => import('./modules/page.tsx')) },
  { page: 'card', label: 'AI business card', icon: IdCard, section: 'apps', listed: false, Page: lazy(() => import('./modules/page.tsx')) },
  { page: 'remix', label: 'Video remix', icon: Shuffle, section: 'apps', listed: false, Page: lazy(() => import('./modules/page.tsx')) },
  { page: 'upscale', label: 'Upscale images and videos', icon: ImageUpscale, section: 'apps', listed: false, Page: lazy(() => import('./modules/page.tsx')) },
  { page: 'interactive', label: 'Interactive video', icon: MousePointerClick, section: 'apps', listed: false, Page: lazy(() => import('./modules/page.tsx')) },
  { page: 'clipping', label: 'AI clipping', icon: Scissors, section: 'apps', listed: false, Page: lazy(() => import('./modules/page.tsx')) },
  { page: 'batch', label: 'Batch mode', icon: Files, section: 'apps', listed: false, Page: lazy(() => import('./pages/batch.tsx')) },
];
export const Studio = lazy(() => import('./editor/studio.tsx'));
