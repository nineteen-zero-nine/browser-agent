import type { Page } from "rebrowser-playwright";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ChallengeType = "recaptcha" | "hcaptcha" | "turnstile" | "interstitial";

export interface ChallengeInfo {
  type: ChallengeType;
  sitekey?: string;
  containerSelector?: string;
}

export interface CaptchaSolver {
  /** Returns the token/response string to inject into the page. */
  solve(info: ChallengeInfo, pageUrl: string): Promise<string>;
}

/**
 * Detect reCAPTCHA, hCaptcha, Cloudflare Turnstile, or browser-challenge
 * interstitials (Cloudflare/DataDome "Just a moment" pages).
 */
export async function detectChallenge(page: Page): Promise<ChallengeInfo | null> {
  return page.evaluate(() => {
    const pageText = `${document.title} ${document.body?.innerText ?? ""}`.toLowerCase();

    // reCAPTCHA
    const gRecaptcha = document.querySelector(".g-recaptcha");
    if (gRecaptcha) {
      return {
        type: "recaptcha" as const,
        sitekey: gRecaptcha.getAttribute("data-sitekey") ?? undefined,
        containerSelector: ".g-recaptcha",
      };
    }
    const recaptchaIframe = document.querySelector(
      'iframe[src*="recaptcha"], iframe[src*="recaptcha.net"], iframe[src*="google.com/recaptcha"]'
    );
    if (recaptchaIframe) {
      const src = recaptchaIframe.getAttribute("src") ?? "";
      const m = src.match(/[?&]k=([^&]+)/);
      return {
        type: "recaptcha" as const,
        sitekey: m?.[1],
        containerSelector: 'iframe[src*="recaptcha"]',
      };
    }

    // hCaptcha
    const hCaptcha = document.querySelector(".h-captcha");
    if (hCaptcha) {
      return {
        type: "hcaptcha" as const,
        sitekey: hCaptcha.getAttribute("data-sitekey") ?? undefined,
        containerSelector: ".h-captcha",
      };
    }
    const hcaptchaIframe = document.querySelector('iframe[src*="hcaptcha.com"]');
    if (hcaptchaIframe) {
      const src = hcaptchaIframe.getAttribute("src") ?? "";
      const m = src.match(/[?&]sitekey=([^&]+)/);
      return {
        type: "hcaptcha" as const,
        sitekey: m?.[1],
        containerSelector: 'iframe[src*="hcaptcha.com"]',
      };
    }

    // Cloudflare Turnstile
    const cfTurnstile = document.querySelector('.cf-turnstile, div[data-sitekey][class*="turnstile"]');
    if (cfTurnstile) {
      return {
        type: "turnstile" as const,
        sitekey: cfTurnstile.getAttribute("data-sitekey") ?? undefined,
        containerSelector: ".cf-turnstile",
      };
    }
    if (document.querySelector('input[name="cf-turnstile-response"]')) {
      return {
        type: "turnstile" as const,
        containerSelector: 'input[name="cf-turnstile-response"]',
      };
    }
    const cfIframe = document.querySelector('iframe[src*="challenges.cloudflare.com"]');
    if (cfIframe) {
      return {
        type: "turnstile" as const,
        containerSelector: 'iframe[src*="challenges.cloudflare.com"]',
      };
    }

    // Cloudflare / DataDome interstitial
    const interstitialSelectors = [
      "#challenge-form",
      "#challenge-running",
      ".cf-browser-verification",
      ".ddchallenge",
      "#px-captcha",
    ];
    const isInterstitial =
      pageText.includes("just a moment") ||
      pageText.includes("checking your browser") ||
      pageText.includes("please wait") ||
      interstitialSelectors.some((sel) => document.querySelector(sel));
    if (isInterstitial) {
      return { type: "interstitial" as const };
    }

    return null;
  });
}

class UnconfiguredSolver implements CaptchaSolver {
  async solve(info: ChallengeInfo): Promise<string> {
    throw new Error(
      `Captcha solver is not configured. Set CAPTCHA_SOLVER=2captcha and CAPTCHA_API_KEY to solve ${info.type}. ` +
        `For interstitials, no solver is needed — the real browser should clear them automatically.`
    );
  }
}

