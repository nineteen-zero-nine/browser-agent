import { createAnthropicProvider } from "./anthropic.js";
import { createOpenRouterProvider } from "./openrouter.js";
import type { LLMProvider } from "./types.js";

export interface LLMConfig {
  provider: LLMProvider;
  model: string;
  vision: boolean;
}

/**
 * Env-driven provider selection:
 *   LLM_PROVIDER=anthropic|openrouter   (default: anthropic)
 *   AGENT_MODEL=<model id>              (default per provider)
 *   AGENT_VISION=true|false             (default: true)
 */
export function createLLM(): LLMConfig {
  const providerName = (process.env.LLM_PROVIDER ?? "anthropic").toLowerCase();
  const vision = (process.env.AGENT_VISION ?? "true") !== "false";

  switch (providerName) {
    case "openrouter": {
      const model = process.env.AGENT_MODEL ?? "moonshotai/kimi-k3";
      return { provider: createOpenRouterProvider(model), model, vision };
    }
    case "anthropic": {
      const model = process.env.AGENT_MODEL ?? "claude-sonnet-4-5";
      return { provider: createAnthropicProvider(model), model, vision };
    }
    default:
      throw new Error(`Unknown LLM_PROVIDER "${providerName}" (use "anthropic" or "openrouter")`);
  }
}

export type { AgentMessage, ContentBlock, LLMProvider, ToolDef } from "./types.js";
