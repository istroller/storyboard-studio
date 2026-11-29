/**
 * Website entry point: the same renderer as the desktop app, with the browser
 * bridge (webApi) standing in for Electron.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { webApi } from './webApi.ts';
import { App } from '../renderer/App.tsx';
import '../renderer/styles.css';

window.api = webApi;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