/**
 * Generic 2captcha-compatible polling solver.
 * Works for reCAPTCHA, hCaptcha, and Turnstile.
 */
class PollingCaptchaSolver implements CaptchaSolver {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://2captcha.com"
  ) {}

  async solve(info: ChallengeInfo, pageUrl: string): Promise<string> {
    if (info.type === "interstitial") {
      throw new Error("Interstitial challenges cannot be solved by token services; use a real browser and wait.");
    }
    if (!info.sitekey) {
      throw new Error(`Cannot solve ${info.type}: sitekey not found.`);
    }

    const methodMap: Record<Exclude<ChallengeType, "interstitial">, string> = {
      recaptcha: "userrecaptcha",
      hcaptcha: "hcaptcha",
      turnstile: "turnstile",
    };
    const method = methodMap[info.type];

    // 2captcha-compatible services use different parameter names for the sitekey.
    const keyParam = info.type === "recaptcha" ? "googlekey" : "sitekey";
    const submit = new URLSearchParams({
      key: this.apiKey,
      method,
      [keyParam]: info.sitekey,
      pageurl: pageUrl,
      json: "1",
    });

    const inRes = await fetch(`${this.baseUrl}/in.php`, {
      method: "POST",
      body: submit,
    });
    const inJson = (await inRes.json()) as { status: number; request: string };
    if (inJson.status !== 1) {
      throw new Error(`Captcha service error: ${inJson.request}`);
    }
    const id = inJson.request;

    for (let i = 0; i < 60; i++) {
      await sleep(5000);
      const res = await fetch(
        `${this.baseUrl}/res.php?key=${this.apiKey}&action=get&id=${id}&json=1`
      );
      const json = (await res.json()) as { status: number; request: string };
      if (json.status === 1) {
        return json.request;
      }
      if (json.request !== "CAPCHA_NOT_READY") {
        throw new Error(`Captcha solve failed: ${json.request}`);
      }
    }
    throw new Error("Captcha solve timeout");
  }
}

export function createCaptchaSolver(): CaptchaSolver {
  const solverType = process.env.CAPTCHA_SOLVER;
  const apiKey = process.env.CAPTCHA_API_KEY;

  if (!solverType || solverType === "none") {
    return new UnconfiguredSolver();
  }

  if (solverType === "2captcha") {
    if (!apiKey) throw new Error("CAPTCHA_API_KEY is required when CAPTCHA_SOLVER=2captcha");
    return new PollingCaptchaSolver(apiKey, process.env.CAPTCHA_SERVICE_URL);
  }

  throw new Error(`Unknown CAPTCHA_SOLVER: ${solverType}. Supported: none, 2captcha`);
}

/**
 * Inject a solver token back into the page so the form sees it as completed.
 */
export async function injectToken(page: Page, type: ChallengeType, token: string): Promise<void> {
  await page.evaluate(
    ({ type, token }) => {
      const dispatch = (el: HTMLTextAreaElement | HTMLInputElement) => {
        el.value = token;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };

      const callCallback = (containerSelector: string) => {
        const container = document.querySelector(containerSelector);
        const cbName = container?.getAttribute("data-callback");
        if (cbName) {
          const fn = (window as unknown as Record<string, unknown>)[cbName];
          if (typeof fn === "function") {
            (fn as (token: string) => void)(token);
          }
        }
      };

      if (type === "recaptcha") {
        const el = document.querySelector("textarea#g-recaptcha-response") as HTMLTextAreaElement | null;
        if (el) dispatch(el);
        callCallback(".g-recaptcha");
      } else if (type === "hcaptcha") {
        const el = document.querySelector(
          'textarea[name="h-captcha-response"], textarea[data-hcaptcha-response]'
        ) as HTMLTextAreaElement | null;
        if (el) dispatch(el);
        callCallback(".h-captcha");
      } else if (type === "turnstile") {
        const el = document.querySelector('input[name="cf-turnstile-response"]') as HTMLInputElement | null;
        if (el) dispatch(el);
        callCallback(".cf-turnstile");
      }
    },
    { type, token }
  );
}
