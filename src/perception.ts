import type { Page } from "rebrowser-playwright";

export interface PageElement {
  index: number;
  tag: string;
  role?: string;
  type?: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PageState {
  url: string;
  title: string;
  elements: PageElement[];
  viewport: { width: number; height: number };
  scrollY: number;
}

/**
 * Extract visible, interactive elements and give each an index the LLM can
 * reference ("click element 7"). Coordinates are included so Claude can also
 * click raw x,y as a fallback (canvas maps, sliders, etc.).
 */
export async function perceive(page: Page): Promise<PageState> {
  const elements = await page.evaluate(() => {
    const selector = [
      "a[href]", "button", "input", "textarea", "select", "summary",
      '[role="button"]', '[role="link"]', '[role="textbox"]', '[role="combobox"]',
      '[role="checkbox"]', '[role="tab"]', '[role="menuitem"]',
      "[onclick]", '[contenteditable="true"]', '[tabindex]:not([tabindex="-1"])',
    ].join(",");

    const results: any[] = [];
    let i = 0;
    for (const el of Array.from(document.querySelectorAll(selector))) {
      if (i >= 150) break;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (rect.width < 2 || rect.height < 2) continue;
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) continue;
      if (rect.bottom < 0 || rect.top > innerHeight) continue; // viewport only
      if ((el as HTMLInputElement).disabled) continue;

      const htmlEl = el as HTMLElement;
      const text = (
        htmlEl.innerText ||
        (el as HTMLInputElement).value ||
        el.getAttribute("aria-label") ||
        el.getAttribute("placeholder") ||
        el.getAttribute("title") ||
        ""
      ).trim().replace(/\s+/g, " ").slice(0, 80);

      results.push({
        index: i++,
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute("role") ?? undefined,
        type: el.getAttribute("type") ?? undefined,
        text,
        x: Math.round(rect.x), y: Math.round(rect.y),
        w: Math.round(rect.width), h: Math.round(rect.height),
      });
    }
    return results;
  });

  const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
  return {
    url: page.url(),
    title: await page.title(),
    elements,
    viewport,
    scrollY: await page.evaluate(() => Math.round(scrollY)),
  };
}

/** Compact text rendering of the page state for the LLM prompt */
export function describeState(state: PageState): string {
  const lines = state.elements.map(
    (e) =>
      `[${e.index}] <${e.tag}${e.role ? ` role=${e.role}` : ""}${e.type ? ` type=${e.type}` : ""}>` +
      ` "${e.text}" @ (${e.x},${e.y} ${e.w}x${e.h})`
  );
  return [
    `URL: ${state.url}`,
    `Title: ${state.title}`,
    `ScrollY: ${state.scrollY} | Viewport: ${state.viewport.width}x${state.viewport.height}`,
    `Interactive elements (${state.elements.length}):`,
    ...lines,
  ].join("\n");
}
