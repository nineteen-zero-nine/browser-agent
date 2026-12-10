import type { Page } from "rebrowser-playwright";
import { humanClick, humanScroll } from "../human/mouse.js";
import { humanType } from "../human/typing.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Scripted-flow mode: deterministic steps, but still using the human input
 * primitives so it behaves like a person. Mix and match with runAgent()
 * for semi-autonomous flows (e.g. script the login, agent the rest).
 */
export async function run(page: Page): Promise<void> {
  await page.goto("https://www.google.com", { waitUntil: "domcontentloaded" });
  await sleep(1200);

  // Focus the search box like a human and type
  const box = page.locator('textarea[name="q"], input[name="q"]').first();
  const bb = await box.boundingBox();
  if (bb) await humanClick(page, bb.x + bb.width / 2, bb.y + bb.height / 2);
  await humanType(page, "playwright stealth browser automation");
  await sleep(400);
  await page.keyboard.press("Enter");

  await page.waitForLoadState("domcontentloaded");
  await sleep(1500);
  await humanScroll(page, 700);

  console.log("Example flow done. Page title:", await page.title());
}
