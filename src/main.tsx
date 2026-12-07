import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installErrorLog } from './ui/errorLog.ts';
import './ui/theme/fonts/fonts.css';
import './ui/theme/theme.css';
import { App } from './ui/App.tsx';

installErrorLog();
const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline use and install: register the service worker of the static build,
// only over http(s) and only in production builds.
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http'))
  void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
