// The script tag: <script src=".../sdk/web/v1/pintiv.js" data-project-key="pk_…" async></script>
// starts pintiv by itself (`data-api-host="staging"` points it at staging; `data-position`,
// `data-offset-x` and `data-offset-y` place its button). It sets one global,
// `window.pintiv`, and loads pintiv-ui.js from its own folder on the first open.
import { createPintiv, type PintivApi } from './core/pintiv.ts';
import type { StuckModule, UiModule } from './shared/types.ts';
import { positionOfTag } from './core/position.ts';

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
    // pintiv-stuck.js (Where people get stuck), from the same folder, only when the config turns it on.
    const stuckUrl = src ? new URL('pintiv-stuck.js', src).href : '';
    const api = createPintiv(
      () => (uiUrl ? (import(/* @vite-ignore */ uiUrl) as Promise<UiModule>) : Promise.reject(new Error('no ui'))),
      () => (stuckUrl ? (import(/* @vite-ignore */ stuckUrl) as Promise<StuckModule>) : Promise.reject(new Error('no stuck'))),
    );
    Object.defineProperty(window, 'pintiv', { value: api, configurable: true, writable: false, enumerable: false });
    const key = script?.dataset.projectKey;
    if (key) {
      const apiHost = script?.dataset.apiHost;
      // data-diagnostics="false": no error reports (pintiv still catches its errors);
      // data-usage-analytics="false": no anonymous counts.
      const d = script?.dataset;
      // data-position="bottom-left", data-offset-x and data-offset-y: where the button sits.
      api.init({
        projectKey: key,
        ...(apiHost ? { apiHost } : {}),
        diagnostics: d?.diagnostics !== 'false',
        usageAnalytics: d?.usageAnalytics !== 'false',
        position: positionOfTag(d),
      });
    }
  } catch {
    // never break the page
  }
})();
