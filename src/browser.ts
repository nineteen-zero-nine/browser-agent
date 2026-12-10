import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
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
 *
 * UPGRADE PATH: for maximum evasion against Cloudflare/DataDome, look at
 * rebrowser-playwright — it patches the CDP Runtime.enable leak that stock
 * Playwright emits on every new frame. That leak is the #1 way modern bot
 * detection fingerprints Playwright specifically.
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
    context = await chromium.launchPersistentContext(opts.userDataDir, {
      ...launchOpts,
      viewport: null, // use real window size
      locale: "en-US",
      timezoneId: "America/New_York",
    });
  } else {
    browser = await chromium.launch(launchOpts);
    context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: "en-US",
      timezoneId: "America/New_York",
      colorScheme: "light",
    });
  }

  await context.addInitScript(STEALTH_INIT_SCRIPT);

  const page = context.pages()[0] ?? (await context.newPage());
  return { browser: browser as Browser, context, page };
}

export async function closeBrowser(session: BrowserSession): Promise<void> {
  await session.context.close().catch(() => {});
  await session.browser?.close().catch(() => {});
}
