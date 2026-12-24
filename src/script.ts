// The script tag: <script src=".../sdk/web/v1/pintiv.js" data-project-key="pk_…" async></script>
// starts pintiv by itself (`data-api-host="staging"` points it at staging; `data-position`,
// `data-offset-x` and `data-offset-y` place its button). It sets one global,
// `window.pintiv`, and loads pintiv-ui.js from its own folder on the first open.
import { createPintiv, type PintivApi } from './core/pintiv.ts';
import type { LiveModule, StuckModule, UiModule } from './shared/types.ts';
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
    // A file from the same folder: pintiv-ui.js on the first open; pintiv-stuck.js (Where people get
    // stuck) and pintiv-live.js (the change signal) only when the config turns them on.
    const load = <T>(file: string): Promise<T> => (src ? (import(/* @vite-ignore */ new URL(file, src).href) as Promise<T>) : Promise.reject(new Error(file)));
    const api = createPintiv(
      () => load<UiModule>('pintiv-ui.js'),
      () => load<StuckModule>('pintiv-stuck.js'),
      () => load<LiveModule>('pintiv-live.js'),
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
