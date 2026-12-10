import type { Page } from "rebrowser-playwright";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (min: number, max: number) => min + Math.random() * (max - min);

/**
 * Type text character by character with human-like timing:
 * - REAL key hold time: keyboard.type() fires keydown+keyup ~0ms apart,
 *   which behavioral analyzers flag instantly — humans hold keys 45-120ms.
 *   So we down(), hold, up() per character.
 * - ~60-140ms between keystrokes, longer pauses at word boundaries/punctuation
 * - occasional "thinking" pauses
 */
export async function humanType(page: Page, text: string, opts?: { typos?: boolean }): Promise<void> {
  const typos = opts?.typos ?? true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    // ~4% of letters: hit a neighboring key, notice, backspace, retype.
    // Error-free text at a steady cadence is a strong automation signal.
    if (typos && /[a-z]/.test(ch) && Math.random() < 0.04) {
      const wrong = String.fromCharCode(ch.charCodeAt(0) + (Math.random() < 0.5 ? 1 : -1));
      await pressKey(page, wrong);
      await sleep(rand(120, 350));                       // notice the mistake
      await pressKey(page, "Backspace");
      await sleep(rand(150, 400));                       // re-aim
    }

    await pressKey(page, ch);

    // Inter-key timing: HEAVY-TAILED, not uniform. Behavioral analyzers
    // compute stdDev/mean of keydown-to-keydown intervals — a uniform
    // rand(55,140) gives CV ~0.17 (robotic); real typing is ~0.5+ because
    // of bursts, easy bigrams, and hesitations. Mixture model:
    //   20% burst (fast roll between easy keys)
    //   75% normal exponential
    //    5% hesitation pause
    const r = Math.random();
    let delay: number;
    if (r < 0.2) {
      delay = rand(30, 80); // burst
    } else if (r < 0.95) {
      delay = 60 - Math.log(1 - Math.random()) * 130; // exponential, mean ~190
      delay = Math.min(delay, 900);
    } else {
      delay = rand(500, 1500); // hesitation
    }
    const prev = i > 0 ? text[i - 1] : "";
    if (/[.,!?;:]/.test(prev)) delay += rand(60, 200);    // after punctuation
    if (prev === " ") delay += rand(20, 90);              // word-initial letter
    await sleep(delay);
  }
}

// Characters that need Shift on US/UK QWERTY layouts
const SHIFTED = new Set("ABCDEFGHIJKLMNOPQRSTUVWXYZ~!@#$%^&*()_+{}|:\"<>?".split(""));

/**
 * Single keystroke with realistic physics. CRITICAL: shifted characters
 * must produce a real Shift keydown FIRST (keyboard.down/up of the char
 * alone reports modifiers in the event flags but fires no Shift key event —
 * behavioral analyzers count modifier key events, and "typed '@' and 'C'
 * with zero modifier keydowns" is a definitive bot tell).
 */
async function pressKey(page: Page, key: string): Promise<void> {
  const needShift = key.length === 1 && SHIFTED.has(key);
  if (needShift) {
    await page.keyboard.down("Shift");
    await sleep(rand(20, 70)); // hand coordination lag
  }
  await page.keyboard.down(key);
  await sleep(rand(45, 120)); // physical key hold time
  await page.keyboard.up(key);
  if (needShift) {
    await sleep(rand(10, 60));
    await page.keyboard.up("Shift");
  }
}
