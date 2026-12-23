import { ChevronDown, ChevronUp, Terminal, Trash2 } from "lucide-react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import { PingoMascot } from "../shared/PingoMascot";

export function ConsoleDrawer() {
  const { consoleOpen, toggleConsole, consoleLogs, clearConsoleLogs, requestConfirm } =
    useWorkbenchStore();

  return (
    <footer className="shrink-0 border-t border-[var(--vz-border-card)] bg-[var(--vz-surface)]">
      <div className="flex h-9 w-full items-center justify-between px-5">
        <button
          type="button"
          onClick={toggleConsole}
          className="flex flex-1 items-center gap-2 text-left text-xs font-semibold text-[var(--vz-text-secondary)] transition-colors hover:text-[var(--vz-text-primary)]"
        >
          <Terminal className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
          <span>Console</span>
          <span className="rounded-full bg-[var(--vz-primary-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--vz-primary)]">
            {consoleLogs.length}
          </span>
        </button>

        <div className="flex items-center gap-2">
          {consoleOpen && consoleLogs.length > 0 && (
            <button
              type="button"
              aria-label="Clear console logs"
              onClick={() =>
                requestConfirm({
                  title: "Clear console logs?",
                  message: `Remove all ${consoleLogs.length} console log entries?`,
                  confirmLabel: "Clear",
                  onConfirm: clearConsoleLogs,
                })
              }
              className="inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-[var(--vz-text-muted)] transition-colors hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
            >
              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
              <span>Clear</span>
            </button>
          )}
          <button
            type="button"
            aria-label={consoleOpen ? "Collapse console" : "Expand console"}
            onClick={toggleConsole}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--vz-text-secondary)] transition-colors hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            {consoleOpen ? (
              <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
          </button>
        </div>
      </div>

      {consoleOpen && (
        <div className="max-h-40 overflow-y-auto border-t border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-5 py-3">
          {consoleLogs.length === 0 ? (
            <div className="flex items-center justify-center gap-3 py-3 text-left">
              <PingoMascot
                variant="inspect"
                size={36}
                className="shrink-0 rounded-xl border border-[var(--vz-border-card)]"
                label="Pingo waiting for console logs"
              />
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-[var(--vz-text-primary)]">
                  No console output yet
                </span>
                <span className="text-[11px] text-[var(--vz-text-muted)]">
                  Request errors, network activity, and{" "}
                  <code className="font-mono text-[var(--vz-primary)]">console.log</code> script
                  output will appear here.
                </span>
              </div>
            </div>
          ) : (
            <div className="font-mono text-xs">
              {consoleLogs.map((log) => (
                <div key={log.id} className="flex items-start gap-2.5 py-1">
                  <span
                    className="mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
                    style={
                      log.level === "error"
                        ? { backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }
                        : log.level === "warn"
                          ? { backgroundColor: "var(--vz-warning-bg)", color: "var(--vz-warning-fg)" }
                          : { backgroundColor: "var(--vz-success-bg)", color: "var(--vz-success-fg)" }
                    }
                  >
                    {log.level}
                  </span>
                  <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[var(--vz-text-primary)]">
                    {log.message}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </footer>
  );
}
