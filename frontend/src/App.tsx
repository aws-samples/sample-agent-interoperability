import { useState, useRef, useEffect } from "react";
import { AGENTS, type AgentConfig } from "./lib/config";
import { sendA2AMessage } from "./lib/a2a-client";
import { login, logout, handleCallback, getStoredUser, type AuthUser } from "./lib/auth";
import { AgentSelector } from "./components/AgentSelector";
import { ChatInput } from "./components/ChatInput";
import { ChatMessage, type Message } from "./components/ChatMessage";
import { AboutModal } from "./components/AboutModal";

function App() {
  const [agent, setAgent] = useState<AgentConfig>(AGENTS[0]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sessionId] = useState(() => crypto.randomUUID());
  const [user, setUser] = useState<AuthUser | null>(getStoredUser);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Handle OAuth callback
  useEffect(() => {
    if (window.location.pathname === "/callback") {
      handleCallback().then((u) => {
        if (u) setUser(u);
      }).catch(console.error);
    }
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  const handleSend = async (text: string) => {
    const userMsg: Message = { role: "user", text };
    setMessages((prev) => [
      ...prev,
      userMsg,
      { role: "agent", text: "", agent, loading: true },
    ]);
    setLoading(true);

    try {
      const res = await sendA2AMessage(agent.runtimeArn, text, sessionId, user!.accessToken);
      setMessages((prev) => [
        ...prev.slice(0, -1),
        {
          role: "agent",
          text: res.text,
          toolCalls: res.toolCalls,
          agent,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev.slice(0, -1),
        {
          role: "agent",
          text: `Error: ${err instanceof Error ? err.message : String(err)}`,
          agent,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-screen flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)] overflow-hidden">
      {/* Header */}
      <header
        className="flex-none bg-[var(--bg-primary)] border-b border-[var(--border-primary)] px-6 py-3"
        style={{ boxShadow: "var(--header-shadow)" }}
      >
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[var(--accent)] flex items-center justify-center">
              <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            </div>
            <div>
              <h1 className="text-sm font-semibold text-[var(--text-primary)]">
                AWS <span className="text-[var(--text-muted)]">&times;</span> GCP Agents
              </h1>
              <p className="text-[10px] text-[var(--text-muted)] tracking-wide uppercase">
                Multi-cloud Interoperability Demo
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <AgentSelector selected={agent} onSelect={setAgent} />
            {user ? (
              <button
                onClick={logout}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs
                  bg-[var(--bg-secondary)] border border-[var(--border-primary)]
                  text-[var(--text-secondary)] hover:border-[var(--border-strong)]
                  transition-colors cursor-pointer"
                title={`Signed in as ${user.email}`}
              >
                <span className="w-5 h-5 rounded-full bg-[var(--accent)] text-white flex items-center justify-center text-[10px] font-bold">
                  {user.name.charAt(0).toUpperCase()}
                </span>
                <span className="max-w-[100px] truncate">{user.name.split(" ")[0]}</span>
              </button>
            ) : (
              <button
                onClick={login}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs
                  bg-[var(--accent)] text-white
                  hover:opacity-90 transition-opacity cursor-pointer"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12.545,10.239v3.821h5.445c-0.712,2.315-2.647,3.972-5.445,3.972c-3.332,0-6.033-2.701-6.033-6.032s2.701-6.032,6.033-6.032c1.498,0,2.866,0.549,3.921,1.453l2.814-2.814C17.503,2.988,15.139,2,12.545,2C7.021,2,2.543,6.477,2.543,12s4.478,10,10.002,10c8.396,0,10.249-7.85,9.426-11.748L12.545,10.239z"/>
                </svg>
                Sign in
              </button>
            )}
            <button
              onClick={() => setAboutOpen(true)}
              className="w-8 h-8 rounded-lg flex items-center justify-center
                text-[var(--text-muted)] hover:text-[var(--text-primary)]
                hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer
                border border-transparent hover:border-[var(--border-primary)]"
              title="Architecture"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-4xl mx-auto">
          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-center py-32">
              <div
                className="w-14 h-14 rounded-2xl mb-6 flex items-center justify-center"
                style={{ backgroundColor: agent.color + "15", border: `1px solid ${agent.color}30` }}
              >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke={agent.color} strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z" />
                </svg>
              </div>
              {!user ? (
                <>
                  <p className="text-[var(--text-secondary)] text-sm font-medium mb-2">
                    Sign in to start chatting
                  </p>
                  <p className="text-[var(--text-muted)] text-xs mb-6">
                    Google Sign-In required — your identity is passed to the agent end-to-end
                  </p>
                  <button
                    onClick={login}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium
                      bg-[var(--accent)] text-white hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12.545,10.239v3.821h5.445c-0.712,2.315-2.647,3.972-5.445,3.972c-3.332,0-6.033-2.701-6.033-6.032s2.701-6.032,6.033-6.032c1.498,0,2.866,0.549,3.921,1.453l2.814-2.814C17.503,2.988,15.139,2,12.545,2C7.021,2,2.543,6.477,2.543,12s4.478,10,10.002,10c8.396,0,10.249-7.85,9.426-11.748L12.545,10.239z"/>
                    </svg>
                    Sign in with Google
                  </button>
                </>
              ) : (
                <>
              <p className="text-[var(--text-secondary)] text-sm font-medium">
                Connected to{" "}
                <span style={{ color: agent.color }} className="font-semibold">{agent.name}</span>
              </p>
              <p className="text-[var(--text-muted)] text-xs mt-1">
                {agent.llmBackend} via A2A on AgentCore Runtime
              </p>
              {/* Sample prompts grouped by tool source */}
              <div className="mt-8 w-full max-w-xl space-y-4">
                {[
                  {
                    label: "Gateway — Lambda",
                    color: "#4f46e5",
                    prompts: [
                      "What is the weather in Toulouse?",
                      "Calculate (42 * 17) + 3",
                    ],
                  },
                  {
                    label: "Gateway — MCP Server A",
                    color: "#4f46e5",
                    prompts: [
                      "Count the words in: The quick brown fox jumps over the lazy dog",
                      "Find the keywords in: AWS and GCP enable multi-cloud AI agent interoperability through open protocols like A2A and MCP",
                    ],
                  },
                  {
                    label: "Direct — MCP Server B",
                    color: "#c2410c",
                    prompts: [
                      "Convert 100 fahrenheit to celsius",
                      "How many nautical miles is 500 km?",
                      "Convert 150 pounds to kilograms",
                    ],
                  },
                ].map((group) => (
                  <div key={group.label}>
                    <div
                      className="text-[9px] uppercase tracking-wider font-medium mb-1.5 pl-1"
                      style={{ color: group.color }}
                    >
                      {group.label}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {group.prompts.map((q) => (
                        <button
                          key={q}
                          onClick={() => handleSend(q)}
                          className="
                            px-3 py-1.5 rounded-lg text-xs text-left
                            bg-[var(--bg-primary)] border border-[var(--border-primary)]
                            text-[var(--text-secondary)]
                            hover:border-[var(--border-strong)] hover:bg-[var(--bg-secondary)]
                            transition-colors cursor-pointer
                          "
                          style={{ boxShadow: "var(--card-ring)" }}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
                </>
              )}
            </div>
          )}
          {messages.map((msg, i) => (
            <ChatMessage key={i} msg={msg} />
          ))}
        </div>
      </div>

      {/* Input */}
      <div className="flex-none bg-[var(--bg-primary)] border-t border-[var(--border-primary)] px-6 py-4">
        <div className="max-w-4xl mx-auto">
          <ChatInput
            onSend={handleSend}
            disabled={loading || !user}
            accentColor={agent.color}
          />
          <div className="flex justify-between mt-2 text-[10px] text-[var(--text-muted)] tracking-wide">
            <span>
              {user ? `${user.email} · ` : ""}Session {sessionId.slice(0, 8)} · A2A JSON-RPC · AgentCore Runtime eu-west-1
            </span>
            <span>
              {agent.llmBackend} · {agent.runtimeArn.split("/").pop()}
            </span>
          </div>
        </div>
      </div>

      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}

export default App;
