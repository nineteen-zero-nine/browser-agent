# browser-agent

Claude-driven browser agent that uses Chrome like a human: Bezier-curve mouse
movement, natural typing cadence, hybrid perception (DOM element index +
screenshots), and stealth patches against common bot detection.

## Setup

```bash
cp .env.example .env   # set LLM_PROVIDER + your API key
npm install
```

## LLM providers

| `LLM_PROVIDER` | Default model | Notes |
|---|---|---|
| `anthropic` | `claude-sonnet-4-5` | needs `ANTHROPIC_API_KEY` |
| `openrouter` | `moonshotai/kimi-k3` | needs `OPENROUTER_API_KEY`; any OpenRouter model works via `AGENT_MODEL` |

Kimi K3 supports image input, so hybrid perception (screenshots + DOM) works
out of the box. For text-only models, set `AGENT_VISION=false`.
Other good OpenRouter picks: `moonshotai/kimi-k3.1-pro`, `moonshotai/kimi-k2.6`.

## Modes

**Autonomous agent** (Claude observes → decides → acts, in a loop):

```bash
npm run agent -- "Go to news.ycombinator.com and summarize the top 3 stories"
```

**Scripted flow** (deterministic steps with human input primitives):

```bash
npm run flow -- example     # src/flows/example.ts
```

Add your own flows in `src/flows/<name>.ts` exporting `run(page)`.
You can mix modes: script the fragile parts (login), hand off to `runAgent()` for the rest.

Built-in flows:
- `example` — Google search with human input
- `fingerprint` — bot.sannysoft.com report + screenshot
- `stealth-audit` — full regression suite (sannysoft + deviceandbrowserinfo),
  exits non-zero if anything flags you. Run after any stealth/browser change:
  `npm run flow -- stealth-audit`

## Architecture

| File | Role |
|---|---|
| `src/agent.ts` | Tool-use agent loop: observe → act → re-observe |
| `src/llm/` | Provider layer (Anthropic / OpenRouter), neutral message format |
| `src/perception.ts` | Numbered interactive elements + page state (+ screenshot in agent loop) |
| `src/actions.ts` | Tool executor: click, type, scroll, navigate, ... |
| `src/human/mouse.ts` | Bezier mouse paths, overshoot, jitter, human click timing |
| `src/human/typing.ts` | Per-char typing with realistic delays |
| `src/stealth.ts` | Init script: webdriver, plugins, WebGL, permissions, chrome obj |
| `src/browser.ts` | Real Chrome launch, persistent profile, anti-automation flags |

## Stealth notes

- Uses your **real Chrome** (`channel: "chrome"`), not bundled Chromium.
- Default **headed** mode — headless is a detection signal. `HEADLESS=true` for testing only.
- Persistent profile in `./.profile` keeps cookies/history (set `PROFILE_DIR` to change).
- Built on **rebrowser-playwright** (drop-in Playwright replacement) which patches
  the CDP `Runtime.enable` leak — the main Playwright-specific tell used by
  Cloudflare/DataDome. The runtime fix is on by default; advanced tuning via
  `REBROWSER_PATCHES_RUNTIME_FIX_MODE` env var (see rebrowser-patches docs).
- Tune `LLM_PROVIDER`, `AGENT_MODEL`, `AGENT_MAX_STEPS`, `AGENT_VISION` in `.env`.

Be aware: bypassing bot detection may violate sites' Terms of Service. Use for
testing/automation you own or are authorized to perform.
