// The script tag: <script src=".../sdk/web/v1/pintiv.js" data-project-key="pk_…" async></script>
// starts pintiv by itself (`data-api-host="staging"` points it at staging). It sets one global,
// `window.pintiv`, and loads pintiv-ui.js from its own folder on the first open.
import { createPintiv, type PintivApi } from './core/pintiv.ts';
import type { UiModule } from './shared/types.ts';

declare global {
  interface Window {
    pintiv?: PintivApi;
  }
}

(() => {
  try {
    // pintiv's own instance only: an element with id="pintiv" also shows up as window.pintiv.
    const prev: unknown = window.pintiv;
    if (prev && typeof (prev as PintivApi).init === 'function' && typeof (prev as PintivApi).version === 'string') return;
    const script = document.currentScript as HTMLScriptElement | null;
    const src = script?.src ?? '';
    const uiUrl = src ? new URL('pintiv-ui.js', src).href : '';
    const api = createPintiv(() => (uiUrl ? (import(/* @vite-ignore */ uiUrl) as Promise<UiModule>) : Promise.reject(new Error('no ui'))));
    Object.defineProperty(window, 'pintiv', { value: api, configurable: true, writable: false, enumerable: false });
    const key = script?.dataset.projectKey;
    if (key) {
      const apiHost = script?.dataset.apiHost;
      // data-diagnostics="false": no error reports (pintiv still catches its errors).
      api.init({ projectKey: key, ...(apiHost ? { apiHost } : {}), ...(script?.dataset.diagnostics === 'false' ? { diagnostics: false } : {}) });
    }
  } catch {
    // never break the page
  }
})();
