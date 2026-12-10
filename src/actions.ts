import type { Page } from "rebrowser-playwright";
import { createCaptchaSolver, detectChallenge, injectToken } from "./captcha.js";
import { humanClick, humanMouseMove, humanScroll, idleWander } from "./human/mouse.js";
import { humanType } from "./human/typing.js";
import type { PageElement } from "./perception.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (min: number, max: number) => min + Math.random() * (max - min);

export interface ActionResult {
  ok: boolean;
  message: string;
}

/** Pick a random point inside an element's box — humans don't click dead center */
function pointIn(el: PageElement) {
  return {
    x: el.x + el.w * rand(0.3, 0.7),
    y: el.y + el.h * rand(0.3, 0.7),
  };
}

export async function executeAction(
  page: Page,
  name: string,
  input: Record<string, unknown>,
  elements: PageElement[]
): Promise<ActionResult> {
  const noEl = (index: unknown): ActionResult => ({
    ok: false,
    message: `No element with index ${index} (valid indices: 0..${elements.length - 1}). Pick an index from the CURRENT elements list.`,
  });

  try {
    switch (name) {
      case "navigate": {
        await page.goto(String(input.url), { waitUntil: "domcontentloaded", timeout: 30_000 });
        await sleep(rand(800, 2000)); // humans look at the page after it loads
        await idleWander(page, 2 + Math.floor(rand(0, 3))); // scanning the page
        return { ok: true, message: `Navigated to ${page.url()}` };
      }

      case "click": {
        const el = elements[Number(input.index)];
        if (!el) return noEl(input.index);
        const p = pointIn(el);
        await humanClick(page, p.x, p.y);
        await sleep(rand(500, 1200));
        return { ok: true, message: `Clicked element ${el.index} (${el.tag} "${el.text}")` };
      }

      case "click_xy": {
        // Fallback for canvas elements, sliders, map pins, etc.
        await humanClick(page, Number(input.x), Number(input.y));
        await sleep(rand(500, 1200));
        return { ok: true, message: `Clicked at (${input.x}, ${input.y})` };
      }

      case "hover": {
        const el = elements[Number(input.index)];
        if (!el) return noEl(input.index);
        const p = pointIn(el);
        await humanMouseMove(page, p.x, p.y);
        await sleep(rand(400, 900));
        return { ok: true, message: `Hovered element ${el.index}` };
      }

      case "type": {
        const el = elements[Number(input.index)];
        if (!el) return noEl(input.index);
        const p = pointIn(el);
        await humanClick(page, p.x, p.y); // focus the field like a human
        await sleep(rand(150, 400));
        await humanType(page, String(input.text));
        if (input.submit) {
          await sleep(rand(200, 500));
          await page.keyboard.press("Enter");
        }
        await sleep(rand(400, 900));
        return { ok: true, message: `Typed into element ${el.index}` };
      }

      case "press_key": {
        await page.keyboard.press(String(input.key));
        await sleep(rand(300, 700));
        return { ok: true, message: `Pressed ${input.key}` };
      }

      case "scroll": {
        const amount = Number(input.amount ?? 600) * (input.direction === "up" ? -1 : 1);
        await humanScroll(page, amount);
        return { ok: true, message: `Scrolled ${input.direction ?? "down"}` };
      }

      case "wait": {
        await sleep(Math.min(Number(input.ms ?? 1000), 10_000));
        return { ok: true, message: "Waited" };
      }

      case "solve_captcha": {
        let challenge = await detectChallenge(page);
        if (!challenge) {
          await sleep(1200); // challenge may still be rendering
          challenge = await detectChallenge(page);
        }
        if (!challenge) {
          return { ok: false, message: "No recognized captcha or challenge detected on the page." };
        }

        if (challenge.type === "interstitial") {
          // Real Chrome should clear Cloudflare/DataDome JS challenges automatically.
          for (let i = 0; i < 30; i++) {
            await sleep(1000);
            const still = await detectChallenge(page);
            if (!still || still.type !== "interstitial") {
              return { ok: true, message: "Interstitial challenge cleared." };
            }
          }
          return { ok: false, message: "Interstitial challenge did not clear automatically." };
        }

        try {
          const solver = createCaptchaSolver();
          const token = await solver.solve(challenge, page.url());
          await injectToken(page, challenge.type, token);
          return {
            ok: true,
            message: `Solved ${challenge.type} challenge (sitekey ${challenge.sitekey ?? "n/a"}) and injected token.`,
          };
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          return {
            ok: false,
            message:
              `Token solver failed for ${challenge.type}: ${reason}. ` +
              `Fallback: use the screenshot and click_xy to click the correct challenge tiles, then click Verify/Submit.`,
          };
        }
      }

      default:
        return { ok: false, message: `Unknown action: ${name}` };
    }
  } catch (err) {
    return { ok: false, message: `Action failed: ${err instanceof Error ? err.message : String(err)}` };
  }
}
