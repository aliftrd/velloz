import { useRef, useState } from "react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

interface VarInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

/**
 * Single-line input with inline {{variable}} autocomplete popover that never steals focus.
 */
export function VarInput({ value, onChange, placeholder, className = "" }: VarInputProps) {
  const collectActiveVariables = useWorkbenchStore((s) => s.collectActiveVariables);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [anchorPos, setAnchorPos] = useState<number | null>(null);

  const suggestions = collectActiveVariables().filter(
    (v) => !query || v.key.toLowerCase().includes(query.toLowerCase()),
  );

  const handleChange = (next: string, cursor: number | null) => {
    onChange(next);
    const pos = cursor ?? next.length;
    const before = next.slice(0, pos);
    const match = before.match(/\{\{([\w$-]*)$/);
    if (match) {
      setOpen(true);
      setQuery(match[1]);
      setAnchorPos(pos - match[0].length);
    } else {
      setOpen(false);
      setAnchorPos(null);
    }
  };

  const insertVar = (varKey: string) => {
    if (anchorPos === null) return;
    const cursor = inputRef.current?.selectionStart ?? value.length;
    const before = value.slice(0, anchorPos);
    const after = value.slice(cursor);
    const inserted = `{{${varKey}}}`;
    onChange(before + inserted + after);
    setOpen(false);
    setAnchorPos(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    <div className="relative w-full">
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => handleChange(e.target.value, e.target.selectionStart)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        placeholder={placeholder}
        className={`w-full bg-transparent text-xs font-medium outline-none ${className}`}
      />

      {open && suggestions.length > 0 && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="vz-panel absolute left-0 top-7 z-40 max-h-48 w-72 overflow-y-auto rounded-md p-1 text-xs"
        >
          {suggestions.slice(0, 12).map((s) => (
            <button
              key={`${s.scope}-${s.key}`}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertVar(s.key);
              }}
              className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left hover:bg-[#FDE047]/40"
            >
              <span className="font-mono font-bold">{`{{${s.key}}}`}</span>
              <span className="flex items-center gap-1.5 truncate text-[10px] text-[var(--vz-muted)]">
                <span className="rounded bg-[#C4B5FD] px-1 font-black text-[#111111]">
                  {s.scope}
                </span>
                <span className="max-w-[100px] truncate">{s.value}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
