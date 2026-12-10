/**
 * Stealth init script injected into every page before any site JS runs.
 *
 * LESSON LEARNED: with real Chrome (channel: "chrome") + rebrowser-patches,
 * almost every JS-level patch is a net negative — fingerprint checkers look
 * for exactly the artifacts patching creates:
 *   - navigator.plugins spoof → plain array fails instanceof PluginArray,
 *     lacks item()/namedItem(), and has no matching mimeTypes entries.
 *   - overriding Permissions.prototype.query → .toString() no longer
 *     returns "[native code]".
 *   - defineProperty(navigator, 'webdriver') → own property on the
 *     navigator instance; real browsers only have it on the prototype.
 * Real Chrome already has native plugins, native permissions, and
 * window.chrome; --disable-blink-features=AutomationControlled makes
 * navigator.webdriver natively false; rebrowser-patches hides the CDP
 * Runtime.enable leak. The most undetectable page JS is no page JS.
 *
 * The script is kept (empty) so call sites don't change — add a patch here
 * ONLY if a checker fails without it AND the patch is worker-safe and
 * toString-safe.
 */
export const STEALTH_INIT_SCRIPT = `
(() => {
  if (typeof window === 'undefined') return; // worker context: leave native
  // Intentionally empty — see header comment.
})();
`;
