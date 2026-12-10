/** Provider-neutral message format shared by the agent loop and adapters */

export type TextBlock = { type: "text"; text: string };
export type ImageBlock = { type: "image"; data: string }; // base64 JPEG
export type ToolUseBlock = {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
};
export type ToolResultBlock = {
  type: "tool_result";
  toolUseId: string;
  content: (TextBlock | ImageBlock)[];
};
export type ContentBlock = TextBlock | ImageBlock | ToolUseBlock | ToolResultBlock;

export interface AgentMessage {
  role: "user" | "assistant";
  content: ContentBlock[];
}

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>; // JSON Schema
}

export interface TurnResult {
  text?: string;
  toolUse?: { id: string; name: string; input: Record<string, unknown> };
  /** Neutral assistant message to append to history */
  assistantMessage: AgentMessage;
}

export interface LLMProvider {
  chat(system: string, tools: ToolDef[], messages: AgentMessage[]): Promise<TurnResult>;
}
