/**
 * Stealth init script injected into every page before any site JS runs.
 *
 * DESIGN PRINCIPLE: only patch things that Web Workers CANNOT read.
 * CDP's Page.addScriptToEvaluateOnNewDocument (what addInitScript uses)
 * does NOT run inside Web Workers, so any property we patch on the main
 * thread stays raw inside workers — and fingerprint checkers compare
 * exactly that (hasInconsistentWorkerValues). Worker-readable properties
 * (webdriver, languages, hardwareConcurrency, deviceMemory, userAgent,
 * platform, AND WebGL vendor/renderer via OffscreenCanvas)
 * must stay NATIVE so both contexts agree:
 *   - navigator.webdriver is natively FALSE because we launch with
 *     --disable-blink-features=AutomationControlled (no spoof needed)
 *   - hardwareConcurrency/deviceMemory/languages are already real
 * Everything below is window-only and invisible to workers.
 */
export const STEALTH_INIT_SCRIPT = `
(() => {
  if (typeof window === 'undefined') return; // worker context: leave native
  const safe = (fn) => { try { fn(); } catch (_) {} };

  // 1. webdriver: --disable-blink-features=AutomationControlled removes the
  //    property from WorkerNavigator (undefined) but leaves false on the
  //    main thread. Make the main thread match the worker (undefined = falsy,
  //    consistent). Window-only: workers must stay untouched.
  safe(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });

  // 2. window.chrome exists on real Chrome
  safe(() => {
    if (!window.chrome) {
      window.chrome = { runtime: {}, loadTimes: () => {}, csi: () => {} };
    }
  });

  // 3. Non-empty plugin list (window only; workers have no plugins natively)
  safe(() => {
    Object.defineProperty(navigator, 'plugins', {
      get: () => [
        { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer' },
        { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai' },
        { name: 'Native Client', filename: 'internal-nacl-plugin' },
      ],
    });
  });

  // 4. permissions.query must not throw on 'notifications' (classic bot tell)
  safe(() => {
    if (!window.Permissions) return;
    const originalQuery = window.Permissions.prototype.query;
    window.Permissions.prototype.query = (parameters) =>
      parameters?.name === 'notifications'
        ? Promise.resolve({ state: Notification.permission, onchange: null })
        : originalQuery.call(window.Permissions.prototype, parameters);
  });

  // NO WebGL spoofing: workers CAN read GPU vendor/renderer via
  // OffscreenCanvas.getContext('webgl'), and this script doesn't run there —
  // so a spoofed main-thread renderer mismatches the worker's real one.
  // Real Chrome on a real GPU is already consistent. Leave it native.
})();
`;
