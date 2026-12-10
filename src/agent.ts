import type { Page } from "rebrowser-playwright";
import { executeAction } from "./actions.js";
import { createLLM } from "./llm/index.js";
import type { AgentMessage, ContentBlock, ImageBlock, TextBlock, ToolDef } from "./llm/types.js";
import { describeState, perceive } from "./perception.js";

const MAX_STEPS = Number(process.env.AGENT_MAX_STEPS ?? 30);

const SYSTEM = `You are a web-browsing agent controlling a real Chrome browser.

Each turn you receive:
1. A screenshot of the current page
2. A numbered list of visible interactive elements with their coordinates

You act by calling exactly one tool per turn. Rules:
- Prefer clicking elements by index; use click_xy only when no element fits (canvas, sliders).
- After navigation or major page changes, look at the new state before continuing.
- If a cookie/consent dialog appears, dismiss it first.
- If you encounter a CAPTCHA or anti-bot challenge (reCAPTCHA, hCaptcha, Cloudflare Turnstile, or an interstitial), call the solve_captcha tool first.
- If solve_captcha fails, fall back to solving the image grid visually with click_xy using the screenshot.
- If you get stuck on a login wall or the challenge cannot be solved, call done with an explanation.
- Work step by step. Don't give up early; try scrolling, waiting, or alternate elements.
- When the task is complete, call done with the result/answer.

Anti-detection: act like a human — don't hammer actions, scroll before clicking when content is far down, and don't interact with elements faster than a person could read them.`;

const TOOLS: ToolDef[] = [
  {
    name: "navigate",
    description: "Navigate the browser to a URL",
    inputSchema: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
  },
  {
    name: "click",
    description: "Click an interactive element by its index from the elements list",
    inputSchema: { type: "object", properties: { index: { type: "number" } }, required: ["index"] },
  },
  {
    name: "click_xy",
    description: "Click raw viewport coordinates (fallback for canvas/maps/sliders)",
    inputSchema: {
      type: "object",
      properties: { x: { type: "number" }, y: { type: "number" } },
      required: ["x", "y"],
    },
  },
  {
    name: "hover",
    description: "Hover over an element (reveals dropdown menus)",
    inputSchema: { type: "object", properties: { index: { type: "number" } }, required: ["index"] },
  },
  {
    name: "type",
    description: "Click an input element and type text into it with human timing",
    inputSchema: {
      type: "object",
      properties: {
        index: { type: "number" },
        text: { type: "string" },
        submit: { type: "boolean", description: "Press Enter after typing" },
      },
      required: ["index", "text"],
    },
  },
  {
    name: "press_key",
    description: "Press a keyboard key (Enter, Tab, Escape, ArrowDown, ...)",
    inputSchema: { type: "object", properties: { key: { type: "string" } }, required: ["key"] },
  },
  {
    name: "scroll",
    description: "Scroll the page up or down",
    inputSchema: {
      type: "object",
      properties: {
        direction: { type: "string", enum: ["up", "down"] },
        amount: { type: "number", description: "Pixels, default 600" },
      },
      required: ["direction"],
    },
  },
  {
    name: "wait",
    description: "Wait for the page to load or change (max 10000ms)",
    inputSchema: { type: "object", properties: { ms: { type: "number" } }, required: ["ms"] },
  },
  {
    name: "solve_captcha",
    description:
      "Detect and solve a CAPTCHA or anti-bot challenge (reCAPTCHA, hCaptcha, Cloudflare Turnstile, or an interstitial). " +
      "Token-based challenges require CAPTCHA_SOLVER and CAPTCHA_API_KEY env vars. Interstitials are waited out.",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "done",
    description: "Declare the task finished and report the result",
    inputSchema: {
      type: "object",
      properties: {
        result: { type: "string", description: "Answer or summary of what was accomplished" },
        success: { type: "boolean" },
      },
      required: ["result", "success"],
    },
  },
];

export interface AgentRunResult {
  success: boolean;
  result: string;
  steps: number;
}

async function observe(page: Page, vision: boolean): Promise<(TextBlock | ImageBlock)[]> {
  const state = await perceive(page);
  const blocks: (TextBlock | ImageBlock)[] = [{ type: "text", text: describeState(state) }];
  if (vision) {
    const screenshot = await page.screenshot({ type: "jpeg", quality: 55 });
    blocks.push({ type: "image", data: screenshot.toString("base64") });
  }
  return blocks;
}

/**
 * Run the agent loop: observe -> LLM picks a tool -> execute -> repeat.
 * Fresh observation is attached to each tool result so the model always
 * sees the current page state. Provider (Claude / OpenRouter) is selected
 * via env — see src/llm/index.ts.
 */
export async function runAgent(page: Page, task: string): Promise<AgentRunResult> {
  const llm = createLLM();
  console.log(`Using ${llm.model} (vision: ${llm.vision})`);

  const messages: AgentMessage[] = [
    {
      role: "user",
      content: [
        { type: "text", text: `TASK: ${task}\n\nCurrent browser state:` },
        ...(await observe(page, llm.vision)),
      ],
    },
  ];

  // Loop detector: if the model repeats the exact same failing call, the
  // tool result gets an escalating correction. Weak models otherwise hammer
  // a stale element index until max steps (observed with kimi-k3).
  let lastSig = "";
  let failStreak = 0;

  for (let step = 1; step <= MAX_STEPS; step++) {
    const turn = await llm.provider.chat(SYSTEM, TOOLS, messages);
    messages.push(turn.assistantMessage);

    if (!turn.toolUse) {
      // Model replied with plain text — nudge it to use a tool
      messages.push({ role: "user", content: [{ type: "text", text: "Use a tool to continue, or call done." }] });
      continue;
    }

    const state = await perceive(page);
    console.log(`[step ${step}] ${turn.toolUse.name}`, JSON.stringify(turn.toolUse.input));

    if (turn.toolUse.name === "done") {
      const input = turn.toolUse.input as { result: string; success: boolean };
      return { success: input.success, result: input.result, steps: step };
    }

    const result = await executeAction(page, turn.toolUse.name, turn.toolUse.input, state.elements);
    console.log(`          -> ${result.message}`);

    const sig = `${turn.toolUse.name}:${JSON.stringify(turn.toolUse.input)}`;
    if (!result.ok && sig === lastSig) {
      failStreak++;
    } else {
      failStreak = 0;
    }
    lastSig = sig;

    let prefix = result.message;
    if (failStreak >= 2) {
      prefix =
        `STOP: this exact action has now failed ${failStreak + 1} times in a row. ` +
        `The element indices below are CURRENT — re-read them and choose a DIFFERENT action ` +
        `(different element, scroll, click_xy, or done). Do not repeat this call.\n\n` +
        result.message;
    }

    // Fresh observation inside the tool result (hybrid perception)
    const observation = await observe(page, llm.vision);
    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          toolUseId: turn.toolUse.id,
          content: [{ type: "text", text: `${prefix}\n\nNew browser state:` }, ...observation],
        },
      ],
    });
  }

  return { success: false, result: `Stopped: reached max steps (${MAX_STEPS})`, steps: MAX_STEPS };
}
