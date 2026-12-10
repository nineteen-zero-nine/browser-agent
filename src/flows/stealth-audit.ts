import type { Page } from "rebrowser-playwright";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface CheckResult {
  name: string;
  value: string;
  flagged: boolean;
}

/**
 * Combined stealth regression test. Runs every checker and exits non-zero
 * if anything flags us — use after any change to stealth/browser config.
 *
 *   npm run flow -- stealth-audit
 */

async function auditSannysoft(page: Page): Promise<CheckResult[]> {
  await page.goto("https://bot.sannysoft.com", { waitUntil: "networkidle", timeout: 30_000 });
  await sleep(2500);
  return page.evaluate(() => {
    return Array.from(document.querySelectorAll("table tr"))
      .map((row) => {
        const cells = Array.from(row.querySelectorAll("th, td"));
        const name = cells[0]?.textContent?.trim() ?? "";
        const value = cells[1]?.textContent?.trim() ?? "";
        const flagged = cells.some((c) => {
          const color = getComputedStyle(c).color;
          return /rgb\(2\d\d,\s*[0-5]?\d,\s*[0-5]?\d\)/.test(color) || color.includes("255, 0");
        });
        return { name, value, flagged };
      })
      .filter((r) => r.name);
  });
}

async function auditDeviceAndBrowserInfo(page: Page): Promise<CheckResult[]> {
  await page.goto("https://deviceandbrowserinfo.com/are_you_a_bot", {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  // Verdict element gets .is-human or .is-bot when the server responds
  await page.waitForSelector("#resultsBotTest.is-human, #resultsBotTest.is-bot", { timeout: 30_000 });
  await sleep(500);

  const raw = await page.evaluate(() => document.getElementById("jsonResult")?.textContent ?? "{}");
  const results = JSON.parse(raw) as { isBot?: boolean; details?: Record<string, unknown> };
  const entries = Object.entries(results.details ?? results);
  return entries
    .filter(([, v]) => typeof v === "boolean")
    .map(([name, v]) => ({ name, value: String(v), flagged: v === true }));
}

export async function run(page: Page): Promise<void> {
  const suites: { name: string; run: () => Promise<CheckResult[]> }[] = [
    { name: "bot.sannysoft.com", run: () => auditSannysoft(page) },
    { name: "deviceandbrowserinfo.com/are_you_a_bot", run: () => auditDeviceAndBrowserInfo(page) },
  ];

  let totalFlagged = 0;
  let totalChecks = 0;

  for (const suite of suites) {
    console.log(`\n=== ${suite.name} ===`);
    try {
      const results = await suite.run();
      const flagged = results.filter((r) => r.flagged);
      for (const r of results) {
        if (r.flagged) console.log(`  ❌ FAIL  ${r.name}: ${r.value.slice(0, 80)}`);
      }
      console.log(`  ${flagged.length === 0 ? "✅" : "❌"} ${results.length - flagged.length}/${results.length} checks passed`);
      if (flagged.length === 0) {
        console.log("  (all clear — pass details suppressed, failures would be listed above)");
      }
      totalFlagged += flagged.length;
      totalChecks += results.length;
    } catch (err) {
      console.log(`  ⚠️  suite failed to run: ${err instanceof Error ? err.message : String(err)}`);
      totalFlagged += 1;
    }
  }

  console.log(`\n=== SUMMARY: ${totalChecks - totalFlagged}/${totalChecks} checks passed ===`);
  if (totalFlagged > 0) {
    console.log("❌ Stealth regression detected");
    process.exitCode = 1;
  } else {
    console.log("✅ Undetected everywhere");
  }
}
