import { chromium, type Browser, type BrowserContext, type Page } from "rebrowser-playwright";
import { STEALTH_INIT_SCRIPT } from "./stealth.js";

export interface BrowserSession {
  browser: Browser;
  context: BrowserContext;
  page: Page;
}

/**
 * Launch a stealthy browser session.
 *
 * Key decisions:
 * - Uses REAL Chrome (channel: "chrome") instead of bundled Chromium — real
 *   binaries have correct fingerprints, codecs, and TLS behavior.
 * - headless: false — headless is detectable; if you need headless, the new
 *   headless mode (chromium's --headless=new) is used, which is much better
 *   than old headless, but still weaker than headed.
 * - Removes --enable-automation and sets --disable-blink-features.
 * - Built on rebrowser-playwright: patches the CDP Runtime.enable leak that
 *   stock Playwright emits on every new frame — the #1 Playwright-specific
 *   tell used by Cloudflare/DataDome. Runtime fix is enabled by default;
 *   tune via REBROWSER_PATCHES_RUNTIME_FIX_MODE (see rebrowser-patches docs).
 */
export async function launchBrowser(opts?: {
  headless?: boolean;
  userDataDir?: string; // persistent profile = cookies/history = more human
}): Promise<BrowserSession> {
  const headless = opts?.headless ?? process.env.HEADLESS === "true";

  const commonArgs = [
    "--disable-blink-features=AutomationControlled",
    "--disable-features=AutomationControlled",
    "--no-first-run",
    "--no-default-browser-check",
    "--start-maximized",
  ];

  const launchOpts = {
    headless,
    channel: "chrome" as const, // real Chrome binary
    args: commonArgs,
    ignoreDefaultArgs: ["--enable-automation"],
  };

  let context: BrowserContext;
  let browser: Browser | null = null;

  if (opts?.userDataDir) {
    // Persistent context: keeps cookies/localStorage between runs — behaves
    // like a returning human visitor rather than a fresh incognito bot.
    // NOTE: no `locale` override — Playwright rewrites navigator.languages on
    // the main thread only, which mismatches Web Workers (bot-detection tell).
    context = await chromium.launchPersistentContext(opts.userDataDir, {
      ...launchOpts,
      viewport: null, // use real window size
      // NO timezoneId override: a hardcoded tz that disagrees with the IP's
      // geolocation is a classic proxy tell. Inherit the system timezone.
    });
  } else {
    browser = await chromium.launch(launchOpts);
    context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: "light",
    });
  }

  await context.addInitScript(STEALTH_INIT_SCRIPT);

  // Bundlers (esbuild/tsx) may inject a `__name` helper for function-name
  // preservation. Functions passed to page.evaluate are serialized into the
  // page, so that helper must exist in the page context. This is a no-op if
  // the helper is not referenced.
  await context.addInitScript(
    "(() => { if (typeof globalThis.__name === 'undefined') globalThis.__name = (target) => target; })();"
  );

  const page = context.pages()[0] ?? (await context.newPage());
  return { browser: browser as Browser, context, page };
}

export async function closeBrowser(session: BrowserSession): Promise<void> {
  await session.context.close().catch(() => {});
  await session.browser?.close().catch(() => {});
}
