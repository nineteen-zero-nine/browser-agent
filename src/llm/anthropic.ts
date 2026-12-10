import Anthropic from "@anthropic-ai/sdk";
import type { AgentMessage, ContentBlock, LLMProvider, ToolDef, TurnResult } from "./types.js";

function toAnthropicBlock(block: ContentBlock): Anthropic.ContentBlockParam {
  switch (block.type) {
    case "text":
      return { type: "text", text: block.text };
    case "image":
      return {
        type: "image",
        source: { type: "base64", media_type: "image/jpeg", data: block.data },
      };
    case "tool_use":
      return { type: "tool_use", id: block.id, name: block.name, input: block.input };
    case "tool_result":
      return {
        type: "tool_result",
        tool_use_id: block.toolUseId,
        content: block.content.map(toAnthropicBlock) as (Anthropic.TextBlockParam | Anthropic.ImageBlockParam)[],
      };
  }
}

export function createAnthropicProvider(model: string): LLMProvider {
  const client = new Anthropic();

  return {
    async chat(system, tools, messages) {
      const response = await client.messages.create({
        model,
        max_tokens: 1024,
        system,
        tools: tools.map(
          (t): Anthropic.Tool => ({ name: t.name, description: t.description, input_schema: t.inputSchema as Anthropic.Tool.InputSchema })
        ),
        messages: messages.map(
          (m): Anthropic.MessageParam => ({ role: m.role, content: m.content.map(toAnthropicBlock) })
        ),
      });

      const textBlock = response.content.find((b) => b.type === "text");
      const toolUseBlock = response.content.find((b) => b.type === "tool_use");

      const result: TurnResult = {
        assistantMessage: { role: "assistant", content: response.content as unknown as ContentBlock[] },
      };
      if (textBlock && textBlock.type === "text") result.text = textBlock.text;
      if (toolUseBlock && toolUseBlock.type === "tool_use") {
        result.toolUse = { id: toolUseBlock.id, name: toolUseBlock.name, input: toolUseBlock.input as Record<string, unknown> };
      }
      return result;
    },
  };
}
