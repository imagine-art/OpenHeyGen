import type { StubList } from './types.ts';

export const studio = {
  'studio-recorder': {
    title: 'Screen recorder', runs: 'page', start: 'apps/web/src/editor/panels/recorder.tsx',
    will: 'Records your screen, a window or a tab, and puts the recording in the scene.',
    needs: 'Screen capture with getDisplayMedia, a video element type in the contracts package, and drawing and export of that type in studio-core.',
  },
  'studio-interactivity': {
    title: 'Interactivity', runs: 'page', start: 'apps/web/src/editor/panels/interactivity.tsx',
    will: 'Adds buttons, questions and jumps between scenes that viewers can press while they watch.',
    needs: 'A data shape for actions on a scene, an export as a web page that plays them, and a player for that page. A plain video file cannot hold them.',
  },
  'studio-comments': {
    title: 'Comments', runs: 'account', start: 'apps/web/src/editor/topbar.tsx',
    will: 'Lets other people leave comments on a scene and answer each other.',
    needs: 'A service with accounts that stores comments. Notes for yourself already work and stay in the project.',
  },
  'studio-voice-director': {
    title: 'Voice director', runs: 'runner', start: 'apps/web/src/editor/voice.tsx',
    will: 'You say how a line should sound, such as calmer or more excited, and the voice follows.',
    needs: 'A delivery field on the voice stage in the contracts package, and a voice module that can follow it.',
  },
  'studio-remove-background': {
    title: 'Remove the background', runs: 'runner', start: 'apps/web/src/editor/toolbar.tsx',
    will: 'Cuts the person or object out of its picture, so the background of the scene shows behind it.',
    needs: 'A new stage in the contracts package and a cut-out model for photos and moving pictures.',
  },
  'studio-ai-edit': {
    title: 'Edit a picture with AI', runs: 'runner', start: 'apps/web/src/editor/toolbar.tsx',
    will: 'You describe a change, and a new version of the picture takes its place.',
    needs: 'An edit method on the image stage in the contracts package and an image model that takes a picture and words. Show the cost before it runs.',
  },
  'studio-avatar-motion': {
    title: 'Animate the avatar', runs: 'page', start: 'apps/web/src/editor/toolbar.tsx',
    will: 'Makes the avatar fade, slide or grow at the start and end of a scene, as other layers can.',
    needs: 'Motion settings on the avatar layout in the contracts package, and drawFrame using layerPose for the avatar as it does for layers.',
  },
  'studio-preview-speed': {
    title: 'Preview speed', runs: 'page', start: 'packages/studio-core/src/render.ts',
    will: 'Plays the preview slower or faster. The exported video keeps its normal speed.',
    needs: 'A rate on createPreview that moves the clock, the sound and the scene videos together.',
  },
} as const satisfies StubList;
