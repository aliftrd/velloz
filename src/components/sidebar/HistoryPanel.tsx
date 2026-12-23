import { Trash2 } from "lucide-react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function HistoryPanel() {
  const { history, openNewTab, clearHistoryList } = useWorkbenchStore();

  return (
    <div className="flex h-full flex-col p-3 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-black uppercase tracking-wide">History ({history.length})</h2>
        {history.length > 0 && (
          <button
            type="button"
            title="Clear history"
            onClick={clearHistoryList}
            className="rounded p-1 text-[var(--vz-muted)] hover:text-[#FB7185]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {history.length === 0 ? (
        <p className="text-[var(--vz-muted)]">
          Sent requests in this workspace will appear here for one-click reopen.
        </p>
      ) : (
        <div className="flex-1 space-y-1 overflow-y-auto">
          {history.map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => openNewTab("http", h.request.name || h.url, h.request)}
              className="flex w-full flex-col rounded border border-[var(--vz-divider)] p-1.5 text-left hover:border-[var(--vz-ink)]"
            >
              <div className="flex items-center justify-between font-bold">
                <span>{h.method}</span>
                <span className="font-mono text-[10px]">
                  {h.status} · {h.durationMs}ms
                </span>
              </div>
              <span className="truncate font-mono text-[10px] text-[var(--vz-muted)]">{h.url}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
