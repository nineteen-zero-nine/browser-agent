import type { Page } from "rebrowser-playwright";
import { humanClick, humanMouseMove, idleWander } from "../human/mouse.js";
import { humanType } from "../human/typing.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (min: number, max: number) => min + Math.random() * (max - min);

/**
 * Controlled experiment for deviceandbrowserinfo.com/are_you_a_bot_interactions.
 * Runs a maximally human session (wander, hover, hesitate, typos) and prints
 * diagnostics + the verdict. Bypasses the LLM agent so behavior is
 * reproducible run-to-run.
 *
 *   npm run flow -- interactions
 */
export async function run(page: Page): Promise<void> {
  // --- diagnostics: is the OS window actually focused? do we see the payload?
  const posts: { url: string; size: number }[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST") {
      posts.push({ url: req.url(), size: req.postData()?.length ?? 0 });
      if (req.url().includes("fingerprint_bot_test")) {
        void import("node:fs").then((fs) =>
          fs.writeFileSync("/tmp/bot_payload.bin", req.postData() ?? "")
        );
      }
    }
  });

  await page.goto("https://deviceandbrowserinfo.com/are_you_a_bot_interactions", {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  await sleep(rand(1500, 2500));

  console.log("hasFocus:", await page.evaluate(() => document.hasFocus()));
  console.log("visibilityState:", await page.evaluate(() => document.visibilityState));

  const center = async (selector: string) => {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error(`no box for ${selector}`);
    return { x: box.x + box.width * rand(0.3, 0.7), y: box.y + box.height * rand(0.3, 0.7) };
  };

  // --- human session: scan the page, then fill the form leisurely
  await idleWander(page, 4);
  await sleep(rand(800, 1500));

  const email = await center("#email");
  await humanMouseMove(page, email.x, email.y);
  await sleep(rand(300, 700)); // read the label
  await humanClick(page, email.x, email.y);
  await sleep(rand(400, 800));
  await humanType(page, "marie.dubois@gmail.com");
  await sleep(rand(600, 1200));

  const pwd = await center("#password");
  await humanMouseMove(page, pwd.x, pwd.y); // hand travels field to field
  await sleep(rand(250, 600));
  await humanClick(page, pwd.x, pwd.y);
  await sleep(rand(500, 1000)); // "thinking of a password"
  await humanType(page, "Croissant#2026");
  await sleep(rand(700, 1300));

  const btn = await center('#loginForm button[type="submit"]');
  await humanMouseMove(page, btn.x, btn.y);
  await sleep(rand(400, 900)); // final read-through before committing
  await humanClick(page, btn.x, btn.y);

  // --- verdict
  await page
    .waitForSelector("#resultsBotTest.is-human, #resultsBotTest.is-bot", { timeout: 30_000 })
    .catch(() => {});
  await sleep(1000);

  const raw = await page.evaluate(() => document.getElementById("jsonResult")?.textContent ?? "{}");
  console.log("\n=== FULL RESULT JSON ===");
  try {
    console.log(JSON.stringify(JSON.parse(raw), null, 2));
  } catch {
    console.log(raw.slice(0, 2000));
  }

  console.log("\nPOST requests seen:");
  for (const p of posts) console.log(`  ${p.size}b  ${p.url}`);
}
