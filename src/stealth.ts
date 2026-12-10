/**
 * Stealth init script injected into every page before any site JS runs.
 * Patches the most common automation fingerprints.
 * (For the strongest evasion, see note in browser.ts about rebrowser-patches.)
 */
export const STEALTH_INIT_SCRIPT = `
// 1. The big one: hide the webdriver flag
Object.defineProperty(navigator, 'webdriver', { get: () => undefined });

// 2. window.chrome exists on real Chrome
if (!window.chrome) {
  window.chrome = { runtime: {}, loadTimes: () => {}, csi: () => {} };
}

// 3. Realistic languages
Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });

// 4. Non-empty plugin list (headless/automated browsers often have 0)
Object.defineProperty(navigator, 'plugins', {
  get: () => [
    { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer' },
    { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai' },
    { name: 'Native Client', filename: 'internal-nacl-plugin' },
  ],
});

// 5. permissions.query must not throw on 'notifications' (classic bot tell)
const originalQuery = window.Permissions?.prototype?.query;
if (originalQuery) {
  window.Permissions.prototype.query = (parameters) =>
    parameters?.name === 'notifications'
      ? Promise.resolve({ state: Notification.permission, onchange: null })
      : originalQuery.call(window.Permissions.prototype, parameters);
}

// 6. Spoof WebGL vendor/renderer (headless returns "Google SwiftShader")
const getParameter = WebGLRenderingContext.prototype.getParameter;
WebGLRenderingContext.prototype.getParameter = function (parameter) {
  if (parameter === 37445) return 'Google Inc. (Apple)';                       // UNMASKED_VENDOR_WEBGL
  if (parameter === 37446) return 'ANGLE (Apple, Apple M-series, OpenGL 4.1)'; // UNMASKED_RENDERER_WEBGL
  return getParameter.call(this, parameter);
};

// 7. Plausible hardware values
Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
`;
