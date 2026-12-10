import type { Page } from "rebrowser-playwright";
import { humanScroll } from "../human/mouse.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Visits bot.sannysoft.com — a classic fingerprint checker that renders a
 * table of tests with red (failed/bot-like) and green (passed) cells.
 * Prints results and saves a screenshot to ./fingerprint-report.png
 */
export async function run(page: Page): Promise<void> {
  await page.goto("https://bot.sannysoft.com", { waitUntil: "networkidle", timeout: 30_000 });
  await sleep(2500); // let the tests finish rendering

  const results = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll("table tr"));
    return rows.map((row) => {
      const cells = Array.from(row.querySelectorAll("th, td"));
      const name = cells[0]?.textContent?.trim() ?? "";
      const value = cells[1]?.textContent?.trim() ?? "";
      // failed cells are styled reddish by the site
      const failed = cells.some((c) => {
        const color = getComputedStyle(c).color;
        return /rgb\(2\d\d,\s*[0-5]?\d,\s*[0-5]?\d\)/.test(color) || color.includes("255, 0") || color.includes("255,0");
      });
      return { name, value, failed };
    }).filter((r) => r.name);
  });

  console.log("\n=== FINGERPRINT REPORT (bot.sannysoft.com) ===");
  let fails = 0;
  for (const r of results) {
    if (r.failed) fails++;
    console.log(`${r.failed ? "❌ FAIL" : "✅ ok  "}  ${r.name}: ${r.value.slice(0, 70)}`);
  }
  console.log(`\n${results.length - fails}/${results.length} checks passed`);

  await humanScroll(page, 400);
  await page.screenshot({ path: "fingerprint-report.png", fullPage: true });
  console.log("Screenshot saved to fingerprint-report.png");
}
