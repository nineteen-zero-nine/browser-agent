import OpenAI from "openai";
import type { AgentMessage, ContentBlock, LLMProvider, TurnResult } from "./types.js";

type Msg = OpenAI.ChatCompletionMessageParam;

/**
 * Convert neutral messages to OpenAI chat format.
 * Notes:
 * - tool_result blocks become `tool` role messages (text only in OpenAI format)
 * - screenshots inside tool results are re-emitted as a following user message
 */
function toOpenAI(messages: AgentMessage[]): Msg[] {
  const out: Msg[] = [];

  for (const m of messages) {
    if (m.role === "assistant") {
      const text = m.content
        .filter((b): b is Extract<ContentBlock, { type: "text" }> => b.type === "text")
        .map((b) => b.text)
        .join("\n");
      const calls = m.content.filter(
        (b): b is Extract<ContentBlock, { type: "tool_use" }> => b.type === "tool_use"
      );
      out.push({
        role: "assistant",
        content: text || null,
        tool_calls: calls.length
          ? calls.map((c) => ({
              id: c.id,
              type: "function" as const,
              function: { name: c.name, arguments: JSON.stringify(c.input) },
            }))
          : undefined,
      });
      continue;
    }

    // user message: may mix text / image / tool_result blocks
    let parts: OpenAI.ChatCompletionContentPart[] = [];
    const flushParts = () => {
      if (parts.length) {
        out.push({ role: "user", content: parts });
        parts = [];
      }
    };

    for (const b of m.content) {
      if (b.type === "tool_result") {
        flushParts();
        const texts = b.content
          .filter((c): c is Extract<ContentBlock, { type: "text" }> => c.type === "text")
          .map((c) => c.text)
          .join("\n");
        out.push({ role: "tool", tool_call_id: b.toolUseId, content: texts || "ok" });
        const imgs = b.content.filter(
          (c): c is Extract<ContentBlock, { type: "image" }> => c.type === "image"
        );
        if (imgs.length) {
          out.push({
            role: "user",
            content: [
              { type: "text", text: "Current page screenshot:" },
              ...imgs.map(
                (i): OpenAI.ChatCompletionContentPart => ({
                  type: "image_url",
                  image_url: { url: `data:image/jpeg;base64,${i.data}` },
                })
              ),
            ],
          });
        }
      } else if (b.type === "image") {
        parts.push({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${b.data}` } });
      } else if (b.type === "text") {
        parts.push({ type: "text", text: b.text });
      }
    }
    flushParts();
  }

  return out;
}

export function createOpenRouterProvider(model: string): LLMProvider {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set (see .env.example)");

  const client = new OpenAI({
    baseURL: "https://openrouter.ai/api/v1",
    apiKey,
    defaultHeaders: { "X-Title": "browser-agent" },
  });

  return {
    async chat(system, tools, messages) {
      const response = await client.chat.completions.create({
        model,
        max_tokens: 1024,
        messages: [{ role: "system", content: system }, ...toOpenAI(messages)],
        tools: tools.map((t) => ({
          type: "function" as const,
          function: { name: t.name, description: t.description, parameters: t.inputSchema },
        })),
        tool_choice: "auto",
      });

      const msg = response.choices[0]?.message;
      const call = msg?.tool_calls?.find(
        (c): c is OpenAI.ChatCompletionMessageFunctionToolCall => c.type === "function"
      );

      const assistantContent: ContentBlock[] = [];
      if (msg?.content) assistantContent.push({ type: "text", text: msg.content });

      const result: TurnResult = {
        text: msg?.content ?? undefined,
        assistantMessage: { role: "assistant", content: assistantContent },
      };

      if (call) {
        let input: Record<string, unknown> = {};
        try {
          input = JSON.parse(call.function.arguments || "{}");
        } catch {
          input = {};
        }
        const toolUse: ContentBlock = { type: "tool_use", id: call.id, name: call.function.name, input };
        assistantContent.push(toolUse);
        result.toolUse = { id: call.id, name: call.function.name, input };
      }

      return result;
    },
  };
}
