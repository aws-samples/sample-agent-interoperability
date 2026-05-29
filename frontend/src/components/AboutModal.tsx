import { useEffect, useRef } from "react";

interface Props {
  open: boolean;
  onClose: () => void;
}

function Layer({ label, color, children }: { label: string; color: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border p-5 pt-6 relative" style={{ borderColor: color + "30", backgroundColor: color + "06" }}>
      <span className="absolute -top-2.5 left-3 px-2 text-[10px] font-semibold uppercase tracking-wider"
        style={{ color, backgroundColor: "var(--bg-app)" }}>{label}</span>
      {children}
    </div>
  );
}

function Node({ title, subtitle, icon, color = "var(--text-secondary)", small, dim }:
  { title: string; subtitle?: string; icon: string; color?: string; small?: boolean; dim?: boolean }) {
  return (
    <div className={`bg-[var(--bg-primary)] border border-[var(--border-primary)] rounded-lg flex items-center gap-2.5
      ${small ? "px-2.5 py-1.5" : "px-3 py-2"} ${dim ? "opacity-40" : ""}`}
      style={{ boxShadow: "var(--card-ring), var(--card-shadow)" }}>
      <span className={small ? "text-sm" : "text-base"}>{icon}</span>
      <div className="min-w-0">
        <div className={`font-medium leading-tight truncate ${small ? "text-[11px]" : "text-xs"}`} style={{ color }}>{title}</div>
        {subtitle && <div className="text-[10px] text-[var(--text-muted)] leading-tight truncate">{subtitle}</div>}
      </div>
    </div>
  );
}

function Arrow({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center py-1">
      <div className="w-px h-4 bg-[var(--border-strong)]" />
      {label && <span className="text-[9px] text-[var(--text-muted)] px-1 -my-0.5 bg-[var(--bg-app)]">{label}</span>}
      <div className="w-px h-2 bg-[var(--border-strong)]" />
      <div className="w-0 h-0 border-l-[3px] border-r-[3px] border-t-[4px] border-transparent border-t-[var(--border-strong)]" />
    </div>
  );
}

export function AboutModal({ open, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6"
      onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div ref={ref} className="relative bg-[var(--bg-app)] border border-[var(--border-primary)] rounded-2xl
        max-w-6xl w-full max-h-[95vh] overflow-y-auto"
        style={{ boxShadow: "0 25px 50px -12px rgb(0 0 0 / 0.15)" }}>

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-primary)] bg-[var(--bg-primary)] rounded-t-2xl">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">Architecture Overview</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">AWS &times; GCP Multi-cloud Agent Interoperability</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-lg flex items-center justify-center
            text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="p-10 space-y-5">

          {/* Clients + Proxy (two-column layout) */}
          <div className="grid grid-cols-2 gap-6">
            {/* Left: React Frontend → direct to AgentCore */}
            <div className="flex flex-col items-center">
              <Node icon="🖥" title="React Frontend" subtitle="Google Sign-In → Cognito PKCE" color="#4f46e5" />
              <Arrow label="A2A · Cognito JWT (email)" />
            </div>
            {/* Right: Gemini Enterprise → Proxy → AgentCore */}
            <div className="flex flex-col items-center">
              <Node icon="🔷" title="Gemini Enterprise" subtitle="A2A via Proxy · Google OAuth" color="#4285f4" />
              <Arrow label="A2A · Google → Cognito" />
              <Layer label="Gemini Proxy — Multi-Agent Router" color="#4285f4">
                <div className="flex gap-4">
                  <Node small icon="🔐" title="Custom Authorizer" subtitle="Google + Cognito tokens" />
                  <Node small icon="🔀" title="Lambda Router" subtitle="/bedrock /gemini /strands-*" />
                </div>
              </Layer>
              <Arrow />
            </div>
          </div>

          {/* ADK Agents */}
          <Layer label="AgentCore Runtime — ADK Agents" color="#0891b2">
            <div className="flex justify-center gap-4 flex-wrap">
              <Node icon="🧠" title="ADK Bedrock" subtitle="Claude Sonnet 4.6 · LiteLLM" color="#0891b2" />
              <Node icon="🧠" title="ADK Gemini" subtitle="Gemini 2.5 Flash → GCP" color="#ca8a04" />
            </div>
          </Layer>

          {/* Strands Agents */}
          <Layer label="AgentCore Runtime — Strands Agents" color="#059669">
            <div className="flex justify-center gap-4 flex-wrap">
              <Node icon="⚡" title="Strands Bedrock" subtitle="Native BedrockModel · A2AServer" color="#059669" />
              <Node icon="⚡" title="Strands Gemini" subtitle="Native GeminiModel · A2AServer" color="#7c3aed" />
            </div>
          </Layer>

          <div className="flex justify-center gap-12">
            <Arrow label="MCP (Gateway)" />
            <Arrow label="MCP (Direct)" />
          </div>

          {/* Tool Sources */}
          <div className="grid grid-cols-2 gap-4">
            <Layer label="AgentCore Gateway" color="#4f46e5">
              <div className="space-y-2">
                <Node small icon="λ" title="Weather Lambda" subtitle="get_weather" />
                <Node small icon="λ" title="Calculator Lambda" subtitle="calculate" />
                <Node small icon="🔌" title="MCP Server A" subtitle="word_count · summarize · keywords" />
              </div>
            </Layer>
            <Layer label="MCP Server B (Direct)" color="#c2410c">
              <div className="space-y-2">
                <Node small icon="🌡️" title="convert_temperature" subtitle="°C ↔ °F ↔ K" />
                <Node small icon="📏" title="convert_distance" subtitle="km · miles · nm · ft" />
                <Node small icon="⚖️" title="convert_weight" subtitle="kg · lbs · oz · tons" />
              </div>
            </Layer>
          </div>

          {/* Auth + Identity Flow */}
          <Layer label="Identity Propagation (end-to-end)" color="#4f46e5">
            <div className="flex items-center justify-center gap-2 flex-wrap text-[10px] text-[var(--text-muted)]">
              <Node small icon="🔑" title="Google Sign-In" />
              <span>→</span>
              <Node small icon="🏛️" title="Cognito" subtitle="Google federation" />
              <span>→</span>
              <span className="font-semibold text-[var(--text-primary)]">JWT + email</span>
              <span className="text-[9px]">(Pre-Token V2)</span>
              <span>→</span>
              <Node small icon="☁️" title="AgentCore" subtitle="Auth header" />
              <span>→</span>
              <Node small icon="👤" title="Agent" subtitle="get_current_user" />
            </div>
          </Layer>

          {/* Tags */}
          <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
            {["AWS CDK", "Cognito JWT", "Google OIDC", "eu-west-1", "Docker ARM64", "Google ADK", "Strands SDK", "A2A + MCP"].map((tag) => (
              <span key={tag} className="text-[9px] px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] text-[var(--text-tertiary)] border border-[var(--border-primary)]">
                {tag}
              </span>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)] rounded-b-2xl">
          <p className="text-[11px] text-[var(--text-muted)] text-center">
            4 agents (ADK + Strands) &middot; 2 LLM providers (Bedrock + Gemini) &middot; A2A protocol &middot;
            3 Gateway targets + 1 direct MCP &middot; React + Gemini Enterprise clients &middot; Google Sign-In → Cognito PKCE &middot; Identity end-to-end
          </p>
        </div>
      </div>
    </div>
  );
}
