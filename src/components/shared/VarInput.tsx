import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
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
const POPOVER_WIDTH = 340;
const POPOVER_MAX_HEIGHT = 240;

interface HoveredVarState {
  key: string;
  left: number;
  top: number;
  bottom: number;
}

interface PopoverPos {
  left: number;
  top?: number;
  bottom?: number;
  width: number;
  maxHeight: number;
}

function computePopoverPos(
  anchorLeft: number,
  anchorTop: number,
  anchorBottom: number,
  preferredWidth: number,
): PopoverPos {
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const width = Math.min(preferredWidth, vw - 16);
  const left = Math.max(8, Math.min(anchorLeft, vw - width - 8));
  const spaceBelow = vh - anchorBottom - 12;
  const spaceAbove = anchorTop - 12;

  if (spaceBelow < 180 && spaceAbove > spaceBelow) {
    return {
      left,
      bottom: Math.max(8, vh - anchorTop + 6),
      width,
      maxHeight: Math.max(120, Math.min(POPOVER_MAX_HEIGHT, spaceAbove)),
    };
  }
  return {
    left,
    top: anchorBottom + 6,
    width,
    maxHeight: Math.max(120, Math.min(POPOVER_MAX_HEIGHT, spaceBelow)),
  };
}

/**
 * Single-line input with pixel-aligned colored {{variable}} highlighting
 * (blue for resolved variables, red for unresolved), hover value popover,
 * and viewport-clamped portal autocomplete popover.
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
  const listRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [anchorPos, setAnchorPos] = useState<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuPos, setMenuPos] = useState<PopoverPos | null>(null);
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
        if (
          raw &&
          !raw.secret &&
          raw.initialValue &&
          raw.initialValue !== (raw.currentValue || raw.initialValue)
        ) {
          initialValue = raw.initialValue;
        }
      } else if (v.scope === "GLB") {
        scopeLabel = "Global";
        const raw = globals.find((item) => item.enabled && item.key === v.key);
        if (
          raw &&
          !raw.secret &&
          raw.initialValue &&
          raw.initialValue !== (raw.currentValue || raw.initialValue)
        ) {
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

  const suggestions = useMemo(
    () =>
      activeVars
        .filter((v) => !query || v.key.toLowerCase().includes(query.toLowerCase()))
        .slice(0, 12),
    [activeVars, query],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  // Keep autocomplete popover anchored cleanly within viewport on open/scroll/resize
  useLayoutEffect(() => {
    if (!open || suggestions.length === 0) {
      setMenuPos(null);
      return;
    }
    const update = () => {
      const rect = wrapperRef.current?.getBoundingClientRect();
      if (!rect) return;
      setMenuPos(computePopoverPos(rect.left, rect.top, rect.bottom, POPOVER_WIDTH));
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, suggestions.length]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, open]);

  // Zero-layout-width pill highlight using box-shadow so mirror text and <input> caret never drift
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
          className="rounded-[4px]"
          style={
            resolved
              ? {
                  backgroundColor: "var(--vz-primary-soft)",
                  color: "var(--vz-primary)",
                  boxShadow: "0 0 0 2px var(--vz-primary-soft)",
                }
              : {
                  backgroundColor: "var(--vz-danger-bg)",
                  color: "var(--vz-danger-fg)",
                  boxShadow: "0 0 0 2px var(--vz-danger-bg)",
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
    if (open || !mirrorRef.current) return;
    const spans = mirrorRef.current.querySelectorAll<HTMLElement>("[data-var-key]");
    if (spans.length === 0) {
      if (hoveredVar) scheduleHide();
      return;
    }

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
            left: rect.left,
            top: rect.top,
            bottom: rect.bottom,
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
    let after = value.slice(cursor);
    if (after.startsWith("}}")) {
      after = after.slice(2);
    }
    const inserted = `{{${varKey}}}`;
    const nextCursor = before.length + inserted.length;
    onChange(before + inserted + after);
    setOpen(false);
    setAnchorPos(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(nextCursor, nextCursor);
      syncScroll();
    });
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!open || suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      insertVar(suggestions[activeIndex]?.key ?? suggestions[0].key);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setAnchorPos(null);
    }
  };

  const hoveredDetail = hoveredVar ? varDetailsMap.get(hoveredVar.key) ?? null : null;
  const hoverPos = hoveredVar
    ? computePopoverPos(hoveredVar.left, hoveredVar.top, hoveredVar.bottom, 288)
    : null;

  const canPortal = typeof document !== "undefined";

  const tooltipEl =
    !open && hoveredVar && hoverPos ? (
      <div
        role="tooltip"
        aria-label={`Variable ${hoveredVar.key}`}
        onMouseEnter={cancelHide}
        onMouseLeave={scheduleHide}
        style={{
          left: `${hoverPos.left}px`,
          ...(hoverPos.top !== undefined ? { top: `${hoverPos.top}px` } : {}),
          ...(hoverPos.bottom !== undefined ? { bottom: `${hoverPos.bottom}px` } : {}),
          width: `${hoverPos.width}px`,
        }}
        className="vz-popover fixed z-50 rounded-2xl p-3 text-xs"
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
            className="shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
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
    ) : null;

  const autocompleteEl =
    open && suggestions.length > 0 && menuPos ? (
      <div
        role="listbox"
        aria-label="Variable suggestions"
        onMouseDown={(e) => e.preventDefault()}
        style={{
          left: `${menuPos.left}px`,
          ...(menuPos.top !== undefined ? { top: `${menuPos.top}px` } : {}),
          ...(menuPos.bottom !== undefined ? { bottom: `${menuPos.bottom}px` } : {}),
          width: `${menuPos.width}px`,
        }}
        className="vz-popover fixed z-50 overflow-hidden rounded-2xl text-xs"
      >
        <div
          ref={listRef}
          style={{ maxHeight: `${menuPos.maxHeight}px` }}
          className="flex flex-col gap-0.5 overflow-y-auto p-1.5"
        >
          {suggestions.map((s, idx) => {
            const isSelected = idx === activeIndex;
            return (
              <button
                key={`${s.scope}-${s.key}`}
                data-idx={idx}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertVar(s.key);
                }}
                className={`flex w-full shrink-0 items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 text-left transition-colors ${
                  isSelected
                    ? "bg-[var(--vz-primary-soft)]"
                    : "hover:bg-[var(--vz-surface-subtle)]"
                }`}
              >
                <span className="shrink-0 whitespace-nowrap font-mono text-xs font-semibold text-[var(--vz-primary)]">
                  {`{{${s.key}}}`}
                </span>
                <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--vz-text-muted)]">
                  <span className="shrink-0 rounded-full bg-[var(--vz-surface-subtle)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--vz-text-secondary)]">
                    {s.scope}
                  </span>
                  <span className="min-w-0 truncate font-mono">{s.value}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    ) : null;

  return (
    <div ref={wrapperRef} className="relative flex w-full min-w-0 items-center">
      {/* Pixel-aligned colored variable overlay (identical font metrics & padding as <input>) */}
      <div
        ref={mirrorRef}
        aria-hidden="true"
        style={{ fontVariantLigatures: "none" }}
        className={`pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre px-[2px] font-mono text-[13px] font-medium leading-normal ${className}`}
      >
        <span className="whitespace-pre">{highlightedNodes}</span>
      </div>

      {/* Real transparent-text input with visible caret for native editing/selection */}
      <input
        ref={inputRef}
        aria-label={ariaLabel}
        value={value}
        onScroll={syncScroll}
        onMouseMove={handleMouseMove}
        onMouseLeave={scheduleHide}
        onKeyDown={handleKeyDown}
        onChange={(e) => {
          handleChange(e.target.value, e.target.selectionStart);
          syncScroll();
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        placeholder={placeholder}
        style={{ caretColor: "var(--vz-text-primary)", fontVariantLigatures: "none" }}
        className={`relative z-10 w-full bg-transparent px-[2px] font-mono text-[13px] font-medium leading-normal text-transparent selection:bg-[var(--vz-primary-soft)] placeholder:text-[var(--vz-text-muted)] outline-none ${className}`}
      />

      {canPortal ? createPortal(tooltipEl, document.body) : tooltipEl}
      {canPortal ? createPortal(autocompleteEl, document.body) : autocompleteEl}
    </div>
  );
}

