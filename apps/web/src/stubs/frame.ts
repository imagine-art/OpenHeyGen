import type { StubList } from './types.ts';

export const frame = {
  'ask-assistant': {
    title: 'Ask Vee',
    will: 'Vee will be a helper you can ask about the app, or tell to do something in it, such as "make a tall version of my last video".',
    needs: 'A chat panel that opens from this button, a text model behind the provider contract, and a short list of actions the helper may take in the app.',
    runs: 'runner', start: 'apps/web/src/shell/top-actions.tsx',
  },
  'invite-people': {
    title: 'Invite people',
    will: 'You will be able to invite others, so you can work on the same projects.',
    needs: 'Accounts, shared storage for projects and rights per person. Projects are kept only in this browser today, so this needs a server first.',
    runs: 'account', start: 'apps/web/src/shell/sidebar.tsx', instead: { label: 'Open projects', href: '#/projects' },
  },
  'home-attach': {
    title: 'Add pictures and documents',
    will: 'Files you add will be used in the video: pictures as scenes, documents as the source of the script.',
    needs: 'A file list on the composer that saves pictures as assets and places them on scenes, and a reader for documents.',
    runs: 'page', start: 'apps/web/src/pages/home/composer.tsx',
  },
} as const satisfies StubList;
