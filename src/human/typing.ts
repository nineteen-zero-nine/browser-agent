import type { Page } from "rebrowser-playwright";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (min: number, max: number) => min + Math.random() * (max - min);

/**
 * Type text character by character with human-like timing:
 * - ~60-140ms between keystrokes (varies, faster for common bigrams is overkill here)
 * - longer pauses after spaces and punctuation (word boundaries)
 * - occasional "thinking" pauses
 */
export async function humanType(page: Page, text: string): Promise<void> {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    await page.keyboard.type(ch);

    let delay = rand(55, 140);
    if (ch === " ") delay += rand(20, 90);               // word boundary
    if (/[.,!?;:]/.test(ch)) delay += rand(60, 200);      // punctuation
    if (Math.random() < 0.03) delay += rand(300, 900);    // brief hesitation
    await sleep(delay);
  }
}
