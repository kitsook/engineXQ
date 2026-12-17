import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@/core/i18n';
import './index.css';
import App from './App';

const COI_RELOAD_KEY = 'enginexq.coiReloaded';

/**
 * On static hosts without custom HTTP headers (such as GitHub Pages),
 * our unified Service Worker injects COOP/COEP headers so SharedArrayBuffer
 * (Pikafish WASM pthreads) works. On the very first visit before the SW takes
 * control, reload once after activation to enable cross-origin isolation.
 */
function ensureCrossOriginIsolationViaSw(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  if (window.crossOriginIsolated) {
    window.sessionStorage.removeItem(COI_RELOAD_KEY);
    return;
  }

  if (window.sessionStorage.getItem(COI_RELOAD_KEY) === '1') {
    return;
  }

  const triggerReload = () => {
    if (!window.crossOriginIsolated && window.sessionStorage.getItem(COI_RELOAD_KEY) !== '1') {
      window.sessionStorage.setItem(COI_RELOAD_KEY, '1');
      window.location.reload();
    }
  };

  navigator.serviceWorker.addEventListener('controllerchange', triggerReload, { once: true });
  void navigator.serviceWorker.ready.then(() => {
    if (navigator.serviceWorker.controller) {
      triggerReload();
    }
  });
}

registerSW({ immediate: true });
ensureCrossOriginIsolationViaSw();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
