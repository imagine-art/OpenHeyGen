import '@openheygen/ui-theme/theme.css';
import { openStore } from '@openheygen/studio-core';
import { BRAND } from '@openheygen/ui-theme';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Root } from './root.tsx';
import { AppProvider } from './services.tsx';

document.title = BRAND.name;
const root = createRoot(document.getElementById('root')!);
// The local runner opens this address in a browser without a window. See render/render.ts.
const ticket = /^#\/render\?ticket=([\w-]+)$/.exec(location.hash)?.[1];
openStore().then(
  (store) => ticket ? void import('./render/render.ts').then((m) => m.renderForRunner(store, ticket)) : root.render(<StrictMode><AppProvider store={store}><Root /></AppProvider></StrictMode>),
  () => root.render(<div className="empty"><h3>This browser is blocking storage</h3><p>Projects are saved in your browser. Turn off private mode or allow site data, then reload.</p></div>),
);
