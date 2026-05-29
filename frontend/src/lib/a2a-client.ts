/** A2A JSON-RPC client for AgentCore Runtime. */

import { REGION } from "./config";

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
  result?: string;
}

export interface A2AResponse {
  status: "completed" | "failed";
  text: string;
  toolCalls: ToolCall[];
  raw: unknown;
}

/** Send an A2A JSON-RPC message to a deployed agent on AgentCore Runtime. */
export async function sendA2AMessage(
  agentArn: string,
  message: string,
  sessionId: string,
  token: string,
): Promise<A2AResponse> {
  const encodedArn = encodeURIComponent(agentArn);
  const url = `https://bedrock-agentcore.${REGION}.amazonaws.com/runtimes/${encodedArn}/invocations/`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "X-Amzn-Bedrock-AgentCore-Runtime-Session-Id": sessionId,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: crypto.randomUUID(),
      method: "message/send",
      params: {
        message: {
          role: "user",
          parts: [{ kind: "text", text: message }],
          messageId: crypto.randomUUID(),
        },
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`A2A request failed: ${res.status} ${res.statusText}`);
  }

  const data = await res.json();

  if (data.error) {
    return {
      status: "failed",
      text: `Error: ${data.error.message}`,
      toolCalls: [],
      raw: data,
    };
  }

  const result = data.result;
  const artifacts = result?.artifacts ?? [];
  const history = result?.history ?? [];
  const status = result?.status?.state ?? "unknown";

  // Extract agent text from artifacts
  const text =
    artifacts[0]?.parts?.[0]?.text ??
    result?.status?.message?.parts?.[0]?.text ??
    "No response";

  // Extract tool calls from history
  const toolCalls: ToolCall[] = [];
  for (const msg of history) {
    if (msg.role !== "agent") continue;
    for (const part of msg.parts ?? []) {
      if (part.kind === "data" && part.metadata?.adk_type === "function_call") {
        toolCalls.push({
          name: part.data.name,
          args: part.data.args,
        });
      }
      if (
        part.kind === "data" &&
        part.metadata?.adk_type === "function_response"
      ) {
        const tc = toolCalls.find((t) => t.name === part.data.name);
        if (tc) tc.result = JSON.stringify(part.data.response?.result);
      }
    }
  }

  return { status, text, toolCalls, raw: data };
}
