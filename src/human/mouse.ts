import type { Page } from "rebrowser-playwright";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (min: number, max: number) => min + Math.random() * (max - min);

// Track cursor position per page (Playwright doesn't expose it)
const positions = new WeakMap<Page, { x: number; y: number }>();
export const cursorPos = (page: Page) => positions.get(page) ?? { x: 0, y: 0 };

/** Cubic bezier interpolation */
function bezier(t: number, p0: number, p1: number, p2: number, p3: number) {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

/** Ease-in-out so the cursor accelerates then decelerates like a hand */
function easeInOut(t: number) {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

/**
 * Move the mouse to (x, y) along a curved path with variable speed,
 * occasional overshoot + correction, and micro-jitter.
 */
export async function humanMouseMove(page: Page, x: number, y: number): Promise<void> {
  const from = cursorPos(page);
  const dist = Math.hypot(x - from.x, y - from.y);
  if (dist < 2) return;

  // More steps for longer distances, capped
  const steps = Math.max(12, Math.min(80, Math.round(dist / 8)));

  // Random control points produce a natural arc (perpendicular offset)
  const perpX = -(y - from.y) / (dist || 1);
  const perpY = (x - from.x) / (dist || 1);
  const curve = rand(-0.35, 0.35) * dist;
  const c1 = { x: from.x + (x - from.x) * rand(0.15, 0.35) + perpX * curve, y: from.y + (y - from.y) * rand(0.15, 0.35) + perpY * curve };
  const c2 = { x: from.x + (x - from.x) * rand(0.65, 0.85) - perpX * curve * 0.5, y: from.y + (y - from.y) * rand(0.65, 0.85) - perpY * curve * 0.5 };

  for (let i = 1; i <= steps; i++) {
    const t = easeInOut(i / steps);
    const px = bezier(t, from.x, c1.x, c2.x, x) + rand(-1, 1);
    const py = bezier(t, from.y, c1.y, c2.y, y) + rand(-1, 1);
    await page.mouse.move(px, py);
    // Variable delay: faster mid-flight, slower at the ends
    const edge = Math.min(i / steps, 1 - i / steps);
    await sleep(rand(2, 6) + (1 - edge * 4) * rand(2, 10));
  }

  // ~15% of the time: overshoot slightly and correct (very human)
  if (Math.random() < 0.15 && dist > 60) {
    const ox = x + rand(-12, 12);
    const oy = y + rand(-12, 12);
    await page.mouse.move(ox, oy);
    await sleep(rand(40, 120));
    await page.mouse.move(x + rand(-1.5, 1.5), y + rand(-1.5, 1.5));
  }

  positions.set(page, { x, y });
}

/** Move to a point, pause, and click with human press/release timing */
export async function humanClick(page: Page, x: number, y: number): Promise<void> {
  await humanMouseMove(page, x, y);
  await sleep(rand(60, 180)); // hand settles before pressing
  await page.mouse.down();
  await sleep(rand(55, 130)); // physical click duration
  await page.mouse.up();
  await sleep(rand(80, 250)); // post-click reaction time
}

/** Scroll the wheel in several small steps, like a finger on a wheel */
export async function humanScroll(page: Page, deltaY: number): Promise<void> {
  let remaining = deltaY;
  while (Math.abs(remaining) > 0) {
    const step = Math.sign(remaining) * Math.min(Math.abs(remaining), rand(60, 160));
    await page.mouse.wheel(0, step);
    remaining -= step;
    await sleep(rand(30, 120));
    if (Math.random() < 0.12) await sleep(rand(200, 600)); // brief reading pause
  }
}
