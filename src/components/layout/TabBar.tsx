import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { methodBadgeStyle } from "../../lib/theme";
import { isTabAlreadySaved, useWorkbenchStore } from "../../store/useWorkbenchStore";

export function TabBar() {
  const {
    tabs,
    activeTabId,
    collections,
    setActiveTab,
    openNewTab,
    requestCloseTab,
    duplicateTab,
    requestCloseOtherTabs,
    requestCloseAllTabs,
    saveTabToCollection,
    renameTab,
    reorderTabs,
  } = useWorkbenchStore();
  const [contextTabId, setContextTabId] = useState<string | null>(null);
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [dragState, setDragState] = useState<{ fromIdx: number; overIdx: number } | null>(null);

  const pendingDragRef = useRef<{ fromIdx: number; startX: number; active: boolean } | null>(null);
  const overIdxRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const pending = pendingDragRef.current;
      if (!pending) return;

      if (!pending.active) {
        if (Math.abs(e.clientX - pending.startX) < 6) return;
        pending.active = true;
        overIdxRef.current = pending.fromIdx;
        setDragState({ fromIdx: pending.fromIdx, overIdx: pending.fromIdx });
      }

      const els = document.elementsFromPoint(e.clientX, e.clientY);
      const tabEl = els.find((el) => el.hasAttribute("data-tab-index")) as HTMLElement | undefined;
      if (tabEl) {
        const idx = Number(tabEl.dataset.tabIndex);
        if (!Number.isNaN(idx) && idx !== overIdxRef.current) {
          overIdxRef.current = idx;
          setDragState({ fromIdx: pending.fromIdx, overIdx: idx });
        }
      }
    };

    const onPointerUp = () => {
      const pending = pendingDragRef.current;
      if (!pending) return;
      if (pending.active && overIdxRef.current !== null && overIdxRef.current !== pending.fromIdx) {
        reorderTabs(pending.fromIdx, overIdxRef.current);
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      pendingDragRef.current = null;
      overIdxRef.current = null;
      setDragState(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [reorderTabs]);

  const startRename = (tabId: string, currentTitle: string) => {
    setRenamingTabId(tabId);
    setRenameDraft(currentTitle);
    setContextTabId(null);
  };

  const commitRename = () => {
    if (renamingTabId && renameDraft.trim()) {
      renameTab(renamingTabId, renameDraft);
    }
    setRenamingTabId(null);
  };

  return (
    <div
      role="tablist"
      aria-label="Open request tabs"
      className="vz-no-scrollbar relative flex items-center gap-1 overflow-x-auto"
    >
      {tabs.map((tab, idx) => {
        const active = tab.id === activeTabId;
        const isRenaming = renamingTabId === tab.id;
        const isDragging = dragState?.fromIdx === idx;
        const isDropTarget =
          dragState !== null && dragState.overIdx === idx && dragState.fromIdx !== idx;
        const badgeLabel =
          tab.kind === "graphql"
            ? "GQL"
            : tab.kind === "websocket"
              ? "WS"
              : tab.kind === "sse"
                ? "SSE"
                : (tab.method ?? "GET");

        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={active}
            data-tab-index={idx}
            onPointerDown={(e) => {
              if (e.button !== 0 || isRenaming) return;
              if ((e.target as HTMLElement).closest("button, input")) return;
              pendingDragRef.current = { fromIdx: idx, startX: e.clientX, active: false };
            }}
            onClick={() => {
              if (suppressClickRef.current) return;
              setActiveTab(tab.id);
              setContextTabId(null);
            }}
            onDoubleClick={(e) => {
              if ((e.target as HTMLElement).closest("button")) return;
              startRename(tab.id, tab.title);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextTabId(tab.id);
            }}
            className={`group relative inline-flex h-10 max-w-[240px] shrink-0 cursor-pointer select-none items-center gap-2 rounded-xl border px-3 text-xs transition-colors duration-150 ${
              active
                ? "border-[var(--vz-border-card)] bg-[var(--vz-surface)] font-semibold text-[var(--vz-text-primary)] shadow-[var(--vz-shadow-card)]"
                : "border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] font-medium text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-text-primary)]"
            } ${isDragging ? "opacity-50" : ""} ${
              isDropTarget ? "ring-1 ring-[var(--vz-primary-brand)]" : ""
            }`}
          >
            <span
              className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
              style={methodBadgeStyle(badgeLabel)}
            >
              {badgeLabel}
            </span>

            {isRenaming ? (
              <input
                autoFocus
                aria-label="Rename tab"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") setRenamingTabId(null);
                }}
                onClick={(e) => e.stopPropagation()}
                className="h-6 w-28 rounded-md border border-[var(--vz-primary-brand)] bg-[var(--vz-surface)] px-1.5 font-mono text-xs text-[var(--vz-text-primary)] outline-none"
              />
            ) : (
              <span
                title="Double-click to rename"
                className={`truncate ${tab.kind === "http" ? "font-mono text-[12px]" : ""}`}
              >
                {tab.title}
              </span>
            )}

            {tab.connected && (
              <span
                title="Connected"
                aria-label="Connected"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: "var(--vz-success-fg)" }}
              />
            )}

            {/* Unsaved dot occupies the exact close button slot; hover/focus reveals X */}
            <button
              type="button"
              aria-label={`Close ${tab.title}`}
              title={tab.dirty ? "Unsaved changes — click to close" : `Close ${tab.title}`}
              onClick={(e) => {
                e.stopPropagation();
                requestCloseTab(tab.id);
              }}
              className="relative ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-xl text-[var(--vz-text-muted)] transition-colors hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
            >
              {tab.dirty ? (
                <>
                  <span
                    aria-label="Unsaved changes"
                    className="h-2 w-2 rounded-full group-hover:hidden group-focus-within:hidden"
                    style={{ backgroundColor: "var(--vz-warning-fg)" }}
                  />
                  <X
                    className="hidden h-3.5 w-3.5 group-hover:block group-focus-within:block"
                    strokeWidth={1.75}
                  />
                </>
              ) : (
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </button>
          </div>
        );
      })}

      <button
        type="button"
        aria-label="New request tab"
        onClick={() => openNewTab("http")}
        className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-3 text-xs font-semibold text-[var(--vz-text-secondary)] transition-colors duration-150 hover:bg-[var(--vz-primary-soft)] hover:text-[var(--vz-primary)]"
      >
        <Plus className="h-4 w-4" strokeWidth={1.75} />
        <span>New</span>
      </button>

      {contextTabId && (() => {
        const contextTab = tabs.find((t) => t.id === contextTabId);
        const canSaveContextTab = Boolean(
          contextTab?.request && !isTabAlreadySaved(contextTab, collections),
        );
        return (
        <div
          className="vz-popover absolute left-4 top-11 z-40 flex w-44 flex-col gap-0.5 rounded-2xl p-1.5 text-xs font-semibold"
          onMouseLeave={() => setContextTabId(null)}
        >
          <button
            type="button"
            onClick={() => {
              if (contextTab) startRename(contextTab.id, contextTab.title);
            }}
            className="rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
          >
            Rename
          </button>
          <button
            type="button"
            disabled={!canSaveContextTab}
            onClick={() => {
              saveTabToCollection(contextTabId);
              setContextTabId(null);
            }}
            className="rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            Save to Collection
          </button>
          <button
            type="button"
            onClick={() => {
              duplicateTab(contextTabId);
              setContextTabId(null);
            }}
            className="rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
          >
            Duplicate Tab
          </button>
          <button
            type="button"
            onClick={() => {
              requestCloseTab(contextTabId);
              setContextTabId(null);
            }}
            className="rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
          >
            Close Tab
          </button>
          <button
            type="button"
            onClick={() => {
              requestCloseOtherTabs(contextTabId);
              setContextTabId(null);
            }}
            className="rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
          >
            Close Others
          </button>
          <div className="my-1 border-t border-[var(--vz-border-card)]" />
          <button
            type="button"
            onClick={() => {
              requestCloseAllTabs();
              setContextTabId(null);
            }}
            className="rounded-xl px-3 py-1.5 text-left hover:bg-[var(--vz-danger-bg)]"
            style={{ color: "var(--vz-danger-fg)" }}
          >
            Close All
          </button>
        </div>
        );
      })()}
    </div>
  );
}
