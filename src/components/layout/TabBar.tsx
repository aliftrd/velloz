import { Plus, X } from "lucide-react";
import { useState } from "react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function TabBar() {
  const {
    tabs,
    activeTabId,
    setActiveTab,
    openNewTab,
    closeTab,
    duplicateTab,
    closeOtherTabs,
    closeAllTabs,
  } = useWorkbenchStore();
  const [contextTabId, setContextTabId] = useState<string | null>(null);

  return (
    <div className="relative flex items-center gap-1 overflow-x-auto border-b border-[var(--vz-divider)] bg-[var(--vz-panel)] px-2 py-1.5">
      {tabs.map((tab) => {
        const active = tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={active}
            onClick={() => {
              setActiveTab(tab.id);
              setContextTabId(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setContextTabId(tab.id);
            }}
            className={`group flex max-w-[220px] shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-bold ${
              active
                ? "border-[var(--vz-ink)] bg-[#FDE047] text-[#111111]"
                : "border-[var(--vz-divider)] bg-transparent hover:border-[var(--vz-ink)]"
            }`}
          >
            {tab.method && (
              <span className="text-[10px] font-black tracking-wide">{tab.method}</span>
            )}
            <span className="truncate">{tab.title}</span>
            {tab.dirty && (
              <span
                title="Unsaved changes"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#FB7185]"
              />
            )}
            <button
              type="button"
              aria-label={`Close ${tab.title}`}
              onClick={(e) => {
                e.stopPropagation();
                closeTab(tab.id);
              }}
              className="ml-1 rounded p-0.5 opacity-70 hover:bg-black/10 hover:opacity-100"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}

      <button
        type="button"
        aria-label="New tab"
        onClick={() => openNewTab("http")}
        className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--vz-divider)] hover:border-[var(--vz-ink)]"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>

      {contextTabId && (
        <div
          className="vz-panel absolute left-6 top-10 z-30 flex w-40 flex-col rounded-md p-1 text-xs font-semibold"
          onMouseLeave={() => setContextTabId(null)}
        >
          <button
            type="button"
            onClick={() => {
              duplicateTab(contextTabId);
              setContextTabId(null);
            }}
            className="rounded px-2 py-1 text-left hover:bg-[#FDE047]/40"
          >
            Duplicate Tab
          </button>
          <button
            type="button"
            onClick={() => {
              closeTab(contextTabId);
              setContextTabId(null);
            }}
            className="rounded px-2 py-1 text-left hover:bg-[#FDE047]/40"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              closeOtherTabs(contextTabId);
              setContextTabId(null);
            }}
            className="rounded px-2 py-1 text-left hover:bg-[#FDE047]/40"
          >
            Close Others
          </button>
          <button
            type="button"
            onClick={() => {
              closeAllTabs();
              setContextTabId(null);
            }}
            className="rounded px-2 py-1 text-left text-[#FB7185] hover:bg-[#FB7185]/20"
          >
            Close All
          </button>
        </div>
      )}
    </div>
  );
}
