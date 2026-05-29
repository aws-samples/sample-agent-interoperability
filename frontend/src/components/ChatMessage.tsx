import type { ToolCall } from "../lib/a2a-client";
import type { AgentConfig } from "../lib/config";

interface Message {
  role: "user" | "agent";
  text: string;
  toolCalls?: ToolCall[];
  agent?: AgentConfig;
  loading?: boolean;
}

export function ChatMessage({ msg }: { msg: Message }) {
  const isUser = msg.role === "user";

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"} mb-4`}>
      <div className={`max-w-[720px] ${isUser ? "text-right" : ""}`} style={{ minWidth: "280px" }}>
        {/* Header */}
        <div className={`text-[10px] uppercase tracking-wider mb-1 font-medium ${isUser ? "text-[var(--text-muted)]" : ""}`}
          style={{ color: !isUser ? msg.agent?.color : undefined }}
        >
          {isUser ? "You" : `${msg.agent?.framework ?? ""} · ${msg.agent?.llmBackend ?? "Agent"}`}
        </div>

        {/* Message body */}
        <div
          className={`
            px-4 py-3 rounded-xl text-sm leading-relaxed
            ${isUser
              ? "bg-[var(--accent)] text-white rounded-br-sm"
              : "bg-[var(--bg-primary)] text-[var(--text-primary)] border border-[var(--border-primary)] rounded-bl-sm"
            }
          `}
          style={{
            boxShadow: isUser ? undefined : "var(--card-shadow)",
          }}
        >
          {msg.loading ? (
            <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-muted)] animate-pulse" />
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-muted)] animate-pulse" style={{ animationDelay: "0.2s" }} />
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-muted)] animate-pulse" style={{ animationDelay: "0.4s" }} />
            </span>
          ) : (
            <div className="whitespace-pre-wrap">{msg.text}</div>
          )}
        </div>

        {/* Tool calls */}
        {msg.toolCalls && msg.toolCalls.length > 0 && (
          <div className="mt-2 space-y-1">
            {msg.toolCalls.map((tc, i) => (
              <div
                key={i}
                className="flex items-start gap-2 text-[11px] font-mono text-[var(--text-tertiary)]
                  bg-[var(--bg-tertiary)] px-3 py-1.5 rounded-lg border border-[var(--border-primary)]"
              >
                <span className="text-[var(--status-success)]">&#9654;</span>
                <span>
                  <span className="text-[var(--text-secondary)] font-medium">{tc.name}</span>
                  <span className="text-[var(--text-muted)]">(</span>
                  <span className="text-[var(--accent-text)]">{JSON.stringify(tc.args)}</span>
                  <span className="text-[var(--text-muted)]">)</span>
                  {tc.result && (
                    <>
                      <span className="text-[var(--text-muted)]"> &rarr; </span>
                      <span className="text-[var(--status-success-text)]">{tc.result}</span>
                    </>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export type { Message };
