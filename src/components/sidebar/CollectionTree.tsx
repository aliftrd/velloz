import { ChevronDown, ChevronRight, ChevronsDownUp, Search } from "lucide-react";
import { useState } from "react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function CollectionTree() {
  const { collections, expandedCols, toggleExpandedCol, collapseAllTree, openNewTab } =
    useWorkbenchStore();
  const [filter, setFilter] = useState("");

  const q = filter.trim().toLowerCase();

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1.5 border-b border-[var(--vz-divider)] p-2">
        <div className="flex flex-1 items-center gap-1.5 rounded border border-[var(--vz-divider)] px-2 py-1">
          <Search className="h-3.5 w-3.5 text-[var(--vz-muted)]" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter collections..."
            className="w-full bg-transparent text-xs outline-none"
          />
        </div>
        <button
          type="button"
          title="Collapse All"
          onClick={collapseAllTree}
          className="rounded border border-[var(--vz-divider)] p-1 hover:border-[var(--vz-ink)]"
        >
          <ChevronsDownUp className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 text-xs">
        {collections.map((col) => {
          const isOpen = expandedCols.includes(col.id);
          const visibleReqs = col.requests.filter(
            (r) => !q || r.name.toLowerCase().includes(q) || r.url.toLowerCase().includes(q),
          );
          return (
            <div key={col.id} className="mb-1.5">
              <button
                type="button"
                onClick={() => toggleExpandedCol(col.id)}
                className="flex w-full items-center gap-1 rounded px-1.5 py-1 font-bold hover:bg-black/5"
              >
                {isOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                <span className="truncate">{col.name}</span>
              </button>
              {isOpen && (
                <div className="ml-4 mt-0.5 space-y-0.5 border-l border-[var(--vz-divider)] pl-2">
                  {visibleReqs.map((req) => (
                    <button
                      key={req.id}
                      type="button"
                      onClick={() => openNewTab("http", req.name)}
                      className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left hover:bg-[#FDE047]/30"
                    >
                      <span className="w-10 shrink-0 text-[10px] font-black text-emerald-700">
                        {req.method}
                      </span>
                      <span className="truncate">{req.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
