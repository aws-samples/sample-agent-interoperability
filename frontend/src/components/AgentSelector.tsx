import { AGENTS, type AgentConfig } from "../lib/config";

interface Props {
  selected: AgentConfig;
  onSelect: (agent: AgentConfig) => void;
}

export function AgentSelector({ selected, onSelect }: Props) {
  const deployed = AGENTS.filter((a) => a.runtimeArn);

  // Group by framework
  const frameworks = [...new Set(deployed.map((a) => a.framework))];

  return (
    <div className="flex items-center gap-3">
      {frameworks.map((fw) => (
        <div key={fw} className="flex items-center gap-1">
          <span className="text-[8px] uppercase tracking-widest text-[var(--text-muted)] mr-0.5">
            {fw}
          </span>
          {deployed
            .filter((a) => a.framework === fw)
            .map((agent) => {
              const isActive = agent.id === selected.id;
              return (
                <button
                  key={agent.id}
                  onClick={() => onSelect(agent)}
                  className={`
                    relative px-2.5 py-1 rounded-lg text-[11px] transition-all duration-150
                    border cursor-pointer
                    ${
                      isActive
                        ? "bg-[var(--bg-primary)] border-[var(--border-primary)] font-medium"
                        : "border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                    }
                  `}
                  style={{
                    color: isActive ? agent.color : undefined,
                    boxShadow: isActive ? "var(--card-shadow)" : undefined,
                  }}
                >
                  <span className="block text-[8px] uppercase tracking-wider opacity-60 leading-tight">
                    {agent.llmBackend}
                  </span>
                  <span className="leading-tight">{agent.name.replace(`${fw} `, "")}</span>
                  {isActive && (
                    <span
                      className="absolute bottom-0 left-2 right-2 h-[2px] rounded-full"
                      style={{ backgroundColor: agent.color }}
                    />
                  )}
                </button>
              );
            })}
        </div>
      ))}
    </div>
  );
}
