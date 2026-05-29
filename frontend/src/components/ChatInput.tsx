import { useState, useRef, type KeyboardEvent } from "react";

interface Props {
  onSend: (message: string) => void;
  disabled: boolean;
  accentColor: string;
}

export function ChatInput({ onSend, disabled, accentColor }: Props) {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const handleSend = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setValue("");
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="flex gap-2 items-end">
      <textarea
        ref={inputRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        placeholder={disabled ? "Waiting for response..." : "Send a message..."}
        rows={1}
        className="
          flex-1 bg-[var(--bg-primary)] border border-[var(--border-primary)] rounded-xl px-4 py-3
          text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]
          focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20 focus:border-[var(--accent)]
          resize-none disabled:opacity-40 transition-shadow
        "
        style={{ minHeight: "48px", maxHeight: "160px" }}
        onInput={(e) => {
          const target = e.target as HTMLTextAreaElement;
          target.style.height = "auto";
          target.style.height = `${Math.min(target.scrollHeight, 160)}px`;
        }}
      />
      <button
        onClick={handleSend}
        disabled={disabled || !value.trim()}
        className="
          px-4 py-3 rounded-xl text-sm font-medium text-white
          transition-all duration-150
          disabled:opacity-30 disabled:cursor-not-allowed
          hover:opacity-90 cursor-pointer
        "
        style={{ backgroundColor: accentColor }}
      >
        Send
      </button>
    </div>
  );
}
