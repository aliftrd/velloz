import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Check, Copy, Layers } from "lucide-react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

interface VarInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}

const VAR_TOKEN_RE = /(\{\{\s*[^{}\s]+\s*\}\})/g;

interface HoveredVarState {
  key: string;
  left: number;
}

/**
 * Single-line input with live colored {{variable}} highlighting
 * (blue for resolved variables, red for unresolved), hover value popover,
 * and non-focus-stealing autocomplete popover.
 */
export function VarInput({
  value,
  onChange,
  placeholder,
  className = "",
  ariaLabel,
}: VarInputProps) {
  const collectActiveVariables = useWorkbenchStore((s) => s.collectActiveVariables);
  const environments = useWorkbenchStore((s) => s.environments);
  const globals = useWorkbenchStore((s) => s.globals);
  const activeEnvironmentId = useWorkbenchStore((s) => s.activeEnvironmentId);
  const setEnvModalOpen = useWorkbenchStore((s) => s.setEnvModalOpen);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [anchorPos, setAnchorPos] = useState<number | null>(null);
  const [hoveredVar, setHoveredVar] = useState<HoveredVarState | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

  const activeEnv = useMemo(
    () => environments.find((e) => e.id === activeEnvironmentId) ?? null,
    [environments, activeEnvironmentId],
  );

  const activeVars = useMemo(
    () => collectActiveVariables(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [collectActiveVariables, environments, globals, activeEnvironmentId],
  );

  const varDetailsMap = useMemo(() => {
    const m = new Map<
      string,
      {
        key: string;
        value: string;
        initialValue?: string;
        scope: string;
        scopeLabel: string;
        secret?: boolean;
      }
    >();
    for (const v of activeVars) {
      let initialValue: string | undefined;
      let scopeLabel: string = v.scope;
      if (v.scope === "ENV" && activeEnv) {
        scopeLabel = `ENV · ${activeEnv.name}`;
        const raw = activeEnv.variables.find((item) => item.enabled && item.key === v.key);
        if (raw && !raw.secret && raw.initialValue && raw.initialValue !== (raw.currentValue || raw.initialValue)) {
          initialValue = raw.initialValue;
        }
      } else if (v.scope === "GLB") {
        scopeLabel = "Global";
        const raw = globals.find((item) => item.enabled && item.key === v.key);
        if (raw && !raw.secret && raw.initialValue && raw.initialValue !== (raw.currentValue || raw.initialValue)) {
          initialValue = raw.initialValue;
        }
      } else if (v.scope === "DYN") {
        scopeLabel = "Dynamic";
      }
      m.set(v.key, {
        key: v.key,
        value: v.value,
        initialValue,
        scope: v.scope,
        scopeLabel,
        secret: v.secret,
      });
    }
    return m;
  }, [activeVars, activeEnv, globals]);

  const suggestions = activeVars.filter(
    (v) => !query || v.key.toLowerCase().includes(query.toLowerCase()),
  );

  const highlightedNodes = useMemo<ReactNode[]>(() => {
    if (!value) return [];
    const parts = value.split(VAR_TOKEN_RE);
    return parts.map((part, idx) => {
      const m = part.match(/^\{\{\s*([^{}\s]+)\s*\}\}$/);
      if (!m) {
        return (
          <span key={idx} className="text-[var(--vz-text-primary)]">
            {part}
          </span>
        );
      }
      const key = m[1];
      const resolved = varDetailsMap.has(key);
      return (
        <span
          key={idx}
          data-var-key={key}
          data-var-state={resolved ? "resolved" : "unresolved"}
          className="rounded px-0.5 font-semibold"
          style={
            resolved
              ? {
                  backgroundColor: "var(--vz-primary-soft)",
                  color: "var(--vz-primary)",
                }
              : {
                  backgroundColor: "var(--vz-danger-bg)",
                  color: "var(--vz-danger-fg)",
                }
          }
        >
          {part}
        </span>
      );
    });
  }, [value, varDetailsMap]);

  const syncScroll = () => {
    if (mirrorRef.current && inputRef.current) {
      mirrorRef.current.scrollLeft = inputRef.current.scrollLeft;
    }
  };

  const cancelHide = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const scheduleHide = () => {
    cancelHide();
    hideTimerRef.current = setTimeout(() => {
      setHoveredVar(null);
    }, 140);
  };

  const handleMouseMove = (e: ReactMouseEvent<HTMLInputElement>) => {
    if (open || !mirrorRef.current || !wrapperRef.current) return;
    const spans = mirrorRef.current.querySelectorAll<HTMLElement>("[data-var-key]");
    if (spans.length === 0) {
      if (hoveredVar) scheduleHide();
      return;
    }

    const wrapperRect = wrapperRef.current.getBoundingClientRect();
    let hit: HoveredVarState | null = null;

    for (const span of spans) {
      const rect = span.getBoundingClientRect();
      if (
        rect.width > 0 &&
        e.clientX >= rect.left - 2 &&
        e.clientX <= rect.right + 2 &&
        e.clientY >= rect.top - 4 &&
        e.clientY <= rect.bottom + 4
      ) {
        const key = span.dataset.varKey;
        if (key) {
          hit = {
            key,
            left: Math.max(0, rect.left - wrapperRect.left),
          };
          break;
        }
      }
    }

    if (hit) {
      cancelHide();
      setHoveredVar((prev) =>
        prev && prev.key === hit!.key && Math.abs(prev.left - hit!.left) < 4 ? prev : hit,
      );
    } else if (hoveredVar) {
      scheduleHide();
    }
  };

  const handleChange = (next: string, cursor: number | null) => {
    onChange(next);
    setHoveredVar(null);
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

  const hoveredDetail = hoveredVar ? varDetailsMap.get(hoveredVar.key) ?? null : null;

  return (
    <div ref={wrapperRef} className="relative flex w-full items-center">
      {/* Pixel-aligned colored variable overlay */}
      <div
        ref={mirrorRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 overflow-hidden whitespace-pre font-mono text-[13px] font-medium leading-normal ${className}`}
      >
        {highlightedNodes}
      </div>

      {/* Real transparent-text input with visible caret for native editing/selection */}
      <input
        ref={inputRef}
        aria-label={ariaLabel}
        value={value}
        onScroll={syncScroll}
        onMouseMove={handleMouseMove}
        onMouseLeave={scheduleHide}
        onChange={(e) => {
          handleChange(e.target.value, e.target.selectionStart);
          syncScroll();
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        placeholder={placeholder}
        style={{ caretColor: "var(--vz-text-primary)" }}
        className={`relative z-10 w-full bg-transparent font-mono text-[13px] font-medium leading-normal text-transparent selection:bg-[var(--vz-primary-soft)] placeholder:text-[var(--vz-text-muted)] outline-none ${className}`}
      />

      {/* Variable hover value popover */}
      {!open && hoveredVar && (
        <div
          role="tooltip"
          aria-label={`Variable ${hoveredVar.key}`}
          onMouseEnter={cancelHide}
          onMouseLeave={scheduleHide}
          style={{ left: `${hoveredVar.left}px` }}
          className="vz-popover absolute top-full z-50 mt-2 w-72 max-w-[320px] rounded-2xl p-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--vz-border-card)] pb-2">
            <code
              className="truncate font-mono text-xs font-bold"
              style={{
                color: hoveredDetail ? "var(--vz-primary)" : "var(--vz-danger-fg)",
              }}
            >
              {`{{${hoveredVar.key}}}`}
            </code>
            <span
              className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
              style={
                hoveredDetail
                  ? {
                      backgroundColor: "var(--vz-primary-soft)",
                      color: "var(--vz-primary)",
                    }
                  : {
                      backgroundColor: "var(--vz-danger-bg)",
                      color: "var(--vz-danger-fg)",
                    }
              }
            >
              {hoveredDetail ? hoveredDetail.scopeLabel : "Unresolved"}
            </span>
          </div>

          {hoveredDetail ? (
            <div className="mt-2 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-2.5 py-1.5">
                <span className="min-w-0 break-all font-mono text-[12px] text-[var(--vz-text-primary)]">
                  {hoveredDetail.value || <em className="text-[var(--vz-text-muted)]">(empty)</em>}
                </span>
                {!hoveredDetail.secret && hoveredDetail.value && (
                  <button
                    type="button"
                    aria-label={`Copy value of ${hoveredVar.key}`}
                    onClick={() => {
                      void navigator.clipboard?.writeText(hoveredDetail.value);
                      setCopiedKey(hoveredVar.key);
                      setTimeout(() => setCopiedKey(null), 1200);
                    }}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-primary)]"
                  >
                    {copiedKey === hoveredVar.key ? (
                      <Check className="h-3.5 w-3.5 text-[var(--vz-success-fg)]" strokeWidth={2} />
                    ) : (
                      <Copy className="h-3 w-3" strokeWidth={1.75} />
                    )}
                  </button>
                )}
              </div>
              {hoveredDetail.initialValue && (
                <div className="flex items-center gap-1.5 px-0.5 text-[11px] text-[var(--vz-text-muted)]">
                  <span className="font-semibold">Initial:</span>
                  <code className="truncate font-mono">{hoveredDetail.initialValue}</code>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-2 flex flex-col gap-2">
              <p className="text-[11px] leading-relaxed text-[var(--vz-text-secondary)]">
                Not defined in the active environment or globals.
              </p>
              <button
                type="button"
                onClick={() => {
                  setHoveredVar(null);
                  setEnvModalOpen(true);
                }}
                className="vz-btn-pill inline-flex h-7 w-fit items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold"
              >
                <Layers className="h-3 w-3 text-[var(--vz-primary)]" strokeWidth={1.75} />
                Set in Environment
              </button>
            </div>
          )}
        </div>
      )}

      {/* Autocomplete popover */}
      {open && suggestions.length > 0 && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="vz-popover absolute left-0 top-8 z-40 max-h-52 w-80 overflow-y-auto rounded-2xl p-1.5 text-xs"
        >
          {suggestions.slice(0, 12).map((s) => (
            <button
              key={`${s.scope}-${s.key}`}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertVar(s.key);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--vz-primary-soft)]"
            >
              <span className="font-mono font-semibold text-[var(--vz-primary)]">{`{{${s.key}}}`}</span>
              <span className="flex items-center gap-1.5 truncate text-[11px] text-[var(--vz-text-muted)]">
                <span className="rounded-full bg-[var(--vz-surface-subtle)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--vz-text-secondary)]">
                  {s.scope}
                </span>
                <span className="max-w-[110px] truncate font-mono">{s.value}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
